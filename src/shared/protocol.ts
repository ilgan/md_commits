import type { CommitPreview } from '../git/gitService';
import type { GitHubTarget, RepositoryAccess } from '../github/githubService';
import type { PreviewSessionView } from '../preview/session';

export interface RequestEnvelope {
  requestId: string;
  documentUri: string;
  revision: string;
}

export interface SourceBlock {
  blockId: string;
  path: string;
  revision: string;
  startLine: number;
  endLine: number;
  tokenType: string;
  approximate: boolean;
}

export interface PanelStateMessage extends RequestEnvelope {
  type: 'panelState';
  sequence: number;
  state: PreviewSessionView;
}

export interface ReadyMessage extends RequestEnvelope {
  type: 'ready';
}

export interface OpenExternalMessage extends RequestEnvelope {
  type: 'openExternal';
  url: string;
}

export interface NavigateMessage extends RequestEnvelope {
  type: 'navigate';
  direction: 'older' | 'newer';
}

export interface SelectHistoryMessage extends RequestEnvelope {
  type: 'selectHistory';
  index: number;
}

export interface SelectComparisonMessage extends RequestEnvelope {
  type: 'selectComparison';
  index: number;
}

export interface NavigateComparisonMessage extends RequestEnvelope {
  type: 'navigateComparison';
  direction: 'older' | 'newer';
}

export interface CompareHistoryMessage extends RequestEnvelope {
  type: 'compareHistory';
  direction: 'older' | 'newer';
}

export interface SetGitHubAccessMessage extends RequestEnvelope {
  type: 'setGitHubAccess';
  access: RepositoryAccess;
}

export interface PanelActionMessage extends RequestEnvelope {
  type:
    | 'showWorkingTree'
    | 'showRevision'
    | 'loadComments'
    | 'cancelCommit';
}

export interface LoadReviewCommentsMessage extends RequestEnvelope {
  type: 'loadReviewComments';
  pullRequestNumber: number;
}

export interface AuthorizeGitHubMessage extends RequestEnvelope {
  type: 'authorizeGitHub';
  purpose: 'read' | 'write';
}

export interface PrepareCommitMessage extends RequestEnvelope {
  type: 'prepareCommit';
  message: string;
}

export interface ConfirmCommitMessage extends RequestEnvelope {
  type: 'confirmCommit';
  token: string;
}

export interface PostCommitCommentMessage extends RequestEnvelope {
  type: 'postCommitComment';
  sha: string;
  body: string;
}

export interface ResolveCommitLineMessage extends RequestEnvelope {
  type: 'resolveCommitLine';
  sha: string;
  line: number;
}

export interface PostResolvedLineCommentMessage extends RequestEnvelope {
  type: 'postResolvedLineComment';
  token: string;
  sha: string;
  line: number;
  body: string;
}

export interface CancelResolvedLineCommentMessage extends RequestEnvelope {
  type: 'cancelResolvedLineComment';
  token: string;
}

export interface LocalCommentThreadMessage extends RequestEnvelope {
  type: 'selectLocalThread' | 'resolveLocalThread' | 'reopenLocalThread' | 'cancelLocalDraft';
  threadId: string;
}

export interface SetLocalCommentFilterMessage extends RequestEnvelope {
  type: 'setLocalCommentFilter';
  filter: 'all' | 'active' | 'resolved';
}

export interface SetLocalCommentModeMessage extends RequestEnvelope {
  type: 'setLocalCommentMode';
  mode: 'list' | 'contextual';
}

export interface NavigateLocalCommentMessage extends RequestEnvelope {
  type: 'navigateLocalComment';
  direction: 'next' | 'previous';
}

export interface PostLocalCommentMessage extends RequestEnvelope {
  type: 'postLocalComment';
  threadId: string;
  body: string;
}

export interface ReplyLocalCommentMessage extends RequestEnvelope {
  type: 'replyLocalComment';
  threadId: string;
  inReplyToId: string | null;
  body: string;
}

export interface EditLocalCommentMessage extends RequestEnvelope {
  type: 'editLocalComment';
  threadId: string;
  commentId: string;
  body: string;
}

export interface DeleteLocalCommentMessage extends RequestEnvelope {
  type: 'deleteLocalComment';
  threadId: string;
  commentId: string;
}

