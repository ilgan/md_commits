import {
  hasMatchingPanel,
  isAllowedExternalUrl,
  isHostMessage,
  type PanelStateMessage,
  type RequestEnvelope,
  type WebviewMessage,
} from '../shared/protocol';
import type {
  CommentView,
  ContentPaneView,
  PreviewSessionView,
} from '../preview/session';
import { findCommentBlock, type AnnotationRange } from './annotationPlacement';

type BrowserElement = InstanceType<typeof globalThis.Element>;
type BrowserHTMLElement = InstanceType<typeof globalThis.HTMLElement>;
type BrowserButton = InstanceType<typeof globalThis.HTMLButtonElement>;
type BrowserInput = InstanceType<typeof globalThis.HTMLInputElement>;
type BrowserSelect = InstanceType<typeof globalThis.HTMLSelectElement>;
type BrowserTextarea = InstanceType<typeof globalThis.HTMLTextAreaElement>;

declare function acquireVsCodeApi(): {
  postMessage(message: WebviewMessage): Promise<boolean> | boolean;
};

const vscode = acquireVsCodeApi();
const browserDocument = globalThis.document;
const browserWindow = globalThis.window;
const body = browserDocument.body;
const context: RequestEnvelope = {
  requestId: body.dataset.requestId ?? '',
  documentUri: body.dataset.documentUri ?? '',
  revision: body.dataset.revision ?? '',
};
const status = browserDocument.getElementById('preview-status');
const revisionLabel = browserDocument.getElementById('revision-label');
const historyStatus = browserDocument.getElementById('history-status');
const historyList = browserDocument.getElementById('history-list');
const selectedRevision = browserDocument.getElementById('selected-revision');
const previewIntro = browserDocument.getElementById('preview-intro');
const contentPanes = browserDocument.getElementById('preview-panes');
const comparisonSelect = browserDocument.getElementById('comparison-select') as BrowserSelect | null;
const comparisonRevisions = browserDocument.getElementById('comparison-revisions');
const annotationSummary = browserDocument.getElementById('annotation-summary');
const unplacedComments = browserDocument.getElementById('unplaced-comments');
const contentError = browserDocument.getElementById('content-error');
const githubStatus = browserDocument.getElementById('github-status');
const githubTarget = browserDocument.getElementById('github-target');
const commitComments = browserDocument.getElementById('commit-comments');
const reviewComments = browserDocument.getElementById('review-comments');
const pullRequestSelect = browserDocument.getElementById(
  'pull-request-select',
) as BrowserSelect | null;
const githubAccessSelect = browserDocument.getElementById(
  'github-access',
) as BrowserSelect | null;
const commentBody = browserDocument.getElementById(
  'comment-body',
) as BrowserTextarea | null;
const lineCommentLine = browserDocument.getElementById(
  'line-comment-line',
) as BrowserInput | null;
const lineCommentBody = browserDocument.getElementById(
  'line-comment-body',
) as BrowserTextarea | null;
const selectedFilePath = browserDocument.getElementById('selected-file-path');
const lineCommentStatus = browserDocument.getElementById('line-comment-status');
const lineCommentPreview = browserDocument.getElementById('line-comment-preview');
const commitMessage = browserDocument.getElementById(
  'commit-message',
) as BrowserTextarea | null;
const commitPreview = browserDocument.getElementById('commit-preview');
const controls = new Map<string, BrowserButton>();
let currentState: PreviewSessionView | undefined;
let currentSequence = 0;
type WebviewPayload = WebviewMessage extends infer Message
  ? Message extends RequestEnvelope
    ? Omit<Message, keyof RequestEnvelope>
    : never
  : never;

for (const id of [
  'newer-button',
  'older-button',
  'revision-button',
  'compare-button',
  'working-button',
  'load-comments-button',
  'authorize-read-button',
  'load-review-button',
  'post-comment-button',
  'resolve-line-comment-button',
  'authorize-write-button',
  'prepare-commit-button',
]) {
  const control = browserDocument.getElementById(id);
  if (control instanceof globalThis.HTMLButtonElement) {
    controls.set(id, control);
  }
}

function setText(element: BrowserElement | null, text: string): void {
  if (element) {
    element.textContent = text;
  }
}

function setButtonDisabled(id: string, disabled: boolean): void {
  const button = controls.get(id);
  if (button) {
    button.disabled = disabled;
  }
}

function post(message: WebviewPayload): void {
  void vscode.postMessage({
    ...context,
    ...message,
  } as WebviewMessage);
}

