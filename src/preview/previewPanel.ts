import { randomBytes } from 'node:crypto';
import path from 'node:path';
import * as vscode from 'vscode';
import {
  hasMatchingPanel,
  isAllowedExternalUrl,
  isWebviewMessage,
  type RequestEnvelope,
} from '../shared/protocol';
import { type CommitPreview } from '../git/gitService';
import type { PreviewSessionController } from './session';

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

function createPanelHtml(
  webview: vscode.Webview,
  extensionUri: vscode.Uri,
  context: RequestEnvelope,
  title: string,
): string {
  const nonce = randomBytes(18).toString('base64');
  const scriptUri = webview.asWebviewUri(
    vscode.Uri.joinPath(extensionUri, 'dist', 'webview.js'),
  );
  const styleUri = webview.asWebviewUri(
    vscode.Uri.joinPath(extensionUri, 'dist', 'preview.css'),
  );
  const csp = [
    "default-src 'none'",
    `img-src ${webview.cspSource}`,
    `style-src ${webview.cspSource}`,
    `script-src 'nonce-${nonce}'`,
    "connect-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join('; ');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta http-equiv="Content-Security-Policy" content="${csp}">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <link rel="stylesheet" href="${styleUri}">
  <title>${escapeHtml(title)}</title>
</head>
<body data-request-id="${escapeHtml(context.requestId)}" data-document-uri="${escapeHtml(context.documentUri)}" data-revision="${escapeHtml(context.revision)}">
  <header class="preview-header">
    <h1 class="screen-reader-only">${escapeHtml(title)}</h1>
    <nav class="commit-navigation" aria-label="Commit comparison navigation">
      <div class="commit-field">
        <label for="primary-select">Primary commit</label>
        <select id="primary-select"></select>
      </div>
      <div class="commit-field">
        <label for="secondary-select">Secondary commit</label>
        <select id="secondary-select"></select>
      </div>
      <div class="commit-navigation-actions" aria-label="Commit navigation">
        <button id="commit-previous" type="button">Previous commit</button>
        <button id="commit-next" type="button">Next commit</button>
      </div>
    </nav>
    <div class="comments-toolbar">
      <h2 id="comments-heading" class="screen-reader-only">Comments</h2>
      <label for="comments-filter">Status</label>
      <select id="comments-filter">
        <option value="all">All</option>
        <option value="active">Active</option>
        <option value="resolved">Resolved</option>
      </select>
      <label for="comments-mode">Presentation</label>
      <select id="comments-mode">
        <option value="list">List</option>
        <option value="contextual">Contextual</option>
      </select>
    </div>
    <p id="comments-status" class="comments-status" role="status" aria-live="polite"></p>
    <p id="preview-status" class="preview-status" role="status" aria-live="polite">Loading current-branch commits…</p>
  </header>
  <main class="comparison-layout">
    <section id="content-error" class="error-state" role="alert" hidden></section>
    <section id="preview-panes" class="preview-panes" aria-label="Markdown revision comparison"></section>
    <aside class="comparison-sidebar" aria-labelledby="commit-messages-heading">
      <h2 id="commit-messages-heading" class="screen-reader-only">Commit messages</h2>
      <div id="commit-messages"></div>
    </aside>
  </main>
  <section id="comments-panel" class="comments-panel" aria-labelledby="comments-heading" hidden>
    <div id="comments-list"></div>
  </section>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
}

function isWithinRepository(candidate: string, root: string): boolean {
  const relative = path.relative(path.resolve(root), path.resolve(candidate));
  return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith(`..${path.sep}`));
}

function hasUnsavedBuffers(session: PreviewSessionController): boolean {
  const root = session.repositoryRoot;
  if (!root) {
    return false;
  }
  return vscode.workspace.textDocuments.some(
    (document) =>
      document.isDirty &&
      document.uri.scheme === 'file' &&
      isWithinRepository(document.uri.fsPath, root),
  );
}