export type HostMessage = PanelStateMessage;
export type WebviewMessage =
  | ReadyMessage
  | OpenExternalMessage
  | NavigateMessage
  | SelectHistoryMessage
  | SelectComparisonMessage
  | NavigateComparisonMessage
  | CompareHistoryMessage
  | SetGitHubAccessMessage
  | PanelActionMessage
  | LoadReviewCommentsMessage
  | AuthorizeGitHubMessage
  | PrepareCommitMessage
  | ConfirmCommitMessage
  | PostCommitCommentMessage
  | ResolveCommitLineMessage
  | PostResolvedLineCommentMessage
  | CancelResolvedLineCommentMessage
  | LocalCommentThreadMessage
  | SetLocalCommentFilterMessage
  | SetLocalCommentModeMessage
  | NavigateLocalCommentMessage
  | PostLocalCommentMessage
  | ReplyLocalCommentMessage
  | EditLocalCommentMessage
  | DeleteLocalCommentMessage;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

function isString(value: unknown, maximumLength: number): value is string {
  return typeof value === 'string' && value.length <= maximumLength;
}

function isNonEmptyString(value: unknown, maximumLength: number): value is string {
  return isString(value, maximumLength) && value.trim().length > 0;
}

function isTarget(value: unknown): value is GitHubTarget {
  return (
    isRecord(value) &&
    value.host === 'github.com' &&
    isNonEmptyString(value.owner, 39) &&
    isNonEmptyString(value.repo, 100)
  );
}

function isSourceBlock(value: unknown): value is SourceBlock {
  return (
    isRecord(value) &&
    isNonEmptyString(value.blockId, 128) &&
    isNonEmptyString(value.path, 4096) &&
    isNonEmptyString(value.revision, 256) &&
    Number.isSafeInteger(value.startLine) &&
    Number.isSafeInteger(value.endLine) &&
    (value.startLine as number) > 0 &&
    (value.endLine as number) >= (value.startLine as number) &&
    isNonEmptyString(value.tokenType, 128) &&
    typeof value.approximate === 'boolean'
  );
}

export function isRequestEnvelope(value: unknown): value is RequestEnvelope {
  if (!isRecord(value)) {
    return false;
  }

  return (
    isNonEmptyString(value.requestId, 128) &&
    isNonEmptyString(value.documentUri, 4096) &&
    isNonEmptyString(value.revision, 256)
  );
}

export function isWebviewMessage(value: unknown): value is WebviewMessage {
  if (!isRequestEnvelope(value) || !isRecord(value)) {
    return false;
  }

  switch (value.type) {
    case 'ready':
    case 'showWorkingTree':
    case 'showRevision':
    case 'loadComments':
    case 'cancelCommit':
      return true;
    case 'openExternal':
      return isNonEmptyString(value.url, 2048) && isAllowedExternalUrl(value.url);
    case 'navigate':
    case 'navigateComparison':
      return value.direction === 'older' || value.direction === 'newer';
    case 'selectHistory':
    case 'selectComparison':
      return Number.isSafeInteger(value.index) &&
        (value.index as number) >= 0 &&
        (value.index as number) < 100;
    case 'compareHistory':
      return value.direction === 'older' || value.direction === 'newer';
    case 'setGitHubAccess':
      return value.access === 'public' || value.access === 'private';
    case 'loadReviewComments':
      return Number.isSafeInteger(value.pullRequestNumber) &&
        (value.pullRequestNumber as number) > 0;
    case 'authorizeGitHub':
      return value.purpose === 'read' || value.purpose === 'write';
    case 'prepareCommit':
      return isString(value.message, 65_536);
    case 'confirmCommit':
      return isNonEmptyString(value.token, 128);
    case 'postCommitComment':
      return (
        typeof value.sha === 'string' &&
        /^[a-f\d]{40}$/i.test(value.sha) &&
        isString(value.body, 10_000)
      );
    case 'resolveCommitLine':
      return (
        typeof value.sha === 'string' &&
        /^[a-f\d]{40}$/i.test(value.sha) &&
        Number.isSafeInteger(value.line) &&
        (value.line as number) > 0
      );
    case 'postResolvedLineComment':
      return (
        isNonEmptyString(value.token, 128) &&
        typeof value.sha === 'string' &&
        /^[a-f\d]{40}$/i.test(value.sha) &&
        Number.isSafeInteger(value.line) &&
        (value.line as number) > 0 &&
        isString(value.body, 10_000)
      );
    case 'cancelResolvedLineComment':
      return isNonEmptyString(value.token, 128);
    case 'selectLocalThread':
    case 'resolveLocalThread':
    case 'reopenLocalThread':
    case 'cancelLocalDraft':
      return isNonEmptyString(value.threadId, 128);
    case 'setLocalCommentFilter':
      return value.filter === 'all' || value.filter === 'active' || value.filter === 'resolved';
    case 'setLocalCommentMode':
      return value.mode === 'list' || value.mode === 'contextual';
    case 'navigateLocalComment':
      return value.direction === 'next' || value.direction === 'previous';
    case 'postLocalComment':
      return isNonEmptyString(value.threadId, 128) &&
        isString(value.body, 65_536) &&
        value.body.trim().length > 0;
    case 'replyLocalComment':
      return isNonEmptyString(value.threadId, 128) &&
        (value.inReplyToId === null || isString(value.inReplyToId, 128)) &&
        isString(value.body, 65_536) &&
        value.body.trim().length > 0;
    case 'editLocalComment':
      return isNonEmptyString(value.threadId, 128) &&
        isNonEmptyString(value.commentId, 128) &&
        isString(value.body, 65_536) &&
        value.body.trim().length > 0;
    case 'deleteLocalComment':
      return isNonEmptyString(value.threadId, 128) &&
        isNonEmptyString(value.commentId, 128);
    default:
      return false;
  }
}