function addButton(
  parent: BrowserElement,
  label: string,
  action: string,
  value?: string,
): BrowserButton {
  const button = browserDocument.createElement('button');
  button.type = 'button';
  button.textContent = label;
  button.dataset.action = action;
  if (value !== undefined) {
    button.dataset.value = value;
  }
  parent.append(button);
  return button;
}

function renderHistory(state: PreviewSessionView): void {
  if (!historyList) {
    return;
  }
  historyList.replaceChildren();
  if (state.history.length === 0) {
    const empty = browserDocument.createElement('li');
    empty.textContent = 'No committed history is available for this file.';
    historyList.append(empty);
  } else {
    state.history.forEach((entry, index) => {
      const item = browserDocument.createElement('li');
      const button = addButton(
        item,
        `${index === 0 ? 'Current HEAD (at load) — ' : ''}${entry.subject || '(no subject)'} — ${entry.author || 'Unknown author'} — ${entry.revision.slice(0, 12)}`,
        'selectHistory',
        String(index),
      );
      button.setAttribute('aria-pressed', String(index === state.selectedIndex));
      historyList.append(item);
    });
  }

  if (state.historyError) {
    setText(historyStatus, state.historyError);
  } else if (state.historyHasMore) {
    setText(
      historyStatus,
      'Older history exists beyond the 100-entry display limit and is not navigable in this preview.',
    );
  } else if (state.history.length === 0) {
    setText(historyStatus, 'This file may be untracked or have no commits.');
  } else {
    setText(historyStatus, 'History is first-parent, newest first; merge-side history may be omitted.');
  }

  const selected = state.selectedIndex === null
    ? undefined
    : state.history[state.selectedIndex];
  if (selected) {
    setText(
      selectedRevision,
      `Primary revision ${selected.revision}\nAuthor: ${selected.author || 'Unknown'}\nDate: ${selected.authoredAt}\n${selected.subject}\nPath at this revision: ${selected.path}`,
    );
  } else {
    setText(selectedRevision, 'No committed revision is selected.');
  }

  if (comparisonSelect) {
    comparisonSelect.replaceChildren();
    const placeholder = browserDocument.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Select a secondary revision';
    comparisonSelect.append(placeholder);
    state.history.forEach((entry, index) => {
      if (index === state.selectedIndex) return;
      const option = browserDocument.createElement('option');
      option.value = String(index);
      option.textContent = `${index === 0 ? 'Current HEAD (at load) — ' : ''}${entry.subject || '(no subject)'} — ${entry.revision.slice(0, 12)} — ${entry.path}`;
      comparisonSelect.append(option);
    });
    comparisonSelect.value = state.comparisonIndex === null ? '' : String(state.comparisonIndex);
    comparisonSelect.disabled = state.history.length < 2;
  }
  const canNavigate = (step: number): boolean => {
    if (state.comparisonIndex === null) return false;
    let index = state.comparisonIndex + step;
    if (index === state.selectedIndex) index += step;
    return index >= 0 && index < state.history.length;
  };
  setButtonDisabled('newer-button', !canNavigate(-1));
  setButtonDisabled('older-button', !canNavigate(1));
  setButtonDisabled('compare-button', state.comparisonIndex === null);
  setButtonDisabled('revision-button', state.selectedIndex === null);
  setButtonDisabled(
    'load-comments-button',
    !state.canUseGitHub || state.selectedRevision === null,
  );
  setButtonDisabled(
    'post-comment-button',
    !state.canUseGitHub || state.selectedRevision === null,
  );
}

function renderRevisionDetails(state: PreviewSessionView): void {
  if (!comparisonRevisions || !annotationSummary) return;
  comparisonRevisions.replaceChildren();
  annotationSummary.replaceChildren();
  const messages = browserDocument.createElement('details');
  const messagesHeading = browserDocument.createElement('summary');
  messagesHeading.textContent = 'Selected commit messages';
  messages.append(messagesHeading);
  for (const [label, index] of [
    ['Primary', state.selectedIndex],
    ['Secondary', state.comparisonIndex],
  ] as const) {
    const entry = index === null ? undefined : state.history[index];
    const card = browserDocument.createElement('div');
    card.className = 'revision-card';
    const title = browserDocument.createElement('strong');
    title.textContent = `${label}${index === 0 ? ' — current HEAD (at load)' : ''}`;
    card.append(title);
    const details = browserDocument.createElement('p');
    details.textContent = entry
      ? `${entry.revision.slice(0, 12)} — ${entry.subject || '(no subject)'} — ${entry.author || 'Unknown author'} — ${entry.authoredAt}`
      : 'No revision selected';
    if (entry) details.title = `${entry.revision}\n${entry.path}`;
    card.append(details);
    comparisonRevisions.append(card);
    if (entry) {
      const message = browserDocument.createElement('p');
      message.textContent = `${label} commit message (${entry.revision.slice(0, 12)}): ${entry.subject || '(no subject)'}`;
      messages.append(message);
    }
  }
  const notice = browserDocument.createElement('p');
  notice.className = 'pane-metadata';
  notice.textContent = 'Commit messages describe commits, not individual changes. Load GitHub comments below to display them here.';
  messages.append(notice);
  annotationSummary.append(messages);
}

