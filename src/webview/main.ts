import {
  hasMatchingPanel,
  isHostMessage,
  type PanelStateMessage,
  type RequestEnvelope,
  type WebviewMessage,
} from '../shared/protocol';
import type { HistoryItemView, PreviewSessionView } from '../preview/session';

type BrowserElement = InstanceType<typeof globalThis.Element>;
type BrowserSelect = InstanceType<typeof globalThis.HTMLSelectElement>;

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
const primarySelect = browserDocument.getElementById('primary-select') as BrowserSelect | null;
const secondarySelect = browserDocument.getElementById('secondary-select') as BrowserSelect | null;
const status = browserDocument.getElementById('preview-status');
const contentError = browserDocument.getElementById('content-error');
const contentPanes = browserDocument.getElementById('preview-panes');
const commitMessages = browserDocument.getElementById('commit-messages');
const commentsPanel = browserDocument.getElementById('comments-panel');
const commentsList = browserDocument.getElementById('comments-list');
const commentsStatus = browserDocument.getElementById('comments-status');
const commentsFilter = browserDocument.getElementById('comments-filter') as BrowserSelect | null;
const commentsMode = browserDocument.getElementById('comments-mode') as BrowserSelect | null;
const commitPrevious = browserDocument.getElementById('commit-previous');
const commitNext = browserDocument.getElementById('commit-next');
let currentSequence = 0;
type WebviewPayload = WebviewMessage extends infer Message
  ? Message extends RequestEnvelope
    ? Omit<Message, keyof RequestEnvelope>
    : never
  : never;

function setText(element: BrowserElement | null, text: string): void {
  if (element) element.textContent = text;
}

function post(message: WebviewPayload): void {
  void vscode.postMessage({ ...context, ...message } as WebviewMessage);
}

function optionLabel(entry: HistoryItemView, index: number): string {
  const current = index === 0 ? 'Current branch HEAD — ' : '';
  return `${current}${entry.revision.slice(0, 12)} — ${entry.subject || '(no subject)'} — ${entry.author || 'Unknown author'}`;
}

function populateSelect(
  select: BrowserSelect,
  state: PreviewSessionView,
  selected: number | null,
  excluded: number | null,
): void {
  select.replaceChildren();
  for (const [index, entry] of state.history.entries()) {
    const option = browserDocument.createElement('option');
    option.value = String(index);
    option.textContent = optionLabel(entry, index);
    option.selected = index === selected;
    option.disabled = index === excluded;
    select.append(option);
  }
  select.disabled = state.history.length === 0;
}

function renderSelections(state: PreviewSessionView): void {
  if (state.historyError) {
    if (primarySelect) {
      primarySelect.replaceChildren();
      primarySelect.disabled = true;
    }
    if (secondarySelect) {
      secondarySelect.replaceChildren();
      secondarySelect.disabled = true;
    }
    return;
  }
  if (primarySelect) {
    populateSelect(primarySelect, state, state.selectedIndex, state.comparisonIndex);
  }
  if (secondarySelect) {
    populateSelect(secondarySelect, state, state.comparisonIndex, state.selectedIndex);
  }
}

function renderMessages(state: PreviewSessionView): void {
  if (!commitMessages) return;
  commitMessages.replaceChildren();
  const selections = [
    ['Primary', state.selectedIndex],
    ['Secondary', state.comparisonIndex],
  ] as const;
  for (const [label, index] of selections) {
    const entry = index === null ? undefined : state.history[index];
    const article = browserDocument.createElement('article');
    article.className = `commit-message commit-message-${label.toLowerCase()}`;
    article.dataset.commitSide = label.toLowerCase();
    article.setAttribute('aria-label', entry
      ? `${entry.author || 'Unknown author'} commit message`
      : `${label} commit message unavailable`);
    const heading = browserDocument.createElement('h3');
    heading.textContent = entry?.author || 'Unknown author';
    const message = browserDocument.createElement('pre');
    message.className = 'commit-message-body';
    message.textContent = entry?.message || entry?.subject || 'No commit selected.';
    article.append(heading, message);
    commitMessages.append(article);
  }
}

