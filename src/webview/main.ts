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
    const heading = browserDocument.createElement('h3');
    heading.textContent = entry
      ? `${label}: ${entry.revision.slice(0, 12)}${index === 0 ? ' (current branch HEAD)' : ''}`
      : `${label}: unavailable`;
    const metadata = browserDocument.createElement('p');
    metadata.className = 'pane-metadata';
    metadata.textContent = entry
      ? `${entry.author || 'Unknown author'} — ${entry.authoredAt}`
      : '';
    const message = browserDocument.createElement('pre');
    message.className = 'commit-message-body';
    message.textContent = entry?.message || entry?.subject || 'No commit selected.';
    article.append(heading, metadata, message);
    commitMessages.append(article);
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

browserWindow.addEventListener('message', (event) => {
  const message = isHostMessage(event.data) ? event.data : undefined;
  if (!message || !hasMatchingPanel(message, context) || message.sequence <= currentSequence) {
    return;
  }
  currentSequence = message.sequence;
  renderState(message);
});

post({ type: 'ready' });