function renderPane(parent: BrowserElement, pane: ContentPaneView): void {
  const section = browserDocument.createElement('section');
  section.className = `revision-pane revision-pane-${pane.side}`;
  const heading = browserDocument.createElement('h3');
  heading.textContent = pane.label;
  const metadata = browserDocument.createElement('p');
  metadata.className = 'pane-metadata';
  metadata.textContent = `${pane.path} — ${pane.revision}`;
  if (previewIntro) previewIntro.append(heading, metadata);
  const rendered = browserDocument.createElement('div');
  rendered.className = 'rendered-markdown preview-content';
  rendered.innerHTML = pane.html;
  section.append(rendered);
  parent.append(section);
}

function renderCommentList(
  parent: BrowserElement | null,
  comments: readonly CommentView[],
): void {
  if (!parent) {
    return;
  }
  parent.replaceChildren();
  if (comments.length === 0) {
    const empty = browserDocument.createElement('li');
    empty.textContent = 'No comments to display for this result.';
    parent.append(empty);
    return;
  }

  for (const comment of comments) {
    parent.append(renderCommentCard(comment, 'li'));
  }
}

function renderCommentCard(comment: CommentView, tag: 'li' | 'article'): BrowserElement {
  const item = browserDocument.createElement(tag);
  item.className = 'comment-card';
  const heading = browserDocument.createElement('h4');
  heading.textContent = `${comment.author ?? 'Unknown author'} — ${comment.createdAt}`;
  item.append(heading);
  const anchor = browserDocument.createElement('p');
  anchor.className = `anchor-status anchor-${comment.anchorState}`;
  anchor.textContent = describeAnchor(comment);
  item.append(anchor);
  const text = browserDocument.createElement('p');
  text.className = 'comment-body';
  text.textContent = comment.body;
  item.append(text);
  if (comment.inReplyToId !== null) {
    const reply = browserDocument.createElement('p');
    reply.textContent = `Reply to comment ${comment.inReplyToId}.`;
    item.append(reply);
  }
  if (isAllowedExternalUrl(comment.url)) {
    addButton(item, 'Open on GitHub…', 'openExternal', comment.url);
  }
  return item;
}

