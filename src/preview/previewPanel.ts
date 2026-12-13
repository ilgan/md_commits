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
    <h1>${escapeHtml(title)}</h1>
    <p id="revision-label" class="revision-label">Working-tree snapshot</p>
    <div class="toolbar" aria-label="Secondary revision navigation">
      <button id="older-button" type="button">← Previous</button>
      <button id="newer-button" type="button">Next →</button>
      <button id="compare-button" type="button">Compare selected revisions</button>
      <button id="revision-button" type="button">Preview primary</button>
      <button id="working-button" type="button">Working tree</button>
    </div>
    <div id="comparison-revisions" class="comparison-revisions" aria-label="Selected commits"></div>
    <label for="comparison-select">Secondary revision</label>
    <select id="comparison-select"></select>
  </header>
  <p id="preview-status" class="preview-status" role="status" aria-live="polite">Loading preview…</p>
  <main>
    <section id="content-error" class="error-state" role="alert" hidden></section>
    <div class="comparison-layout">
      <div id="preview-intro" class="preview-intro"></div>
      <section id="preview-panes" class="preview-panes" aria-label="Markdown revision preview"></section>
      <aside class="comparison-sidebar" aria-labelledby="annotations-heading">
        <h2 id="annotations-heading">Comments and commit messages</h2>
        <div id="annotation-summary"></div>
        <div id="unplaced-comments"></div>
      </aside>
    </div>
    <details class="history-section">
      <summary id="history-heading">Choose primary revision from Git history</summary>
      <p class="history-policy">Select the primary revision below. History follows the current branch's first-parent file history; renames use Git heuristics. Other merge-side history and entries beyond the displayed limit may be omitted.</p>
      <p id="history-status" role="status"></p>
      <ol id="history-list" class="history-list"></ol>
      <div id="selected-revision" class="selected-revision"></div>
      <p>In the comparison, <ins class="comparison-primary">green and underlined</ins> is primary-only text; <del class="comparison-secondary">red and struck through</del> is secondary-only text. Unchanged text is unmarked.</p>
    </details>
    <section aria-labelledby="github-heading" class="github-section">
      <h2 id="github-heading">GitHub comments</h2>
      <p>Read commit comments and discover associated pull requests. Review comments are read only after selecting an associated pull request.</p>
      <label for="github-access">Repository access</label>
      <select id="github-access">
        <option value="public">Public repositories (least privilege)</option>
        <option value="private">Private repositories (broad repo scope)</option>
      </select>
      <p>Private access requests GitHub's broad <code>repo</code> scope, which can read and write private repositories in your account. Selecting this does not authorize access; a separate VS Code confirmation is required.</p>
      <div class="toolbar">
        <button id="load-comments-button" type="button">Load comments for selected commit</button>
        <button id="authorize-read-button" type="button" hidden>Sign in for GitHub read access</button>
      </div>
      <p id="github-target" class="github-target" hidden></p>
      <p id="github-status" role="status" aria-live="polite"></p>
      <h3>Commit comments</h3>
      <ol id="commit-comments" class="comment-list"></ol>
      <div class="toolbar">
        <label for="pull-request-select">Associated pull request</label>
        <select id="pull-request-select"></select>
        <button id="load-review-button" type="button">Load review comments</button>
      </div>
      <h3>Pull-request review comments</h3>
      <ol id="review-comments" class="comment-list"></ol>
      <div class="comment-compose" aria-labelledby="line-comment-heading">
        <h3 id="line-comment-heading">File/line commit comment</h3>
        <p>Resolve a positive line in the selected commit’s file against GitHub’s new-side provider diff. Unchanged, binary, merge, unsupported, or incomplete diffs cannot be anchored.</p>
        <p id="selected-file-path" class="pane-metadata"></p>
        <label for="line-comment-line">Source line in selected revision</label>
        <input id="line-comment-line" type="number" min="1" step="1" inputmode="numeric">
        <button id="resolve-line-comment-button" type="button">Resolve selected file line</button>
        <label for="line-comment-body">File/line comment body</label>
        <textarea id="line-comment-body" rows="4" maxlength="10000"></textarea>
        <p id="line-comment-status" role="status" aria-live="polite"></p>
        <div id="line-comment-preview" class="line-comment-preview"></div>
      </div>
      <div class="comment-compose">
        <p>Posting creates a commit-wide comment only; this preview cannot attach it to a file or row. No source line is sent as a diff position.</p>
        <label for="comment-body">New commit-wide comment (not saved until you confirm)</label>
        <textarea id="comment-body" rows="4" maxlength="10000"></textarea>
        <div class="toolbar">
          <button id="post-comment-button" type="button">Review and post commit comment</button>
          <button id="authorize-write-button" type="button" hidden>Sign in for GitHub write access</button>
        </div>
      </div>
    </section>
    <section aria-labelledby="commit-heading" class="commit-section">
      <h2 id="commit-heading">Local Git commit</h2>
      <p>Only already-staged changes can be committed. Unsaved buffers, configured hooks, and in-progress Git operations are refused. This action never pushes or posts a comment.</p>
      <label for="commit-message">Commit message</label>
      <textarea id="commit-message" rows="3" maxlength="65536"></textarea>
      <div class="toolbar">
        <button id="prepare-commit-button" type="button">Review staged changes</button>
      </div>
      <div id="commit-preview" class="commit-preview" hidden></div>
    </section>
  </main>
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

  private constructor(
    private readonly extensionContext: vscode.ExtensionContext,
    document: vscode.TextDocument,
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
    this.panel.dispose();
  }

  private updateDocument(
    document: vscode.TextDocument,
    session: PreviewSessionController,
  ): void {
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