function isHistoryItem(value: unknown): boolean {
  return (
    isRecord(value) &&
    /^[a-f\d]{40}(?:[a-f\d]{24})?$/i.test(String(value.revision ?? '')) &&
    isNonEmptyString(value.path, 4096) &&
    isString(value.author, 1024) &&
    isString(value.authoredAt, 128) &&
    isString(value.subject, 4096) &&
    isString(value.message, 65_536)
  );
}

function isPane(value: unknown): boolean {
  return (
    isRecord(value) &&
    ['working', 'revision', 'older', 'newer', 'selected'].includes(String(value.side)) &&
    isNonEmptyString(value.label, 4096) &&
    /^[a-f\d]{40}(?:[a-f\d]{24})?$|^working-tree$/i.test(
      String(value.revision ?? ''),
    ) &&
    isNonEmptyString(value.path, 4096) &&
    isString(value.html, 5_000_000) &&
    Array.isArray(value.blocks) &&
    value.blocks.length <= 10_000 &&
    value.blocks.every(isSourceBlock) &&
    (value.author === undefined || isString(value.author, 1024))
  );
}

function isChangedLine(value: unknown): boolean {
  return (
    isRecord(value) &&
    (value.kind === 'added' || value.kind === 'deleted') &&
    isString(value.text, 65_536) &&
    (value.line === null ||
      (Number.isSafeInteger(value.line) && (value.line as number) > 0)) &&
    (value.revision === null ||
      /^[a-f\d]{40}(?:[a-f\d]{24})?$/i.test(String(value.revision))) &&
    (value.path === null || isNonEmptyString(value.path, 4096))
  );
}

function isCommentView(value: unknown): boolean {
  return (
    isRecord(value) &&
    (value.kind === 'commit' || value.kind === 'pull-request-review') &&
    Number.isSafeInteger(value.id) &&
    (value.id as number) > 0 &&
    isString(value.body, 65_536) &&
    (value.author === null || isString(value.author, 1024)) &&
    isString(value.createdAt, 128) &&
    isString(value.url, 2048) &&
    (value.inReplyToId === null ||
      (Number.isSafeInteger(value.inReplyToId) && (value.inReplyToId as number) > 0)) &&
    ['anchored', 'approximate', 'unanchored'].includes(String(value.anchorState)) &&
    (value.path === null || isString(value.path, 4096)) &&
    (value.line === null || (Number.isSafeInteger(value.line) && (value.line as number) > 0)) &&
    (value.startLine === null ||
      (Number.isSafeInteger(value.startLine) && (value.startLine as number) > 0)) &&
    (value.side === null || value.side === 'LEFT' || value.side === 'RIGHT') &&
    (value.startSide === null ||
      value.startSide === 'LEFT' ||
      value.startSide === 'RIGHT') &&
    (value.position === null ||
      (Number.isSafeInteger(value.position) && (value.position as number) > 0)) &&
    (value.commitId === null || isString(value.commitId, 64)) &&
    (value.originalLine === null ||
      (Number.isSafeInteger(value.originalLine) && (value.originalLine as number) > 0)) &&
    (value.originalStartLine === null ||
      (Number.isSafeInteger(value.originalStartLine) &&
        (value.originalStartLine as number) > 0)) &&
    (value.originalPosition === null ||
      (Number.isSafeInteger(value.originalPosition) &&
        (value.originalPosition as number) > 0)) &&
    (value.originalCommitId === null || isString(value.originalCommitId, 64))
  );
}