function renderAnnotations(state: PreviewSessionView): void {
  if (!unplacedComments || !contentPanes) return;
  unplacedComments.replaceChildren();
  const github = state.github;
  const statusMessages = [github.commitError, github.reviewError].filter(
    (message): message is string => Boolean(message),
  );
  if (github.commitState === 'partial' || github.reviewState === 'partial') {
    statusMessages.push('Some comments could not be loaded.');
  }
  if (statusMessages.length > 0) {
    const status = browserDocument.createElement('p');
    status.setAttribute('role', 'status');
    status.textContent = statusMessages.join(' ');
    unplacedComments.append(status);
  }
  const comments = [...state.github.commitComments, ...state.github.reviewComments];
  const selected = state.selectedIndex === null ? undefined : state.history[state.selectedIndex];
  const rows = Array.from(contentPanes.querySelectorAll<BrowserHTMLElement>(
    '.comparison-row[data-primary-start][data-primary-end]',
  ));
  const ranges: AnnotationRange[] = rows.map((row) => ({
    startLine: Number(row.dataset.primaryStart),
    endLine: Number(row.dataset.primaryEnd),
  }));
  const unplaced: CommentView[] = [];
  for (const comment of comments) {
    const index = state.mode === 'comparison' && selected
      ? findCommentBlock(comment, selected.revision, selected.path, ranges)
      : undefined;
    const notes = index === undefined ? null : rows[index].querySelector('.comparison-row-notes');
    if (notes) {
      const card = renderCommentCard(comment, 'article');
      const location = browserDocument.createElement('p');
      location.textContent = 'Shown beside the Markdown block containing this line; not an exact text selection.';
      card.prepend(location);
      notes.append(card);
    } else {
      unplaced.push(comment);
    }
  }
  if (unplaced.length > 0) {
    const details = browserDocument.createElement('details');
    const summary = browserDocument.createElement('summary');
    summary.textContent = `Comments without a matching block (${unplaced.length})`;
    details.append(summary);
    for (const comment of unplaced) details.append(renderCommentCard(comment, 'article'));
    unplacedComments.append(details);
  } else if (comments.length === 0) {
    const empty = browserDocument.createElement('p');
    empty.textContent = github.commitState === 'idle'
      ? 'GitHub comments have not been loaded.'
      : github.commitState === 'complete' && github.reviewState !== 'partial' && github.reviewState !== 'error'
        ? 'No loaded comments. Review comments are loaded separately.'
        : 'No comments are available in the loaded results.';
    unplacedComments.append(empty);
  }
}
function describeAnchor(comment: CommentView): string {
  if (
    comment.anchorState === 'anchored' &&
    comment.path &&
    comment.line !== null
  ) {
    return `Anchored to this exact selected revision: ${comment.path}:${comment.line} (${comment.side ?? 'RIGHT'}).`;
  }
  if (comment.path || comment.line !== null || comment.originalLine !== null) {
    const location = [
      comment.path ?? 'unknown path',
      comment.line !== null
        ? `line ${comment.line}`
        : comment.originalLine !== null
          ? `original line ${comment.originalLine}`
          : 'line unavailable',
    ].join(', ');
    const commit = comment.commitId ?? comment.originalCommitId;
    return `Approximate original location (${location}${commit ? `, commit ${commit.slice(0, 12)}` : ''}); not remapped to this revision.`;
  }
  return 'Unanchored commit-level comment; no source line is asserted.';
}

function renderPullRequests(state: PreviewSessionView): void {
  if (!pullRequestSelect) {
    return;
  }
  pullRequestSelect.replaceChildren();
  const placeholder = browserDocument.createElement('option');
  placeholder.value = '';
  placeholder.textContent = 'Select an associated pull request';
  pullRequestSelect.append(placeholder);
  for (const request of state.github.pullRequests) {
    const option = browserDocument.createElement('option');
    option.value = String(request.number);
    option.textContent = `#${request.number} ${request.title} (${request.state})`;
    option.selected = request.number === state.github.selectedPullRequest;
    pullRequestSelect.append(option);
  }
  setButtonDisabled(
    'load-review-button',
    state.github.pullRequests.length === 0 || !pullRequestSelect.value,
  );
}

function renderGitHub(state: PreviewSessionView): void {
  const github = state.github;
  const messages = [
    github.notice,
    github.commitError,
    github.pullRequestError,
    github.reviewError,
    github.targetError,
  ].filter((message): message is string => Boolean(message));
  if (github.commitState === 'partial') {
    messages.push('Commit comments are partial; some pages could not be loaded.');
  }
  if (github.pullRequestState === 'partial') {
    messages.push('Pull-request discovery is partial; some results may be missing.');
  }
  if (github.reviewState === 'partial') {
    messages.push('Review comments are partial; some pages could not be loaded.');
  }
  setText(githubStatus, messages.join(' '));
  setText(
    githubTarget,
    github.target
      ? `GitHub destination: ${github.target.owner}/${github.target.repo}`
      : '',
  );
  if (githubTarget) {
    githubTarget.hidden = !github.target;
  }
  if (githubAccessSelect) {
    githubAccessSelect.value = github.access;
    githubAccessSelect.disabled = !state.canUseGitHub;
  }
  for (const id of [
    'authorize-read-button',
    'load-review-button',
    'authorize-write-button',
  ]) {
    setButtonDisabled(id, !state.canUseGitHub);
  }
  renderCommentList(commitComments, github.commitComments);
  renderCommentList(reviewComments, github.reviewComments);
  renderPullRequests(state);

  const authorizeRead = controls.get('authorize-read-button');
  if (authorizeRead) {
    authorizeRead.hidden = github.authorization !== 'read';
    authorizeRead.textContent = github.access === 'private'
      ? 'Confirm private access and sign in for read'
      : 'Sign in for GitHub read access';
  }
  const authorizeWrite = controls.get('authorize-write-button');
  if (authorizeWrite) {
    authorizeWrite.hidden = github.authorization !== 'write';
    authorizeWrite.textContent = github.access === 'private'
      ? 'Confirm private access and sign in for write'
      : 'Sign in for GitHub write access';
  }
}