function commitDetails(preview: CommitPreview): string {
  const branch = preview.branch ?? '(detached HEAD)';
  const changes = preview.changes
    .slice(0, 40)
    .map(
      (change) =>
        `${change.status} ${change.previousPath ? `${change.previousPath} → ` : ''}${change.path}`,
    );
  if (preview.changes.length > changes.length) {
    changes.push(`… and ${preview.changes.length - changes.length} more staged change(s)`);
  }
  return [
    `Repository: ${preview.repository}`,
    `Branch: ${branch}`,
    `Staged changes (${preview.changes.length}):`,
    ...changes,
    '',
    'Commit message:',
    preview.message,
  ].join('\n');
}

export class PreviewPanel implements vscode.Disposable {
  private readonly panel: vscode.WebviewPanel;
  private readonly subscriptions: vscode.Disposable[] = [];
  private context!: RequestEnvelope;
  private session: PreviewSessionController;
  private disposed = false;
  private webviewReady = false;
  private stateSequence = 0;
  private refreshGeneration = 0;
  private postingComment = false;
  private readonly localCommentDecoration: vscode.TextEditorDecorationType;

  private constructor(
    private readonly extensionContext: vscode.ExtensionContext,
    private document: vscode.TextDocument,
    session: PreviewSessionController,
  ) {
    this.session = session;
    this.panel = vscode.window.createWebviewPanel(
      'mdCommits.preview',
      'Markdown Preview',
      vscode.ViewColumn.Beside,
      {
        enableScripts: true,
        retainContextWhenHidden: false,
        localResourceRoots: [vscode.Uri.joinPath(extensionContext.extensionUri, 'dist')],
      },
    );
    this.localCommentDecoration = vscode.window.createTextEditorDecorationType({
      backgroundColor: new vscode.ThemeColor('editor.findMatchHighlightBackground'),
      isWholeLine: true,
      overviewRulerColor: new vscode.ThemeColor('editorOverviewRuler.findMatchForeground'),
      overviewRulerLane: vscode.OverviewRulerLane.Center,
    });
    this.subscriptions.push(
      this.panel.webview.onDidReceiveMessage((message: unknown) => {
        void this.handleMessage(message).catch(() => this.report('The preview action failed safely.'));
      }),
      vscode.workspace.onDidChangeTextDocument(({ document }) => {
        const session = this.session;
        if (
          this.disposed ||
          document.uri.toString() !== session.documentUri
        ) {
          return;
        }
        session.updateWorkingText(document.getText());
        if (session.isShowingWorkingTree) {
          void this.refresh();
        }
      }),
      this.panel.onDidDispose(() => this.onDisposed()),
    );
    this.updateDocument(document, session);
  }

  public static open(
    extensionContext: vscode.ExtensionContext,
    document: vscode.TextDocument,
    session: PreviewSessionController,
    existing?: PreviewPanel,
  ): PreviewPanel {
    if (existing && !existing.disposed) {
      existing.updateDocument(document, session);
      existing.panel.reveal(vscode.ViewColumn.Beside);
      return existing;
    }
    return new PreviewPanel(extensionContext, document, session);
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.subscriptions.splice(0).forEach((subscription) => subscription.dispose());
    this.localCommentDecoration.dispose();
    this.panel.dispose();
  }

  public createDraftAtSelection(editor: vscode.TextEditor): boolean {
    const text = editor.document.getText();
    const selection = editor.selection;
    if (selection.isEmpty) {
      const offset = editor.document.offsetAt(selection.active);
      this.session.createLocalDraftAtInsertion(offset, text);
    } else {
      const start = editor.document.offsetAt(selection.start);
      const end = editor.document.offsetAt(selection.end);
      this.session.createLocalDraftAtSelection(start, end, text);
    }
    void this.refresh();
    this.panel.reveal(vscode.ViewColumn.Beside);
    return true;
  }

  public createDraftAtInsertion(editor: vscode.TextEditor): boolean {
    const offset = editor.document.offsetAt(editor.selection.active);
    this.session.createLocalDraftAtInsertion(offset, editor.document.getText());
    void this.refresh();
    this.panel.reveal(vscode.ViewColumn.Beside);
    return true;
  }