function renderComments(state: PreviewSessionView): void {
  if (!commentsPanel || !commentsList) return;
  commentsPanel.hidden = false;
  if (commentsFilter) commentsFilter.value = state.localComments.filter;
  if (commentsMode) commentsMode.value = state.localComments.mode;
  commentsList.replaceChildren();
  setText(commentsStatus, state.localComments.notice ??
    (state.localComments.threads.length === 0
      ? 'No comments match this filter.'
      : `${state.localComments.threads.length} local comment thread(s).`));

  for (const entry of state.localComments.threads) {
    const article = browserDocument.createElement('article');
    article.className = 'local-comment-thread';
    article.tabIndex = 0;
    article.dataset.threadId = entry.threadId;
    if (entry.threadId === state.localComments.selectedThreadId) {
      article.classList.add('selected');
    }
    article.setAttribute('aria-label',
      `${entry.author}, ${entry.threadStatus}, ${entry.anchor.state} anchor`);
    const heading = browserDocument.createElement('h3');
    const sourceLabel = entry.sourceKind === 'local'
      ? 'Local'
      : entry.sourceKind === 'commit-comment' ? 'Commit comment' : 'Commit text';
    heading.textContent = `${sourceLabel}: ${entry.author} — ${entry.threadStatus}`;
    const excerpt = browserDocument.createElement('p');
    excerpt.className = 'local-comment-excerpt';
    excerpt.textContent = entry.excerpt;
    const anchor = browserDocument.createElement('p');
    anchor.className = 'local-comment-anchor';
    anchor.textContent = entry.anchor.state === 'anchored'
      ? `Source: line ${entry.anchor.startLine ?? 'unknown'}`
      : entry.anchor.state === 'approximate'
        ? 'Approximate source match'
        : 'Unanchored: source text not safely identified';
    const body = browserDocument.createElement('p');
    body.textContent = entry.body;
    const replies = browserDocument.createElement('p');
    replies.className = 'local-comment-replies';
    replies.textContent = `${entry.replyCount} reply/replies`;
    article.append(heading, excerpt, anchor, body, replies);
    const selectThread = () => post({ type: 'selectLocalThread', threadId: entry.threadId });
    article.addEventListener('click', selectThread);
    article.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        selectThread();
      }
    });

    if (entry.sourceKind === 'local' &&
        (entry.status === 'draft' || entry.threadId === state.localComments.draftThreadId)) {
      const form = browserDocument.createElement('form');
      const textarea = browserDocument.createElement('textarea');
      textarea.name = 'commentBody';
      textarea.maxLength = 65_536;
      textarea.placeholder = 'Comment draft';
      form.append(textarea);
      const postButton = browserDocument.createElement('button');
      postButton.type = 'submit';
      postButton.textContent = 'Post';
      const cancelButton = browserDocument.createElement('button');
      cancelButton.type = 'button';
      cancelButton.textContent = 'Cancel';
      form.append(postButton, cancelButton);
      form.addEventListener('submit', (event) => {
        event.preventDefault();
        post({ type: 'postLocalComment', threadId: entry.threadId, body: textarea.value });
      });
      cancelButton.addEventListener('click', () => {
        post({ type: 'cancelLocalDraft', threadId: entry.threadId });
      });
      article.append(form);
    } else if (entry.sourceKind !== 'local') {
      const providerNotice = browserDocument.createElement('p');
      providerNotice.className = 'local-comment-anchor';
      providerNotice.textContent = entry.provider === 'git'
        ? 'Read-only Git commit text.'
        : 'Read-only GitHub comment.';
      article.append(providerNotice);
    } else {
      const actions = browserDocument.createElement('div');
      actions.className = 'local-comment-actions';
      if (entry.threadStatus === 'active') {
        const resolveButton = browserDocument.createElement('button');
        resolveButton.type = 'button';
        resolveButton.textContent = 'Resolve';
        resolveButton.addEventListener('click', () =>
          post({ type: 'resolveLocalThread', threadId: entry.threadId }));
        actions.append(resolveButton);
      } else {
        const reopenButton = browserDocument.createElement('button');
        reopenButton.type = 'button';
        reopenButton.textContent = 'Reopen';
        reopenButton.addEventListener('click', () =>
          post({ type: 'reopenLocalThread', threadId: entry.threadId }));
        actions.append(reopenButton);
      }
      const deleteButton = browserDocument.createElement('button');
      deleteButton.type = 'button';
      deleteButton.textContent = 'Delete';
      deleteButton.addEventListener('click', () => {
        if (browserWindow.confirm('Delete this local comment?')) {
          post({ type: 'deleteLocalComment', threadId: entry.threadId, commentId: entry.id });
        }
      });
      actions.append(deleteButton);
      article.append(actions);
      const editForm = browserDocument.createElement('form');
      const editTextarea = browserDocument.createElement('textarea');
      editTextarea.value = entry.body;
      editTextarea.maxLength = 65_536;
      const editButton = browserDocument.createElement('button');
      editButton.type = 'submit';
      editButton.textContent = 'Save edit';
      editForm.append(editTextarea, editButton);
      editForm.addEventListener('submit', (event) => {
        event.preventDefault();
        post({
          type: 'editLocalComment',
          threadId: entry.threadId,
          commentId: entry.id,
          body: editTextarea.value,
        });
      });
      const replyForm = browserDocument.createElement('form');
      const replyTextarea = browserDocument.createElement('textarea');
      replyTextarea.maxLength = 65_536;
      replyTextarea.placeholder = 'Reply';
      const replyButton = browserDocument.createElement('button');
      replyButton.type = 'submit';
      replyButton.textContent = 'Reply';
      replyForm.append(replyTextarea, replyButton);
      replyForm.addEventListener('submit', (event) => {
        event.preventDefault();
        post({
          type: 'replyLocalComment',
          threadId: entry.threadId,
          inReplyToId: entry.id,
          body: replyTextarea.value,
        });
      });
      article.append(editForm, replyForm);
    }
    commentsList.append(article);
  }
}