function renderCommitPreview(state: PreviewSessionView): void {
  if (!commitPreview) {
    return;
  }
  commitPreview.replaceChildren();
  const preview = state.commitPreview;
  commitPreview.hidden = !preview;
  if (!preview) {
    return;
  }
  const heading = browserDocument.createElement('h3');
  heading.textContent = 'Confirm staged commit';
  commitPreview.append(heading);
  const repository = browserDocument.createElement('p');
  repository.textContent = `Repository: ${preview.repository}`;
  commitPreview.append(repository);
  const branch = browserDocument.createElement('p');
  branch.textContent = `Branch: ${preview.branch ?? '(detached HEAD)'}`;
  commitPreview.append(branch);
  const list = browserDocument.createElement('ul');
  for (const change of preview.changes) {
    const item = browserDocument.createElement('li');
    item.textContent = `${change.status} ${change.previousPath ? `${change.previousPath} → ` : ''}${change.path}`;
    list.append(item);
  }
  commitPreview.append(list);
  const message = browserDocument.createElement('pre');
  message.textContent = preview.message;
  commitPreview.append(message);
  addButton(commitPreview, 'Confirm with VS Code…', 'confirmCommit', preview.token);
  addButton(commitPreview, 'Cancel commit', 'cancelCommit');
}

function renderLineComment(state: PreviewSessionView): void {
  const selected = state.selectedIndex === null
    ? undefined
    : state.history[state.selectedIndex];
  setText(
    selectedFilePath,
    selected
      ? `Selected revision file: ${selected.path} (${selected.revision})`
      : 'Select a committed revision to enable file/line comments.',
  );
  setText(lineCommentStatus, state.lineCommentStatus ?? '');
  if (lineCommentPreview) {
    lineCommentPreview.replaceChildren();
    const preview = state.lineCommentPreview;
    if (preview) {
      const details = browserDocument.createElement('p');
      details.textContent =
        `Resolved destination ${preview.target.owner}/${preview.target.repo}; ` +
        `commit ${preview.sha}; file ${preview.path}; source line ${preview.line}; ` +
        `GitHub diff position ${preview.position}.`;
      lineCommentPreview.append(details);
      addButton(
        lineCommentPreview,
        'Review and post file/line comment…',
        'postResolvedLineComment',
        preview.token,
      );
      addButton(
        lineCommentPreview,
        'Cancel resolved line',
        'cancelResolvedLineComment',
        preview.token,
      );
    }
  }
  setButtonDisabled(
    'resolve-line-comment-button',
    !state.canUseGitHub || state.selectedRevision === null,
  );
}

function renderState(message: PanelStateMessage): void {
  const state = message.state;
  currentState = state;
  context.revision = message.revision;
  const secondary = state.comparisonIndex === null
    ? undefined
    : state.history[state.comparisonIndex];
  setText(revisionLabel, state.mode === 'working'
    ? 'Working-tree snapshot'
    : state.mode === 'comparison' && secondary
      ? `Primary ${state.selectedRevision}; secondary ${secondary.revision}`
      : `Revision ${state.selectedRevision}`);
  if (contentPanes) {
    contentPanes.replaceChildren();
    previewIntro?.replaceChildren();
    for (const pane of state.panes) {
      renderPane(contentPanes, pane);
    }
  }
  if (contentError) {
    contentError.hidden = !state.contentError;
    setText(contentError, state.contentError ?? '');
  }
  setText(
    status,
    state.notice ??
      state.contentError ??
      (state.mode === 'comparison'
        ? 'Comparing the selected primary and secondary revisions.'
        : state.mode === 'revision'
          ? 'Previewing the selected immutable revision.'
          : 'Previewing a working-tree snapshot.'),
  );
  renderHistory(state);
  renderRevisionDetails(state);
  renderAnnotations(state);
  renderGitHub(state);
  renderLineComment(state);
  renderCommitPreview(state);
  const busy = contentPanes?.querySelector('[aria-busy]');
  busy?.setAttribute('aria-busy', 'false');
  browserDocument.querySelector('main')?.setAttribute('aria-busy', 'false');
  setButtonDisabled('prepare-commit-button', !state.canCommit);
}

function getHostState(message: unknown) {
  return isHostMessage(message) ? message : undefined;
}