  public goToLocalThread(threadId: string): boolean {
    const thread = this.session.getLocalThread(threadId);
    if (!thread || thread.anchor.state !== 'anchored') return false;
    const editor = vscode.window.visibleTextEditors.find((candidate) =>
      candidate.document.uri.toString() === this.session.documentUri);
    if (!editor) return false;
    const startLine = Math.max(0, (thread.anchor.startLine ?? 1) - 1);
    const endLine = Math.max(startLine, (thread.anchor.endLine ?? thread.anchor.startLine ?? 1) - 1);
    const startCharacter = thread.anchor.startCharacter ?? 0;
    const endCharacter = thread.anchor.endCharacter ?? startCharacter;
    const range = new vscode.Range(
      new vscode.Position(startLine, startCharacter),
      new vscode.Position(endLine, endCharacter),
    );
    editor.setDecorations(this.localCommentDecoration, [range]);
    editor.revealRange(range, vscode.TextEditorRevealType.InCenter);
    void vscode.window.showTextDocument(editor.document, {
      viewColumn: editor.viewColumn,
      preserveFocus: true,
    });
    return true;
  }

  private updateDocument(
    document: vscode.TextDocument,
    session: PreviewSessionController,
  ): void {
    this.document = document;
    this.session = session;
    this.context = {
      requestId: randomBytes(12).toString('hex'),
      documentUri: document.uri.toString(),
      revision: session.activeRevision,
    };
    const title = vscode.workspace.asRelativePath(document.uri, false);
    this.panel.title = `Markdown Preview: ${title}`;
    this.webviewReady = false;
    this.stateSequence = 0;
    this.refreshGeneration += 1;
    this.panel.webview.html = createPanelHtml(
      this.panel.webview,
      this.extensionContext.extensionUri,
      this.context,
      title,
    );
  }