function isPullRequest(value: unknown): boolean {
  return (
    isRecord(value) &&
    Number.isSafeInteger(value.number) &&
    (value.number as number) > 0 &&
    isString(value.title, 4096) &&
    isString(value.url, 2048) &&
    (value.state === 'open' || value.state === 'closed')
  );
}

function isGitHubView(value: unknown): boolean {
  if (
    !isRecord(value) ||
    !['idle', 'complete', 'partial', 'error'].includes(String(value.commitState)) ||
    !Array.isArray(value.commitComments) ||
    value.commitComments.length > 10_000 ||
    !value.commitComments.every(isCommentView) ||
    !['idle', 'complete', 'partial', 'error'].includes(String(value.pullRequestState)) ||
    !Array.isArray(value.pullRequests) ||
    value.pullRequests.length > 100 ||
    !value.pullRequests.every(isPullRequest) ||
    !['idle', 'complete', 'partial', 'error'].includes(String(value.reviewState)) ||
    !Array.isArray(value.reviewComments) ||
    value.reviewComments.length > 10_000 ||
    !value.reviewComments.every(isCommentView) ||
    (value.access !== 'public' && value.access !== 'private')
  ) {
    return false;
  }
  return (
    (value.target === undefined || isTarget(value.target)) &&
    (value.selectedPullRequest === undefined ||
      (Number.isSafeInteger(value.selectedPullRequest) &&
        (value.selectedPullRequest as number) > 0)) &&
    (value.authorization === undefined ||
      value.authorization === 'read' ||
      value.authorization === 'write')
  );
}

function isCommitPreview(value: unknown): value is CommitPreview {
  return (
    isRecord(value) &&
    isNonEmptyString(value.token, 128) &&
    isNonEmptyString(value.repository, 4096) &&
    (value.branch === null || isString(value.branch, 1024)) &&
    (value.head === null ||
      /^[a-f\d]{40}(?:[a-f\d]{24})?$/i.test(String(value.head))) &&
    Array.isArray(value.changes) &&
    value.changes.length > 0 &&
    value.changes.length <= 1000 &&
    value.changes.every(
      (change: unknown) =>
        isRecord(change) &&
        isNonEmptyString(change.status, 32) &&
        isNonEmptyString(change.path, 4096) &&
        (change.previousPath === undefined ||
          isNonEmptyString(change.previousPath, 4096)),
    ) &&
    isNonEmptyString(value.message, 65_536)
  );
}

function isLineCommentPreview(value: unknown): boolean {
  return (
    isRecord(value) &&
    isNonEmptyString(value.token, 128) &&
    isTarget(value.target) &&
    /^[a-f\d]{40}$/i.test(String(value.sha ?? '')) &&
    isNonEmptyString(value.path, 1024) &&
    Number.isSafeInteger(value.line) &&
    (value.line as number) > 0 &&
    Number.isSafeInteger(value.position) &&
    (value.position as number) > 0
  );
}

function isLocalAnchor(value: unknown): boolean {
  return (
    isRecord(value) &&
    (value.kind === 'range' || value.kind === 'insertion') &&
    Number.isSafeInteger(value.startOffset) &&
    (value.startOffset as number) >= 0 &&
    Number.isSafeInteger(value.endOffset) &&
    (value.endOffset as number) >= (value.startOffset as number) &&
    isString(value.quotedText, 65_536) &&
    isString(value.contextBefore, 4096) &&
    isString(value.contextAfter, 4096) &&
    ['anchored', 'approximate', 'unanchored'].includes(String(value.state))
  );
}