function renderPanes(state: PreviewSessionView): void {
  if (!contentPanes) return;
  contentPanes.replaceChildren();
  for (const pane of state.panes) {
    const article = browserDocument.createElement('article');
    article.className = 'rendered-markdown preview-content';
    article.innerHTML = pane.html;
    contentPanes.append(article);
  }
}

function renderState(message: PanelStateMessage): void {
  const state = message.state;
  context.revision = message.revision;
  renderSelections(state);
  renderPanes(state);
  renderMessages(state);
  renderComments(state);
  if (contentError) {
    contentError.hidden = !state.contentError && !state.historyError;
    setText(contentError, state.contentError ?? state.historyError ?? '');
  }

  setText(
    status,
    state.contentError ?? state.historyError ??
      (state.history.length < 2
        ? `At least two commits from ${state.branch ? `branch "${state.branch}"` : 'the current branch'} are required for comparison.`
        : `Comparing two commits from ${state.branch ? `branch "${state.branch}"` : 'the current branch'}.`),
  );
  browserDocument.querySelector('main')?.setAttribute('aria-busy', 'false');
}

function selectionIndex(select: BrowserSelect): number | undefined {
  const value = Number(select.value);
  return Number.isSafeInteger(value) && value >= 0 ? value : undefined;
}

primarySelect?.addEventListener('change', () => {
  const index = primarySelect && selectionIndex(primarySelect);
  if (index !== undefined) post({ type: 'selectHistory', index });
});
secondarySelect?.addEventListener('change', () => {
  const index = secondarySelect && selectionIndex(secondarySelect);
  if (index !== undefined) post({ type: 'selectComparison', index });
});
commentsFilter?.addEventListener('change', () => {
  post({ type: 'setLocalCommentFilter', filter: commentsFilter.value as 'all' | 'active' | 'resolved' });
});
commentsMode?.addEventListener('change', () => {
  post({ type: 'setLocalCommentMode', mode: commentsMode.value as 'list' | 'contextual' });
});
commitPrevious?.addEventListener('click', () => {
  post({ type: 'navigate', direction: 'older' });
});
commitNext?.addEventListener('click', () => {
  post({ type: 'navigate', direction: 'newer' });
});

browserWindow.addEventListener('message', (event) => {
  const message = isHostMessage(event.data) ? event.data : undefined;
  if (!message || !hasMatchingPanel(message, context) || message.sequence <= currentSequence) {
    return;
  }
  currentSequence = message.sequence;
  renderState(message);
});

post({ type: 'ready' });