  private async handleMessage(message: unknown): Promise<void> {
    if (
      this.disposed ||
      !isWebviewMessage(message) ||
      !hasMatchingPanel(message, this.context)
    ) {
      return;
    }
    if (message.type !== 'ready' && message.revision !== this.session.activeRevision) {
      return;
    }

    if (message.type === 'ready') {
      this.webviewReady = true;
      await this.refresh();
      return;
    }

    switch (message.type) {
      case 'openExternal':
        await this.openExternal(message.url, message.revision);
        return;
      case 'navigate': {
        const changed =
          message.direction === 'older'
            ? this.session.selectOlder()
            : this.session.selectNewer();
        if (!changed) {
          this.session.report(
            message.direction === 'older'
              ? 'No older displayed revision is available.'
              : 'No newer displayed revision is available.',
          );
        }
        await this.refresh();
        return;
      }
      case 'selectHistory':
        if (!this.session.selectHistory(message.index)) {
          this.session.report('The selected history entry is no longer available.');
        }
        await this.refresh();
        return;
      case 'selectComparison':
        if (!this.session.selectComparison(message.index)) {
          this.session.report('Select a different available secondary revision.');
        }
        await this.refresh();
        return;
      case 'navigateComparison':
        if (!this.session.navigateComparison(message.direction)) {
          this.session.report(`No ${message.direction} secondary revision is available.`);
        }
        await this.refresh();
        return;
      case 'showWorkingTree':
        this.session.showWorkingTree();
        await this.refresh();
        return;
      case 'showRevision':
        if (!this.session.showSelectedRevision()) {
          this.session.report('No committed revision is available to preview.');
        }
        await this.refresh();
        return;
      case 'compareHistory': {
        const changed = message.direction === 'older'
          ? this.session.compareWithOlder()
          : this.session.compareWithNewer();
        if (!changed) {
          this.session.report(
            message.direction === 'older'
              ? 'No older displayed revision is available to compare.'
              : 'No newer displayed revision is available to compare.',
          );
        }
        await this.refresh();
        return;
      }
      case 'setGitHubAccess':
        if (!this.session.isWorkspaceTrusted) {
          this.session.report('Trust this workspace before selecting GitHub access.');
        } else {
          this.session.setGitHubAccess(message.access);
        }
        await this.refresh();
        return;
      case 'loadComments':
        this.session.report('Loading commit comments and associated pull requests…');
        await this.refresh();
        await this.session.loadGitHubComments();
        await this.refresh();
        return;
      case 'selectLocalThread':
        this.session.selectLocalThread(message.threadId);
        if (!this.goToLocalThread(message.threadId)) {
          this.session.report('This comment is approximate or unanchored and cannot safely be highlighted.');
        }
        await this.refresh();
        return;
      case 'setLocalCommentFilter':
        this.session.setLocalCommentFilter(message.filter);
        await this.refresh();
        return;
      case 'setLocalCommentMode':
        this.session.setLocalCommentMode(message.mode);
        await this.refresh();
        return;
      case 'navigateLocalComment':
        if (!this.session.navigateLocalComment(message.direction)) {
          this.session.report('No source-anchored local comments are available.');
        }
        await this.refresh();
        return;
      case 'postLocalComment':
        this.session.postLocalDraft(message.threadId, message.body);
        await this.refresh();
        return;
      case 'replyLocalComment':
        this.session.replyToLocalThread(message.threadId, message.body, message.inReplyToId);
        await this.refresh();
        return;
      case 'editLocalComment':
        this.session.editLocalComment(message.threadId, message.commentId, message.body);
        await this.refresh();
        return;
      case 'deleteLocalComment':
        this.session.deleteLocalComment(message.threadId, message.commentId);
        await this.refresh();
        return;
      case 'cancelLocalDraft':
        this.session.cancelLocalDraft(message.threadId);
        await this.refresh();
        return;
      case 'resolveLocalThread':
        this.session.resolveLocalThread(message.threadId);
        await this.refresh();
        return;
      case 'reopenLocalThread':
        this.session.reopenLocalThread(message.threadId);
        await this.refresh();
        return;
      case 'loadReviewComments':
        this.session.report('Loading pull-request review comments…');
        await this.refresh();
        await this.session.loadReviewComments(message.pullRequestNumber);
        await this.refresh();
        return;
      case 'authorizeGitHub':
        await this.confirmGitHubAuthorization(message.purpose, message.revision);
        await this.refresh();
        return;
      case 'postCommitComment':
        await this.confirmAndPostComment(message.sha, message.body, message.revision);
        return;
      case 'resolveCommitLine': {
        const session = this.session;
        const panelRequestId = this.context.requestId;
        session.report('Resolving the selected line against GitHub’s provider diff…');
        await this.refresh();
        if (
          this.disposed ||
          this.session !== session ||
          this.context.requestId !== panelRequestId ||
          message.revision !== session.activeRevision ||
          message.sha !== session.currentSelectedRevision
        ) {
          return;
        }
        await session.resolveSelectedLineComment(message.sha, message.line);
        if (this.session === session && this.context.requestId === panelRequestId) {
          await this.refresh();
        }
        return;
      }
      case 'postResolvedLineComment':
        await this.confirmAndPostResolvedLineComment(
          message.token,
          message.sha,
          message.line,
          message.body,
          message.revision,
        );
        return;
      case 'cancelResolvedLineComment':
        this.session.cancelResolvedLineComment(message.token);
        await this.refresh();
        return;
      case 'prepareCommit': {
        const result = await this.session.prepareCommit(
          message.message,
          hasUnsavedBuffers(this.session),
        );
        if (result.status === 'error') {
          this.session.report(result.message);
        }
        await this.refresh();
        return;
      }
      case 'confirmCommit':
        await this.confirmAndCommit(message.token, message.revision);
        return;
      case 'cancelCommit':
        await this.session.cancelCommitPreview();
        await this.refresh();
        return;
    }
  }