function sendReady(): void {
  post({ type: 'ready' });
}

browserWindow.addEventListener('message', (event) => {
  const message = getHostState(event.data);
  if (
    !message ||
    !hasMatchingPanel(message, context) ||
    message.sequence <= currentSequence
  ) {
    return;
  }
  currentSequence = message.sequence;
  renderState(message);
});

browserDocument.addEventListener('click', (event) => {
  const target = event.target;
  if (!(target instanceof globalThis.Element)) {
    return;
  }
  const button = target.closest('button');
  if (!button) {
    return;
  }

  const action = button.dataset.action;
  if (action === 'openExternal') {
    const url = button.dataset.value;
    if (url && isAllowedExternalUrl(url)) {
      post({ type: 'openExternal', url });
    }
    return;
  }
  if (action === 'selectHistory') {
    const index = Number(button.dataset.value);
    if (Number.isSafeInteger(index) && index >= 0) {
      post({ type: 'selectHistory', index });
    }
    return;
  }
  if (action === 'confirmCommit') {
    const token = button.dataset.value;
    if (token) {
      post({ type: 'confirmCommit', token });
    }
    return;
  }
  if (action === 'cancelCommit') {
    post({ type: 'cancelCommit' });
    return;
  }
  if (action === 'postResolvedLineComment') {
    const preview = currentState?.lineCommentPreview;
    const body = lineCommentBody?.value ?? '';
    if (!preview || !body.trim()) {
      setText(lineCommentStatus, 'Resolve a selected file line and enter a comment body.');
      return;
    }
    post({
      type: 'postResolvedLineComment',
      token: preview.token,
      sha: preview.sha,
      line: preview.line,
      body,
    });
    return;
  }
  if (action === 'cancelResolvedLineComment') {
    const token = button.dataset.value;
    if (token) {
      post({ type: 'cancelResolvedLineComment', token });
    }
  }
});

for (const [id, action] of [
  ['newer-button', { type: 'navigateComparison', direction: 'newer' }],
  ['older-button', { type: 'navigateComparison', direction: 'older' }],
  ['revision-button', { type: 'showRevision' }],
  ['working-button', { type: 'showWorkingTree' }],
  ['load-comments-button', { type: 'loadComments' }],
  ['authorize-read-button', { type: 'authorizeGitHub', purpose: 'read' }],
  ['authorize-write-button', { type: 'authorizeGitHub', purpose: 'write' }],
] as const) {
  controls.get(id)?.addEventListener('click', () => post(action));
}

comparisonSelect?.addEventListener('change', () => {
  if (comparisonSelect.value === '') return;
  const index = Number(comparisonSelect.value);
  if (Number.isSafeInteger(index) && index >= 0) post({ type: 'selectComparison', index });
});
controls.get('compare-button')?.addEventListener('click', () => {
  if (currentState?.comparisonIndex !== null && currentState?.comparisonIndex !== undefined) {
    post({ type: 'selectComparison', index: currentState.comparisonIndex });
  }
});

githubAccessSelect?.addEventListener('change', () => {
  const access = githubAccessSelect.value;
  if (access === 'public' || access === 'private') {
    post({ type: 'setGitHubAccess', access });
  }
});

controls.get('load-review-button')?.addEventListener('click', () => {
  const number = Number(pullRequestSelect?.value);
  if (Number.isSafeInteger(number) && number > 0) {
    post({ type: 'loadReviewComments', pullRequestNumber: number });
  }
});

controls.get('post-comment-button')?.addEventListener('click', () => {
  if (!currentState?.selectedRevision || !commentBody?.value.trim()) {
    setText(githubStatus, 'Select a committed revision and enter a comment body.');
    return;
  }
  post({
    type: 'postCommitComment',
    sha: currentState.selectedRevision,
    body: commentBody.value,
  });
});

controls.get('resolve-line-comment-button')?.addEventListener('click', () => {
  const sha = currentState?.selectedRevision;
  const line = lineCommentLine?.valueAsNumber;
  if (!sha || typeof line !== 'number' || !Number.isSafeInteger(line) || line < 1) {
    setText(lineCommentStatus, 'Enter a positive whole source line for the selected revision.');
    return;
  }
  post({ type: 'resolveCommitLine', sha, line });
});

controls.get('prepare-commit-button')?.addEventListener('click', () => {
  post({ type: 'prepareCommit', message: commitMessage?.value ?? '' });
});

sendReady();