function isLocalCommentsView(value: unknown): boolean {
  if (!isRecord(value) || !isString(value.author, 1024)) return false;
  if (!['all', 'active', 'resolved'].includes(String(value.filter))) return false;
  if (!['list', 'contextual'].includes(String(value.mode))) return false;
  if (!Array.isArray(value.threads) || value.threads.length > 10_000) return false;
  return value.threads.every((thread) =>
    isRecord(thread) &&
    isNonEmptyString(thread.id, 128) &&
    isNonEmptyString(thread.threadId, 128) &&
    ['local', 'commit-comment', 'commit-text'].includes(String(thread.sourceKind)) &&
    ['local', 'github', 'git'].includes(String(thread.provider)) &&
    (thread.providerId === null || isString(thread.providerId, 256)) &&
    isString(thread.author, 1024) &&
    isString(thread.body, 65_536) &&
    (thread.status === 'draft' || thread.status === 'active' || thread.status === 'deleted') &&
    isLocalAnchor(thread.anchor) &&
    (thread.threadStatus === 'active' || thread.threadStatus === 'resolved') &&
    Number.isSafeInteger(thread.replyCount) &&
    (thread.replyCount as number) >= 0 &&
    isString(thread.excerpt, 4096));
}

function isSessionView(value: unknown): value is PreviewSessionView {
  if (
    !isRecord(value) ||
    !['working', 'revision', 'comparison'].includes(String(value.mode)) ||
    (value.branch !== null && !isNonEmptyString(value.branch, 1024)) ||
    typeof value.canCommit !== 'boolean' ||
    typeof value.canUseGitHub !== 'boolean' ||
    !Array.isArray(value.history) ||
    value.history.length > 100 ||
    !value.history.every(isHistoryItem) ||
    (value.selectedIndex !== null &&
      (!Number.isSafeInteger(value.selectedIndex) ||
        (value.selectedIndex as number) < 0 ||
        (value.selectedIndex as number) >= value.history.length)) ||
    (value.comparisonIndex !== null &&
      (!Number.isSafeInteger(value.comparisonIndex) ||
        (value.comparisonIndex as number) < 0 ||
        (value.comparisonIndex as number) >= value.history.length ||
        value.comparisonIndex === value.selectedIndex)) ||
    (value.selectedRevision !== null &&
      !/^[a-f\d]{40}(?:[a-f\d]{24})?$/i.test(String(value.selectedRevision))) ||
    typeof value.historyHasMore !== 'boolean' ||
    !Array.isArray(value.panes) ||
    value.panes.length > 2 ||
    !value.panes.every(isPane) ||
    !Array.isArray(value.changes) ||
    value.changes.length > 1000 ||
    !value.changes.every(isChangedLine) ||
    typeof value.changesTruncated !== 'boolean' ||
    !isGitHubView(value.github) ||
    !isLocalCommentsView(value.localComments)
  ) {
    return false;
  }
  return (
    (value.historyError === undefined || isString(value.historyError, 2048)) &&
    (value.contentError === undefined || isString(value.contentError, 2048)) &&
    (value.lineCommentStatus === undefined ||
      isString(value.lineCommentStatus, 2048)) &&
    (value.lineCommentPreview === undefined ||
      isLineCommentPreview(value.lineCommentPreview)) &&
    (value.notice === undefined || isString(value.notice, 2048)) &&
    (value.commitPreview === undefined || isCommitPreview(value.commitPreview))
  );
}

export function isHostMessage(value: unknown): value is HostMessage {
  return (
    isRequestEnvelope(value) &&
    isRecord(value) &&
    value.type === 'panelState' &&
    Number.isSafeInteger(value.sequence) &&
    (value.sequence as number) > 0 &&
    isSessionView(value.state)
  );
}

export function isAllowedExternalUrl(value: string): boolean {
  if (value.length > 2048) {
    return false;
  }
  try {
    const url = new URL(value);
    if (url.protocol === 'http:' || url.protocol === 'https:') {
      return url.username.length === 0 && url.password.length === 0;
    }
    return url.protocol === 'mailto:' && url.pathname.length > 0;
  } catch {
    return false;
  }
}

export function hasMatchingContext(
  message: RequestEnvelope,
  current: RequestEnvelope,
): boolean {
  return (
    message.requestId === current.requestId &&
    message.documentUri === current.documentUri &&
    message.revision === current.revision
  );
}

export function hasMatchingPanel(
  message: RequestEnvelope,
  current: RequestEnvelope,
): boolean {
  return (
    message.requestId === current.requestId &&
    message.documentUri === current.documentUri
  );
}