  private async openExternal(url: string, revision: string): Promise<void> {
    if (!isAllowedExternalUrl(url)) {
      return;
    }
    const selection = await vscode.window.showWarningMessage(
      `Open this external link?\n${url}`,
      { modal: true },
      'Open',
    );
    if (
      selection === 'Open' &&
      !this.disposed &&
      revision === this.session.activeRevision
    ) {
      await vscode.env.openExternal(vscode.Uri.parse(url));
    }
  }

  private async confirmGitHubAuthorization(
    purpose: 'read' | 'write',
    revision: string,
  ): Promise<void> {
    const session = this.session;
    const panelRequestId = this.context.requestId;
    if (!session.isWorkspaceTrusted) {
      session.report('Trust this workspace before authorizing GitHub access.');
      await this.refresh();
      return;
    }
    const access = session.currentGitHubAccess;
    const permissionDetails = access === 'private'
      ? 'This requests GitHub’s broad repo scope. It can grant read and write access to private repositories across your account, not only this repository.'
      : purpose === 'write'
        ? 'This requests public_repo write access for public repositories. It does not request private-repository access.'
        : 'Public repository reads use only public access; no private-repository scope is requested.';
    const selection = await vscode.window.showWarningMessage(
      `Authorize GitHub ${access} repository ${purpose} access?`,
      {
        modal: true,
        detail:
          `VS Code will handle sign-in. Credentials remain in the extension host. No comment is posted by signing in.\n\n${permissionDetails}`,
      },
      'Sign in',
    );
    if (selection !== 'Sign in') {
      session.report('GitHub sign-in canceled; no remote action occurred.');
      return;
    }
    if (
      this.disposed ||
      this.session !== session ||
      this.context.requestId !== panelRequestId ||
      session.currentGitHubAccess !== access ||
      revision !== session.activeRevision
    ) {
      return;
    }
    session.report(`Requesting explicit GitHub ${purpose} authorization…`);
    await this.refresh();
    await session.authorizeGitHub(purpose, access === 'private');
  }

  private async confirmAndPostComment(
    sha: string,
    body: string,
    revision: string,
  ): Promise<void> {
    const session = this.session;
    const panelRequestId = this.context.requestId;
    if (
      !session.currentSelectedRevision ||
      sha !== session.currentSelectedRevision ||
      body.length > 10_000 ||
      !body.trim()
    ) {
      this.session.report('Select a committed revision and enter a nonempty comment.');
      await this.refresh();
      return;
    }
    if (this.postingComment) {
      session.report('A commit comment action is already awaiting confirmation.');
      await this.refresh();
      return;
    }
    this.postingComment = true;
    try {
      const discovery = await session.discoverCommentTarget();
      if (!('target' in discovery)) {
        session.report('No confirmed GitHub comment destination is available.');
        await this.refresh();
        return;
      }
      if (
        this.disposed ||
        this.session !== session ||
        this.context.requestId !== panelRequestId ||
        revision !== session.activeRevision ||
        sha !== session.currentSelectedRevision
      ) {
        return;
      }
      const target = discovery.target;
      const selection = await vscode.window.showWarningMessage(
        `Post a commit comment to ${target.owner}/${target.repo}?`,
        {
          modal: true,
          detail: `Commit-wide comment; no file or line anchor.\nCommit: ${sha}\nDestination: ${target.owner}/${target.repo}\n\nComment body:\n${body}`,
        },
        'Post comment',
      );
      if (selection !== 'Post comment') {
        session.report('Comment canceled; no remote write occurred.');
        await this.refresh();
        return;
      }
      if (
        this.disposed ||
        this.session !== session ||
        this.context.requestId !== panelRequestId ||
        revision !== session.activeRevision ||
        sha !== session.currentSelectedRevision
      ) {
        session.report('The selected revision changed; no comment was posted.');
        await this.refresh();
        return;
      }
      const result = await session.postCommitComment(target, sha, body, true);
      if (result.status === 'posted') {
        session.report(
          `Commit comment posted to ${target.owner}/${target.repo}. No Git commit or push occurred.`,
        );
      }
      if (this.session === session && this.context.requestId === panelRequestId) {
        await this.refresh();
      }
    } finally {
      this.postingComment = false;
    }
  }

  private async confirmAndPostResolvedLineComment(
    token: string,
    sha: string,
    line: number,
    body: string,
    revision: string,
  ): Promise<void> {
    const session = this.session;
    const panelRequestId = this.context.requestId;
    const preview = session.pendingLineCommentPreview;
    if (
      !preview ||
      preview.token !== token ||
      preview.sha.toLowerCase() !== sha.toLowerCase() ||
      preview.line !== line ||
      sha !== session.currentSelectedRevision ||
      body.length > 10_000 ||
      !body.trim()
    ) {
      session.cancelResolvedLineComment(token);
      session.report('The resolved file/line context is stale; resolve it again.');
      await this.refresh();
      return;
    }

    const target = preview.target;
    const selection = await vscode.window.showWarningMessage(
      `Post a file/line commit comment to ${target.owner}/${target.repo}?`,
      {
        modal: true,
        detail:
          `Target: ${target.owner}/${target.repo}\n` +
          `Commit: ${preview.sha}\n` +
          `File: ${preview.path}\n` +
          `Selected commit new-side source line: ${preview.line}\n` +
          `Resolved GitHub diff position: ${preview.position}\n\n` +
          `Comment body:\n${body}`,
      },
      'Post file/line comment',
    );
    if (selection !== 'Post file/line comment') {
      session.cancelResolvedLineComment(token);
      await this.refresh();
      return;
    }
    if (
      this.disposed ||
      this.session !== session ||
      this.context.requestId !== panelRequestId ||
      revision !== session.activeRevision ||
      sha !== session.currentSelectedRevision ||
      session.pendingLineCommentPreview?.token !== token
    ) {
      session.cancelResolvedLineComment(token);
      session.report('The selected context changed; no line comment was posted.');
      await this.refresh();
      return;
    }

    await session.postResolvedLineComment(token, sha, line, body, true);
    if (this.session === session && this.context.requestId === panelRequestId) {
      await this.refresh();
    }
  }

  private async confirmAndCommit(token: string, revision: string): Promise<void> {
    const session = this.session;
    const panelRequestId = this.context.requestId;
    const preview = session.preparedCommit;
    if (!preview || preview.token !== token) {
      session.report('The commit preview expired; review staged changes again.');
      await this.refresh();
      return;
    }
    const selection = await vscode.window.showWarningMessage(
      `Commit ${preview.changes.length} staged change(s) in ${path.basename(preview.repository)}?`,
      { modal: true, detail: commitDetails(preview) },
      'Commit staged changes',
    );
    if (selection !== 'Commit staged changes') {
      await session.cancelCommitPreview();
      await this.refresh();
      return;
    }
    if (
      this.disposed ||
      this.session !== session ||
      this.context.requestId !== panelRequestId ||
      revision !== session.activeRevision ||
      session.preparedCommit?.token !== token
    ) {
      await session.cancelCommitPreview();
      session.report('The commit preview is stale; no commit was made.');
      await this.refresh();
      return;
    }
    const result = await session.commitPrepared(
      token,
      true,
      hasUnsavedBuffers(session),
    );
    if (result.status === 'error') {
      session.report(result.message);
    }
    if (this.session === session && this.context.requestId === panelRequestId) {
      await this.refresh();
    }
  }

  private async refresh(): Promise<void> {
    if (this.disposed || !this.webviewReady) {
      return;
    }
    const generation = ++this.refreshGeneration;
    try {
      const state = await this.session.view();
      if (this.disposed || generation !== this.refreshGeneration) {
        return;
      }
      const revision = this.session.activeRevision;
      this.context = { ...this.context, revision };
      await this.panel.webview.postMessage({
        type: 'panelState',
        ...this.context,
        sequence: ++this.stateSequence,
        state,
      });
    } catch {
      this.session.report('The preview state could not be refreshed.');
    }
  }

  private report(message: string): void {
    this.session.report(message);
    void this.refresh();
  }

  private onDisposed(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.subscriptions.splice(0).forEach((subscription) => subscription.dispose());
  }
}
