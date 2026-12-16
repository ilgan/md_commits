import { createHash, randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import {
  adjacentHistory,
  compareRevisions,
  type ComparedLine,
} from '../git/comparison';
import {
  GitServiceError,
  type CommitPreview,
  type FileRevision,
  type GitService,
} from '../git/gitService';
import type {
  Comment,
  FailureCode,
  GitHubTarget,
  LineCommentResolution,
  LineFailureCode,
  LinePostResult,
  PostResult,
  PullRequest,
  PullRequestDiscoveryResult,
  RepositoryAccess,
  ReadResult,
  ResolveLineResult,
} from '../github/githubService';
import { renderMarkdown, type RenderedMarkdown } from './render';
import { ComparisonRenderError, renderComparison } from './comparisonRender';

export interface PreviewGitHubService {
  discoverTarget(): Promise<{ target: GitHubTarget } | { error: FailureCode }>;
  readCommitComments(sha: string): Promise<ReadResult>;
  discoverPullRequestsForCommit(sha: string): Promise<PullRequestDiscoveryResult>;
  readPullRequestReviewComments(number: number): Promise<ReadResult>;
  resolveCommitLine(request: {
    target: GitHubTarget;
    sha: string;
    path: string;
    line: number;
  }): Promise<ResolveLineResult>;
  postCommitLineComment(request: {
    confirmed: boolean;
    resolution: LineCommentResolution;
    body: string;
  }): Promise<LinePostResult>;
  postCommitComment(request: {
    confirmed: boolean;
    target: GitHubTarget;
    sha: string;
    body: string;
  }): Promise<PostResult>;
}

export interface PreviewGitHubAuthentication {
  authorize(purpose: 'read' | 'write'): Promise<{
    status: 'ok' | 'canceled' | 'denied';
  }>;
}

export interface PreviewGitHubFactory {
  (access: RepositoryAccess): Promise<{
    service: PreviewGitHubService;
    authentication: PreviewGitHubAuthentication;
  }>;
}

export interface PreviewSessionOptions {
  documentUri: string;
  workingPath: string;
  workingText: string;
  sidecarDirectory?: string;
  git?: GitService;
  filePath?: string;
  gitUnavailableMessage?: string;
  isWorkspaceTrusted?: () => boolean;
  githubFactory?: PreviewGitHubFactory;
}

export interface HistoryItemView {
  revision: string;
  path: string;
  author: string;
  authoredAt: string;
  subject: string;
  message: string;
}

export interface ContentPaneView extends RenderedMarkdown {
  side: 'working' | 'revision' | 'older' | 'newer' | 'selected';
  label: string;
  revision: string;
  path: string;
  author?: string;
}

export interface ChangedLineView {
  kind: 'added' | 'deleted';
  text: string;
  line: number | null;
  revision: string | null;
  path: string | null;
}

export interface CommentView {
  kind: Comment['kind'];
  id: number;
  body: string;
  author: string | null;
  createdAt: string;
  url: string;
  inReplyToId: number | null;
  anchorState: 'anchored' | 'approximate' | 'unanchored';
  path: string | null;
  line: number | null;
  startLine: number | null;
  side: 'LEFT' | 'RIGHT' | null;
  startSide: 'LEFT' | 'RIGHT' | null;
  position: number | null;
  commitId: string | null;
  originalLine: number | null;
  originalStartLine: number | null;
  originalPosition: number | null;
  originalCommitId: string | null;
}

export interface GitHubPanelView {
  access: RepositoryAccess;
  commitState: 'idle' | 'complete' | 'partial' | 'error';
  commitError?: string;
  commitComments: CommentView[];
  pullRequestState: 'idle' | 'complete' | 'partial' | 'error';
  pullRequestError?: string;
  pullRequests: PullRequest[];
  selectedPullRequest?: number;
  reviewState: 'idle' | 'complete' | 'partial' | 'error';
  reviewError?: string;
  reviewComments: CommentView[];
  target?: GitHubTarget;
  targetError?: string;
  authorization?: 'read' | 'write';
  notice?: string;
}

export type LocalAnchorState = 'anchored' | 'approximate' | 'unanchored';
export type LocalThreadStatus = 'active' | 'resolved';
export type LocalCommentStatus = 'draft' | 'active' | 'deleted';
export type LocalCommentFilter = 'all' | 'active' | 'resolved';
export type LocalCommentMode = 'list' | 'contextual';

export interface LocalSourceAnchor {
  kind: 'range' | 'insertion';
  startOffset: number;
  endOffset: number;
  quotedText: string;
  contextBefore: string;
  contextAfter: string;
  state: LocalAnchorState;
  startLine: number | null;
  endLine: number | null;
  startCharacter: number | null;
  endCharacter: number | null;
  updatedAt: string;
}

export interface LocalCommentRecord {
  id: string;
  threadId: string;
  inReplyToId: string | null;
  author: string;
  body: string;
  status: LocalCommentStatus;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface LocalThreadRecord {
  id: string;
  documentUri: string;
  status: LocalThreadStatus;
  anchor: LocalSourceAnchor;
  comments: LocalCommentRecord[];
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  reopenedAt: string | null;
  deletedAt: string | null;
}

export interface LocalCommentView {
  id: string;
  threadId: string;
  sourceKind: 'local' | 'commit-comment' | 'commit-text';
  provider: 'local' | 'github' | 'git';
  providerId: string | null;
  inReplyToId: string | null;
  author: string;
  body: string;
  status: LocalCommentStatus;
  createdAt: string;
  updatedAt: string;
  anchor: LocalSourceAnchor;
  threadStatus: LocalThreadStatus;
  replyCount: number;
  excerpt: string;
  deletedAt: string | null;
}

export interface LocalCommentsPanelView {
  author: string;
  threads: LocalCommentView[];
  filter: LocalCommentFilter;
  mode: LocalCommentMode;
  selectedThreadId: string | null;
  draftThreadId: string | null;
  notice?: string;
}

export interface PreviewSessionView {
  mode: 'working' | 'revision' | 'comparison';
  branch: string | null;
  canCommit: boolean;
  canUseGitHub: boolean;
  history: HistoryItemView[];
  selectedIndex: number | null;
  comparisonIndex: number | null;
  selectedRevision: string | null;
  historyHasMore: boolean;
  historyError?: string;
  panes: ContentPaneView[];
  changes: ChangedLineView[];
  changesTruncated: boolean;
  contentError?: string;
  github: GitHubPanelView;
  lineCommentPreview?: {
    token: string;
    target: GitHubTarget;
    sha: string;
    path: string;
    line: number;
    position: number;
  };
  lineCommentStatus?: string;
  commitPreview?: CommitPreview;
  localComments: LocalCommentsPanelView;
  notice?: string;
}

const pageChangeLimit = 1000;
const workspaceTrustMessage =
  'Trust this workspace, then reopen the preview to use Git history, GitHub access, or local commits.';

interface PendingLineComment {
  token: string;
  access: RepositoryAccess;
  resolution: LineCommentResolution;
}

function lineFailureMessage(error: LineFailureCode): string {
  const messages: Record<LineFailureCode, string> = {
    'missing-remote': 'This repository has no configured GitHub remote.',
    'ambiguous-remote': 'The configured remotes do not identify one GitHub repository.',
    'unsupported-remote': 'Only github.com repositories are supported.',
    'discovery-failed': 'GitHub repository discovery failed.',
    'invalid-request': 'The selected commit, file, or line changed; resolve it again.',
    'authentication-canceled': 'GitHub sign-in was canceled.',
    'authentication-denied': 'GitHub authorization is unavailable. Use the explicit sign-in action.',
    'permission-denied': 'GitHub denied access to this repository or operation.',
    'not-found': 'The GitHub repository or selected commit was not found.',
    'rate-limited': 'GitHub rate-limited the request. Try again later.',
    offline: 'GitHub could not be reached. Check the network and try again.',
    'stale-anchor-or-invalid-comment': 'GitHub rejected the comment body or its anchor.',
    unavailable: 'The GitHub operation is unavailable.',
    'invalid-response': 'GitHub returned an invalid response.',
    'pagination-limit': 'GitHub returned more pages than the supported limit.',
    'uncertain-write': 'The comment outcome is uncertain. Check GitHub before retrying.',
    'workspace-untrusted': workspaceTrustMessage,
    'diff-changed': 'The provider diff changed after resolution. Resolve the line again.',
    'resolution-used': 'This resolved line has already been used. Resolve it again.',
    'diff-missing': 'The selected file is not present on the commit’s new side.',
    'diff-truncated': 'The provider diff is incomplete or truncated; line placement is unsafe.',
    'diff-ambiguous': 'The provider diff is ambiguous; line placement is unsafe.',
    'diff-binary': 'Binary files cannot receive a source-line comment.',
    'diff-merge-unsupported': 'Line comments on merge commits are unsupported.',
    'diff-unsupported': 'This provider diff format cannot be mapped safely.',
    'line-not-in-diff': 'This line is unchanged or absent from the selected commit’s diff.',
  };
  return messages[error];
}

function noGitHubData(access: RepositoryAccess): GitHubPanelView {
  return {
    access,
    commitState: 'idle',
    commitComments: [],
    pullRequestState: 'idle',
    pullRequests: [],
    reviewState: 'idle',
    reviewComments: [],
  };
}

function userFacingGitHubError(code: FailureCode): string {
  const messages: Record<FailureCode, string> = {
    'missing-remote': 'This repository has no configured GitHub remote.',
    'ambiguous-remote': 'The configured remotes do not identify one GitHub repository.',
    'unsupported-remote': 'Only github.com repositories are supported.',
    'discovery-failed': 'GitHub repository discovery failed.',
    'invalid-request': 'The requested GitHub context is no longer valid.',
    'authentication-canceled': 'GitHub sign-in was canceled.',
    'authentication-denied': 'GitHub authorization is unavailable. Use the explicit sign-in action.',
    'permission-denied': 'GitHub denied access to this repository or operation.',
    'not-found': 'The GitHub repository or comment context was not found.',
    'rate-limited': 'GitHub rate-limited the request. Try again later.',
    offline: 'GitHub could not be reached. Check the network and try again.',
    'stale-anchor-or-invalid-comment': 'GitHub rejected the comment body or its anchor.',
    unavailable: 'The GitHub operation is unavailable.',
    'invalid-response': 'GitHub returned an invalid response.',
    'pagination-limit': 'GitHub returned more pages than the supported limit.',
    'uncertain-write': 'The comment outcome is uncertain. Check GitHub before retrying.',
    'workspace-untrusted': 'Workspace trust is required before GitHub access is allowed.',
  };
  return messages[code];
}

function gitErrorMessage(error: unknown): string {
  if (!(error instanceof GitServiceError)) {
    return 'Git history is unavailable for this document.';
  }
  switch (error.code) {
    case 'missing-git':
      return 'Git is not installed or could not be started.';
    case 'not-repository':
      return 'This Markdown file is not inside a Git working tree.';
    case 'missing-blob':
      return 'The selected revision does not contain this file.';
    case 'output-limit':
      return 'The selected Git object exceeds the supported size.';
    case 'stale':
      return 'The Git repository changed; review its current state and try again.';
    case 'unsafe-state':
      return error.message;
    case 'invalid-argument':
      return error.message;
    case 'cancelled':
      return 'The Git operation was canceled.';
    default:
      return 'Git history or the requested Git operation is unavailable.';
  }
}

function itemView(entry: FileRevision): HistoryItemView {
  return {
    revision: entry.revision,
    path: entry.path,
    author: entry.author,
    authoredAt: entry.authoredAt,
    subject: entry.subject,
    message: entry.message ?? entry.subject,
  };
}

function decodeBlob(buffer: Buffer): string {
  return new TextDecoder('utf-8', { fatal: true }).decode(buffer);
}

export function changedLineView(line: ComparedLine): ChangedLineView | undefined {
  if (line.kind === 'unchanged') {
    return undefined;
  }
  if (line.kind === 'deleted') {
    return {
      kind: 'deleted',
      text: line.text.replace(/(?:\r\n|\r|\n)$/, ''),
      line: Number.isSafeInteger(line.oldLine) && (line.oldLine ?? 0) > 0
        ? line.oldLine ?? null
        : null,
      revision: line.oldRevision ?? null,
      path: line.oldPath ?? null,
    };
  }
  return {
    kind: 'added',
    text: line.text.replace(/(?:\r\n|\r|\n)$/, ''),
    line: Number.isSafeInteger(line.newLine) && (line.newLine ?? 0) > 0
      ? line.newLine ?? null
      : null,
    revision: line.newRevision ?? null,
    path: line.newPath ?? null,
  };
}

function commentView(comment: Comment, revision: string, path: string): CommentView {
  const anchor = comment.anchor;
  const exact =
    anchor.state === 'anchored' &&
    anchor.commitId?.toLowerCase() === revision.toLowerCase() &&
    anchor.path === path &&
    anchor.side === 'RIGHT' &&
    anchor.line !== null;
  const hasContext =
    anchor.path !== null &&
    (anchor.line !== null ||
      anchor.startLine !== null ||
      anchor.originalLine !== null ||
      anchor.originalStartLine !== null ||
      anchor.position !== null ||
      anchor.originalPosition !== null);
  return {
    kind: comment.kind,
    id: comment.id,
    body: comment.body,
    author: comment.author,
    createdAt: comment.createdAt,
    url: comment.url,
    inReplyToId: comment.inReplyToId,
    anchorState: exact ? 'anchored' : hasContext ? 'approximate' : 'unanchored',
    path: anchor.path,
    line: anchor.line,
    startLine: anchor.startLine,
    side: anchor.side,
    startSide: anchor.startSide,
    position: anchor.position,
    commitId: anchor.commitId,
    originalLine: anchor.originalLine,
    originalStartLine: anchor.originalStartLine,
    originalPosition: anchor.originalPosition,
    originalCommitId: anchor.originalCommitId,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isString(value: unknown, maximumLength: number): value is string {
  return typeof value === 'string' && value.length <= maximumLength;
}

interface LocalSidecar {
  version: 1;
  author: string;
  threads: LocalThreadRecord[];
}

function localAnchorPosition(text: string, offset: number): { line: number; character: number } {
  const bounded = Math.max(0, Math.min(text.length, offset));
  const before = text.slice(0, bounded);
  const lines = before.split(/\r\n|\r|\n/);
  return { line: lines.length, character: lines[lines.length - 1].length };
}

function countOccurrences(text: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let offset = 0;
  while ((offset = text.indexOf(needle, offset)) >= 0) {
    count++;
    offset += Math.max(1, needle.length);
  }
  return count;
}

function findUniqueSubstring(text: string, needle: string): number | null {
  if (!needle) return null;
  const first = text.indexOf(needle);
  return first >= 0 && text.indexOf(needle, first + 1) < 0 ? first : null;
}

function normalizedTokens(value: string): string[] {
  return value.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

function plausibleApproximateMatch(text: string, anchor: LocalSourceAnchor): number | null {
  const candidates = [
    anchor.quotedText,
    anchor.contextBefore.slice(-80),
    anchor.contextAfter.slice(0, 80),
  ].filter((value) => value.trim().length >= 8);
  for (const candidate of candidates) {
    const words = normalizedTokens(candidate).slice(0, 8);
    if (words.length < 2) continue;
    const positions: number[] = [];
    const sourceWords = text.toLowerCase();
    let search = sourceWords.indexOf(words[0]);
    while (search >= 0) {
      positions.push(search);
      search = sourceWords.indexOf(words[0], search + 1);
    }
    if (positions.length === 1) {
      return positions[0];
    }
  }
  return null;
}

function recalculateAnchor(text: string, anchor: LocalSourceAnchor): LocalSourceAnchor {
  const now = new Date().toISOString();
  const updatePosition = (startOffset: number, endOffset: number, state: LocalAnchorState): LocalSourceAnchor => {
    const start = localAnchorPosition(text, startOffset);
    const end = localAnchorPosition(text, endOffset);
    return {
      ...anchor,
      state,
      startOffset,
      endOffset,
      startLine: start.line,
      endLine: end.line,
      startCharacter: start.character,
      endCharacter: end.character,
      updatedAt: now,
    };
  };

  if (anchor.kind === 'range') {
    if (anchor.quotedText) {
      const count = countOccurrences(text, anchor.quotedText);
      if (count === 1) {
        const start = text.indexOf(anchor.quotedText);
        return updatePosition(start, start + anchor.quotedText.length, 'anchored');
      }
    }
    const approximate = plausibleApproximateMatch(text, anchor);
    if (approximate !== null) {
      return updatePosition(approximate, approximate + anchor.quotedText.length, 'approximate');
    }
    return updatePosition(anchor.startOffset, anchor.endOffset, 'unanchored');
  }

  const before = anchor.contextBefore;
  const after = anchor.contextAfter;
  if (before && after) {
    const first = text.indexOf(before);
    const afterIndex = text.indexOf(after, first + before.length);
    if (first >= 0 && afterIndex >= 0 &&
        text.indexOf(before, first + 1) < 0 &&
        text.indexOf(after, afterIndex + 1) < 0) {
      const offset = first + before.length;
      return updatePosition(offset, offset, 'anchored');
    }
  }
  if (!before && after) {
    const exact = findUniqueSubstring(text, after);
    if (exact !== null) return updatePosition(exact, exact, 'anchored');
  }
  if (before && !after) {
    const exact = findUniqueSubstring(text, before);
    if (exact !== null) {
      const offset = exact + before.length;
      return updatePosition(offset, offset, 'anchored');
    }
  }
  const approximate = plausibleApproximateMatch(text, anchor);
  if (approximate !== null) return updatePosition(approximate, approximate, 'approximate');
  return updatePosition(anchor.startOffset, anchor.endOffset, 'unanchored');
}

function isLocalThreadRecord(value: unknown): value is LocalThreadRecord {
  if (!isRecord(value)) return false;
  const anchor = value.anchor;
  return (
    isString(value.id, 128) &&
    isString(value.documentUri, 4096) &&
    (value.status === 'active' || value.status === 'resolved') &&
    isString(value.createdAt, 128) &&
    isString(value.updatedAt, 128) &&
    (value.resolvedAt === null || isString(value.resolvedAt, 128)) &&
    (value.reopenedAt === null || isString(value.reopenedAt, 128)) &&
    (value.deletedAt === null || isString(value.deletedAt, 128)) &&
    isRecord(anchor) &&
    (anchor.kind === 'range' || anchor.kind === 'insertion') &&
    Number.isSafeInteger(anchor.startOffset) &&
    Number.isSafeInteger(anchor.endOffset) &&
    typeof anchor.quotedText === 'string' &&
    typeof anchor.contextBefore === 'string' &&
    typeof anchor.contextAfter === 'string' &&
    ['anchored', 'approximate', 'unanchored'].includes(String(anchor.state)) &&
    isString(anchor.updatedAt, 128) &&
    Array.isArray(value.comments) &&
    value.comments.length <= 10_000 &&
    value.comments.every(isLocalCommentRecord)
  );
}

function isLocalCommentRecord(value: unknown): value is LocalCommentRecord {
  return (
    isRecord(value) &&
    isString(value.id, 128) &&
    isString(value.threadId, 128) &&
    (value.inReplyToId === null || isString(value.inReplyToId, 128)) &&
    isString(value.author, 1024) &&
    isString(value.body, 65_536) &&
    (value.status === 'draft' || value.status === 'active' || value.status === 'deleted') &&
    isString(value.createdAt, 128) &&
    isString(value.updatedAt, 128) &&
    (value.deletedAt === null || isString(value.deletedAt, 128))
  );
}

export class PreviewSessionController {
  private readonly history: FileRevision[] = [];
  private selectedIndex: number | null = null;
  private comparisonIndex: number | null = null;
  private historyHasMore = false;
  private historyError: string | undefined;
  private branchState: { branch: string; head: string } | undefined;
  private mode: PreviewSessionView['mode'] = 'working';
  private initialized?: Promise<void>;
  private readonly githubPromises = new Map<RepositoryAccess, Promise<{
    service: PreviewGitHubService;
    authentication: PreviewGitHubAuthentication;
  }>>();
  private githubAccess: RepositoryAccess = 'public';
  private privateAccessConfirmed = false;
  private github = noGitHubData(this.githubAccess);
  private pendingLineComment: PendingLineComment | undefined;
  private lineCommentStatus: string | undefined;
  private workingText: string;
  private commitPreview: CommitPreview | undefined;
  private notice: string | undefined;
  private generation = 0;
  private localAuthor = 'Local Author';
  private localThreads: LocalThreadRecord[] = [];
  private localFilter: LocalCommentFilter = 'all';
  private localMode: LocalCommentMode = 'list';
  private selectedLocalThreadId: string | null = null;

  constructor(private readonly options: PreviewSessionOptions) {
    this.historyError = options.gitUnavailableMessage;
    this.workingText = options.workingText;
  }

  get documentUri(): string {
    return this.options.documentUri;
  }

  get isShowingWorkingTree(): boolean {
    return this.mode === 'working';
  }

  get currentGitHubAccess(): RepositoryAccess {
    return this.githubAccess;
  }

  get isWorkspaceTrusted(): boolean {
    return this.workspaceTrusted();
  }

  updateWorkingText(text: string): void {
    this.workingText = text;
    this.recalculateLocalAnchors();
    void this.saveLocalSidecar();
  }

  get activeRevision(): string {
    if (this.mode === 'working') {
      return 'working-tree';
    }
    return this.selectedEntry()?.revision ?? 'working-tree';
  }

  get currentSelectedRevision(): string | undefined {
    return this.selectedEntry()?.revision;
  }

  get currentSelectedPath(): string | undefined {
    return this.selectedEntry()?.path;
  }

  get repositoryRoot(): string | undefined {
    return this.options.git?.root;
  }

  get preparedCommit(): CommitPreview | undefined {
    return this.commitPreview
      ? structuredClone(this.commitPreview)
      : undefined;
  }

  get pendingLineCommentPreview(): PreviewSessionView['lineCommentPreview'] {
    if (!this.pendingLineComment) {
      return undefined;
    }
    const { resolution, token } = this.pendingLineComment;
    return {
      token,
      target: { ...resolution.target },
      sha: resolution.sha,
      path: resolution.path,
      line: resolution.line,
      position: resolution.position,
    };
  }

  async initialize(): Promise<void> {
    if (!this.initialized) {
      this.initialized = Promise.all([
        this.loadHistory(),
        this.loadLocalSidecar(),
      ]).then(() => undefined);
    }
    await this.initialized;
  }

  async view(): Promise<PreviewSessionView> {
    await this.initialize();
    try {
      if (this.branchState && this.options.git) {
        const current = await this.options.git.getCurrentBranchState();
        if (current.branch !== this.branchState.branch || current.head !== this.branchState.head) {
          this.historyError = 'The current branch changed after this preview loaded. Reopen the preview to compare its current branch.';
          return this.emptyStaleView();
        }
      }
    } catch (error) {
      this.historyError = gitErrorMessage(error);
      return this.emptyStaleView();
    }
    const generation = this.generation;
    const selectedIndex = this.selectedIndex;
    const selected = this.selectedEntry();
    const compared = this.comparisonIndex === null
      ? undefined
      : this.history[this.comparisonIndex];
    const history = this.history.map(itemView);
    const view: PreviewSessionView = {
      mode: this.mode,
      branch: this.branchState?.branch ?? null,
      canCommit: Boolean(this.options.git && this.workspaceTrusted()),
      canUseGitHub: Boolean(
        this.options.git &&
        this.options.githubFactory &&
        this.workspaceTrusted(),
      ),
      history,
      selectedIndex,
      comparisonIndex: this.comparisonIndex,
      selectedRevision: selected?.revision ?? null,
      historyHasMore: this.historyHasMore,
      ...(this.historyError ? { historyError: this.historyError } : {}),
      panes: [],
      changes: [],
      changesTruncated: false,
      github: structuredClone(this.github),
      ...(this.pendingLineComment
        ? {
            lineCommentPreview: {
              token: this.pendingLineComment.token,
              target: { ...this.pendingLineComment.resolution.target },
              sha: this.pendingLineComment.resolution.sha,
              path: this.pendingLineComment.resolution.path,
              line: this.pendingLineComment.resolution.line,
              position: this.pendingLineComment.resolution.position,
            },
          }
        : {}),
      ...(this.lineCommentStatus ? { lineCommentStatus: this.lineCommentStatus } : {}),
      ...(this.commitPreview ? { commitPreview: structuredClone(this.commitPreview) } : {}),
      localComments: this.localCommentsView(),
      ...(this.notice ? { notice: this.notice } : {}),
    };

    try {
      if (this.mode === 'working') {
        view.panes = [
          this.renderPane(
            'working',
            'Working-tree snapshot',
            'working-tree',
            this.options.workingPath,
            this.workingText,
          ),
        ];
      } else if (this.mode === 'revision' && selected) {
        const text = await this.readRevision(selected);
        if (generation !== this.generation) {
          return view;
        }
        view.panes = [
          this.renderPane(
            'revision',
            `Revision ${selected.revision.slice(0, 12)}`,
            selected.revision,
            selected.path,
            text,
            selected.author,
          ),
        ];
      } else if (this.mode === 'comparison' && selected && compared) {
        const older = this.history[Math.max(selectedIndex!, this.comparisonIndex!)];
        const newer = this.history[Math.min(selectedIndex!, this.comparisonIndex!)];
        const [oldText, newText] = await Promise.all([
          this.readRevision(older),
          this.readRevision(newer),
        ]);
        if (generation !== this.generation) {
          return view;
        }
        const comparison = compareRevisions(
          {
            revision: older.revision,
            path: older.path,
            text: oldText,
          },
          {
            revision: newer.revision,
            path: newer.path,
            text: newText,
          },
        );
        const selectedText = selected.revision === older.revision ? oldText : newText;
        const comparedText = selected.revision === older.revision ? newText : oldText;
        view.panes = [{
          side: 'selected',
          label: `Primary ${selected.revision.slice(0, 12)}; secondary ${compared.revision.slice(0, 12)}`,
          revision: selected.revision,
          path: selected.path,
          html: renderComparison(comparedText, selectedText),
          blocks: [],
        }];
        const changes = comparison.lines
          .map(changedLineView)
          .filter((line): line is ChangedLineView => line !== undefined);
        view.changesTruncated = changes.length > pageChangeLimit;
        view.changes = changes.slice(0, pageChangeLimit);
      }
    } catch (error) {
      view.contentError = error instanceof ComparisonRenderError
        ? error.message
        : gitErrorMessage(error);
    }
    return view;
  }

  selectOlder(): boolean {
    if (this.selectedIndex === null) {
      return false;
    }
    if (!adjacentHistory(this.history, this.selectedIndex).older) {
      return false;
    }
    this.selectedIndex += 1;
    this.setDefaultComparison();
    this.resetRevisionData();
    return true;
  }

  selectNewer(): boolean {
    if (this.selectedIndex === null) {
      return false;
    }
    if (!adjacentHistory(this.history, this.selectedIndex).newer) {
      return false;
    }
    this.selectedIndex -= 1;
    this.setDefaultComparison();
    this.resetRevisionData();
    return true;
  }

  selectHistory(index: number): boolean {
    if (!Number.isInteger(index) || index < 0 || index >= this.history.length) {
      return false;
    }

    this.selectedIndex = index;
    if (this.comparisonIndex === index) {
      this.comparisonIndex = index + 1 < this.history.length ? index + 1 : index - 1;
    }
    if (this.comparisonIndex !== null &&
        (this.comparisonIndex < 0 || this.comparisonIndex >= this.history.length)) {
      this.comparisonIndex = null;
    }
    this.mode = this.comparisonIndex === null ? 'revision' : 'comparison';
    this.resetRevisionData();
    return true;
  }

  selectComparison(index: number): boolean {
    if (!Number.isInteger(index) || index < 0 || index >= this.history.length ||
        index === this.selectedIndex) {
      return false;
    }
    this.comparisonIndex = index;
    this.mode = 'comparison';
    this.generation += 1;
    this.notice = undefined;
    return true;
  }

  navigateComparison(direction: 'older' | 'newer'): boolean {
    if (this.selectedIndex === null || this.comparisonIndex === null) return false;
    const step = direction === 'older' ? 1 : -1;
    let index = this.comparisonIndex + step;
    if (index === this.selectedIndex) index += step;
    return this.selectComparison(index);
  }

  showSelectedRevision(): boolean {
    if (!this.selectedEntry()) {
      return false;
    }
    this.mode = 'revision';
    this.generation += 1;
    this.notice = undefined;
    return true;
  }

  showComparison(): boolean {
    if (!this.selectedEntry()) {
      return false;
    }
    return this.compareWithOlder() || this.compareWithNewer();
  }

  compareWithOlder(): boolean {
    if (this.selectedIndex === null || this.selectedIndex + 1 >= this.history.length) {
      return false;
    }
    this.comparisonIndex = this.selectedIndex + 1;
    this.mode = 'comparison';
    this.generation += 1;
    this.notice = undefined;
    return true;
  }

  compareWithNewer(): boolean {
    if (this.selectedIndex === null || this.selectedIndex === 0) {
      return false;
    }
    this.comparisonIndex = this.selectedIndex - 1;
    this.mode = 'comparison';
    this.generation += 1;
    this.notice = undefined;
    return true;
  }

  setGitHubAccess(access: RepositoryAccess): boolean {
    if (access !== 'public' && access !== 'private') {
      return false;
    }
    if (access === this.githubAccess) {
      return true;
    }
    this.githubAccess = access;
    this.privateAccessConfirmed = false;
    this.generation += 1;
    this.pendingLineComment = undefined;
    this.lineCommentStatus = undefined;
    this.github = {
      ...noGitHubData(access),
      ...(access === 'private' ? { authorization: 'read' as const } : {}),
      notice: access === 'private'
        ? 'Private access is selected but not authorized. Sign-in requires explicit confirmation and may request broad repo scope.'
        : 'Public repository access is selected.',
    };
    return true;
  }

  showWorkingTree(): void {
    this.mode = 'working';
    this.generation += 1;
    this.notice = undefined;
    this.commitPreview = undefined;
  }

  async loadGitHubComments(): Promise<void> {
    if (!this.workspaceTrusted()) {
      this.github = {
        ...noGitHubData(this.githubAccess),
        commitState: 'error',
        commitError: workspaceTrustMessage,
      };
      return;
    }
    if (this.githubAccess === 'private' && !this.privateAccessConfirmed) {
      this.github = {
        ...noGitHubData('private'),
        commitState: 'error',
        commitError: 'Confirm private-repository access before reading GitHub data.',
        authorization: 'read',
      };
      return;
    }
    const selected = this.selectedEntry();
    if (!selected) {
      this.github = {
        ...noGitHubData(this.githubAccess),
        commitState: 'error',
        commitError: 'Select a committed revision before loading comments.',
      };
      return;
    }
    const generation = this.generation;
    this.github = {
      ...noGitHubData(this.githubAccess),
      commitState: 'idle',
      pullRequestState: 'idle',
      notice: 'Loading comments for the selected commit…',
    };
    const access = this.githubAccess;
    const github = await this.getGitHub(access);
    if (!github) {
      this.github.commitState = 'error';
      this.github.commitError = 'GitHub service is unavailable.';
      return;
    }
    if (
      generation !== this.generation ||
      access !== this.githubAccess ||
      !this.workspaceTrusted() ||
      this.selectedEntry()?.revision !== selected.revision
    ) {
      return;
    }
    const [commitResult, pullRequestResult] = await Promise.all([
      github.service.readCommitComments(selected.revision),
      github.service.discoverPullRequestsForCommit(selected.revision),
    ]);
    if (
      generation !== this.generation ||
      access !== this.githubAccess ||
      !this.workspaceTrusted() ||
      this.selectedEntry()?.revision !== selected.revision
    ) {
      return;
    }
    this.applyReadResult(commitResult, 'commit', selected);
    this.applyPullRequestResult(pullRequestResult);
    if (this.github.authorization) {
      return;
    }
    if (
      this.github.commitState === 'complete' &&
      this.github.pullRequestState === 'complete'
    ) {
      this.github.notice = 'Comment and associated pull-request discovery finished.';
    }
  }

  async loadReviewComments(number: number): Promise<void> {
    if (!this.workspaceTrusted()) {
      this.github.reviewState = 'error';
      this.github.reviewError = workspaceTrustMessage;
      return;
    }
    if (this.githubAccess === 'private' && !this.privateAccessConfirmed) {
      this.github.authorization = 'read';
      this.github.reviewState = 'error';
      this.github.reviewError = 'Confirm private-repository access before reading GitHub data.';
      return;
    }
    const selected = this.selectedEntry();
    if (!selected || !this.github.pullRequests.some((request) => request.number === number)) {
      this.github.reviewState = 'error';
      this.github.reviewError = 'Choose a pull request associated with this commit.';
      return;
    }
    const generation = this.generation;
    this.github.reviewState = 'idle';
    this.github.reviewError = undefined;
    this.github.reviewComments = [];
    this.github.selectedPullRequest = number;
    const access = this.githubAccess;
    const github = await this.getGitHub(access);
    if (!github) {
      this.github.reviewState = 'error';
      this.github.reviewError = 'GitHub service is unavailable.';
      return;
    }
    if (
      generation !== this.generation ||
      access !== this.githubAccess ||
      !this.workspaceTrusted() ||
      this.selectedEntry()?.revision !== selected.revision
    ) {
      return;
    }
    const result = await github.service.readPullRequestReviewComments(number);
    if (
      generation !== this.generation ||
      access !== this.githubAccess ||
      !this.workspaceTrusted() ||
      this.selectedEntry()?.revision !== selected.revision
    ) {
      return;
    }
    this.applyReadResult(result, 'pull-request-review', selected);
  }

  async authorizeGitHub(
    purpose: 'read' | 'write',
    privateAccessConfirmed = false,
  ): Promise<void> {
    if (!this.workspaceTrusted()) {
      this.github.notice = workspaceTrustMessage;
      return;
    }
    if (this.githubAccess === 'private') {
      if (!privateAccessConfirmed) {
        this.github.notice = 'Private access requires explicit native confirmation first.';
        return;
      }
      this.privateAccessConfirmed = true;
    }
    const generation = this.generation;
    const access = this.githubAccess;
    const github = await this.getGitHub(access);
    if (!github) {
      this.github.notice = 'GitHub service is unavailable.';
      return;
    }
    if (!this.workspaceTrusted() || access !== this.githubAccess) {
      this.github.notice = workspaceTrustMessage;
      return;
    }
    const result = await github.authentication.authorize(purpose);
    if (generation !== this.generation || access !== this.githubAccess) {
      return;
    }
    if (result.status === 'ok') {
      this.github.authorization = undefined;
      this.github.notice = `GitHub ${purpose} access is ready. Repeat the requested action to continue.`;
      return;
    }
    this.github.notice =
      result.status === 'canceled'
        ? 'GitHub sign-in was canceled; no remote action occurred.'
        : 'GitHub sign-in was denied; no remote action occurred.';
  }

  async discoverCommentTarget(): Promise<
    { target: GitHubTarget } | { error: FailureCode }
  > {
    if (!this.workspaceTrusted()) {
      return { error: 'workspace-untrusted' };
    }
    if (this.githubAccess === 'private' && !this.privateAccessConfirmed) {
      this.github.authorization = 'write';
      this.github.notice = 'Confirm private-repository access before discovering a write destination.';
      return { error: 'permission-denied' };
    }
    const access = this.githubAccess;
    const github = await this.getGitHub(access);
    if (!github) {
      return { error: 'unavailable' };
    }
    if (!this.workspaceTrusted() || access !== this.githubAccess) {
      return { error: 'workspace-untrusted' };
    }
    const result = await github.service.discoverTarget();
    if ('target' in result) {
      this.github.target = result.target;
      this.github.targetError = undefined;
    } else {
      this.github.target = undefined;
      this.github.targetError = userFacingGitHubError(result.error);
    }
    return result;
  }

  async resolveSelectedLineComment(
    sha: string,
    line: number,
  ): Promise<{ status: 'resolved' } | { status: 'error'; message: string }> {
    const requestGeneration = ++this.generation;
    this.pendingLineComment = undefined;
    this.lineCommentStatus = undefined;
    const selected = this.selectedEntry();
    if (
      !this.workspaceTrusted() ||
      !selected ||
      selected.revision !== sha ||
      !Number.isSafeInteger(line) ||
      line < 1
    ) {
      this.lineCommentStatus = this.workspaceTrusted()
        ? 'Select a committed revision and enter a positive source line.'
        : workspaceTrustMessage;
      return { status: 'error', message: this.lineCommentStatus };
    }
    if (this.githubAccess === 'private' && !this.privateAccessConfirmed) {
      this.github.authorization = 'read';
      this.lineCommentStatus =
        'Confirm private-repository access before resolving a GitHub diff line.';
      return { status: 'error', message: this.lineCommentStatus };
    }

    const access = this.githubAccess;
    const github = await this.getGitHub(access);
    if (!github) {
      this.lineCommentStatus = 'GitHub service is unavailable.';
      return { status: 'error', message: this.lineCommentStatus };
    }
    const isCurrent = () =>
      this.workspaceTrusted() &&
      requestGeneration === this.generation &&
      access === this.githubAccess &&
      this.selectedEntry()?.revision === sha &&
      this.selectedEntry()?.path === selected.path;
    if (!isCurrent()) {
      this.lineCommentStatus = 'The selected commit or file changed; resolve the line again.';
      return { status: 'error', message: this.lineCommentStatus };
    }

    const destination = await github.service.discoverTarget();
    if (!('target' in destination)) {
      this.lineCommentStatus = userFacingGitHubError(destination.error);
      return { status: 'error', message: this.lineCommentStatus };
    }
    if (!isCurrent()) {
      this.lineCommentStatus = 'The selected commit or file changed; no line resolution was requested.';
      return { status: 'error', message: this.lineCommentStatus };
    }
    this.github.target = destination.target;
    const result = await github.service.resolveCommitLine({
      target: destination.target,
      sha,
      path: selected.path,
      line,
    });
    if (!isCurrent()) {
      this.lineCommentStatus = 'The selected commit or file changed; no line resolution was kept.';
      return { status: 'error', message: this.lineCommentStatus };
    }
    if (result.status === 'error') {
      this.lineCommentStatus = lineFailureMessage(result.error);
      if (result.error === 'authentication-denied') {
        this.github.authorization = 'read';
      }
      return { status: 'error', message: this.lineCommentStatus };
    }

    const resolution = result.resolution;
    if (
      resolution.target.host !== destination.target.host ||
      resolution.target.owner.toLowerCase() !== destination.target.owner.toLowerCase() ||
      resolution.target.repo.toLowerCase() !== destination.target.repo.toLowerCase() ||
      resolution.sha.toLowerCase() !== sha.toLowerCase() ||
      resolution.path !== selected.path ||
      resolution.line !== line ||
      !Number.isSafeInteger(resolution.position) ||
      resolution.position < 1
    ) {
      this.lineCommentStatus = lineFailureMessage('invalid-response');
      return { status: 'error', message: this.lineCommentStatus };
    }
    this.pendingLineComment = {
      token: randomUUID(),
      access,
      resolution,
    };
    this.lineCommentStatus =
      `Resolved ${selected.path}:${line} to GitHub diff position ${resolution.position}.`;
    return { status: 'resolved' };
  }

  cancelResolvedLineComment(token: string): void {
    if (this.pendingLineComment?.token !== token) {
      return;
    }
    this.pendingLineComment = undefined;
    this.lineCommentStatus = 'Line-comment confirmation canceled; no comment was posted.';
  }

  async postResolvedLineComment(
    token: string,
    sha: string,
    line: number,
    body: string,
    confirmed: boolean,
  ): Promise<LinePostResult> {
    const pending = this.pendingLineComment;
    if (
      !this.workspaceTrusted() ||
      confirmed !== true ||
      !pending ||
      pending.token !== token ||
      pending.resolution.sha.toLowerCase() !== sha.toLowerCase() ||
      pending.resolution.line !== line ||
      pending.access !== this.githubAccess ||
      this.selectedEntry()?.revision.toLowerCase() !== sha.toLowerCase() ||
      this.selectedEntry()?.path !== pending.resolution.path ||
      typeof body !== 'string' ||
      body.length > 10_000 ||
      !body.trim()
    ) {
      this.lineCommentStatus = !this.workspaceTrusted()
        ? workspaceTrustMessage
        : 'The resolved line is stale or invalid; resolve the selected line again.';
      return { status: 'error', error: 'invalid-request' };
    }
    if (pending.access === 'private' && !this.privateAccessConfirmed) {
      this.github.authorization = 'write';
      this.lineCommentStatus =
        'Confirm private-repository access before posting this line comment.';
      return { status: 'error', error: 'permission-denied' };
    }
    const github = await this.getGitHub(pending.access);
    if (
      !github ||
      !this.workspaceTrusted() ||
      pending !== this.pendingLineComment ||
      pending.access !== this.githubAccess ||
      this.selectedEntry()?.revision.toLowerCase() !== sha.toLowerCase() ||
      this.selectedEntry()?.path !== pending.resolution.path
    ) {
      this.lineCommentStatus = 'The resolved line is stale; no comment was posted.';
      return { status: 'error', error: 'invalid-request' };
    }

    this.pendingLineComment = undefined;
    const result = await github.service.postCommitLineComment({
      confirmed: true,
      resolution: pending.resolution,
      body,
    });
    this.lineCommentStatus = result.status === 'posted'
      ? `File/line comment posted to ${result.target.owner}/${result.target.repo} at ${pending.resolution.path}:${line}.`
      : lineFailureMessage(result.error);
    if (
      result.status === 'error' &&
      (result.error === 'authentication-denied' || result.error === 'permission-denied')
    ) {
      this.github.authorization = 'write';
    }
    return result;
  }

  async postCommitComment(
    target: GitHubTarget,
    sha: string,
    body: string,
    confirmed: boolean,
  ): Promise<PostResult> {
    if (!this.workspaceTrusted()) {
      return { status: 'error', error: 'workspace-untrusted' };
    }
    if (this.githubAccess === 'private' && !this.privateAccessConfirmed) {
      this.github.authorization = 'write';
      return { status: 'error', error: 'permission-denied' };
    }
    const selected = this.selectedEntry();
    if (
      confirmed !== true ||
      !selected ||
      selected.revision !== sha ||
      body.length > 10_000 ||
      !body.trim()
    ) {
      return { status: 'error', error: 'invalid-request' };
    }
    const access = this.githubAccess;
    const github = await this.getGitHub(access);
    if (!github) {
      return { status: 'error', error: 'unavailable' };
    }
    if (!this.workspaceTrusted() || access !== this.githubAccess ||
      this.selectedEntry()?.revision !== sha) {
      return { status: 'error', error: 'workspace-untrusted' };
    }
    const result = await github.service.postCommitComment({
      confirmed: true,
      target,
      sha,
      body,
    });
    if (result.status === 'posted') {
      this.github.notice = `Commit comment posted to ${result.target.owner}/${result.target.repo} (${sha.slice(0, 12)}).`;
      this.github.authorization = undefined;
    } else {
      this.github.notice = userFacingGitHubError(result.error);
      if (result.error === 'authentication-denied') {
        this.github.authorization = 'write';
      }
    }
    return result;
  }

  async prepareCommit(
    message: string,
    hasUnsavedBuffers: boolean,
  ): Promise<{ status: 'ready'; preview: CommitPreview } | { status: 'error'; message: string }> {
    if (!this.workspaceTrusted()) {
      return { status: 'error', message: workspaceTrustMessage };
    }
    if (!this.options.git) {
      return { status: 'error', message: 'A Git repository is not available for this document.' };
    }
    try {
      const preview = await this.options.git.prepareCommit(message, hasUnsavedBuffers);
      this.commitPreview = structuredClone(preview);
      this.notice = undefined;
      return { status: 'ready', preview: structuredClone(preview) };
    } catch (error) {
      const message = gitErrorMessage(error);
      this.notice = message;
      return { status: 'error', message };
    }
  }

  async commitPrepared(
    token: string,
    confirmed: boolean,
    hasUnsavedBuffers: boolean,
  ): Promise<{ status: 'committed'; revision: string } | { status: 'error'; message: string }> {
    if (!this.workspaceTrusted()) {
      return { status: 'error', message: workspaceTrustMessage };
    }
    if (!this.options.git) {
      return { status: 'error', message: 'A Git repository is not available for this document.' };
    }
    try {
      const result = await this.options.git.commitPrepared(
        token,
        confirmed,
        hasUnsavedBuffers,
      );
      this.commitPreview = undefined;
      await this.reloadHistory(result.revision);
      this.notice = `Created local commit ${result.revision}. Nothing was pushed and no comment was posted.`;
      return { status: 'committed', revision: result.revision };
    } catch (error) {
      const message = gitErrorMessage(error);
      this.commitPreview = undefined;
      this.notice = message;
      return { status: 'error', message };
    }
  }

  dismissCommitPreview(): void {
    this.commitPreview = undefined;
    this.notice = 'Commit canceled; the staged index was not changed by the preview.';
  }

  async cancelCommitPreview(): Promise<void> {
    const token = this.commitPreview?.token;
    this.commitPreview = undefined;
    if (token && this.options.git) {
      try {
        await this.options.git.commitPrepared(token, false, false);
      } catch {
        // A canceled one-use token is expected to return the service's unsafe-state result.
      }
    }
    this.notice = 'Commit canceled; no local changes were committed.';
  }

  report(message: string): void {
    this.notice = message;
  }

  async persistLocalComments(): Promise<void> {
    await this.saveLocalSidecar();
  }

  createLocalDraftAtSelection(
    startOffset: number,
    endOffset: number,
    sourceText: string = this.workingText,
  ): LocalThreadRecord | undefined {
    const start = Math.max(0, Math.min(sourceText.length, startOffset));
    const end = Math.max(start, Math.min(sourceText.length, endOffset));
    const startPos = localAnchorPosition(sourceText, start);
    const endPos = localAnchorPosition(sourceText, end);
    const now = new Date().toISOString();
    const anchor: LocalSourceAnchor = {
      kind: 'range',
      startOffset: start,
      endOffset: end,
      quotedText: sourceText.slice(start, end),
      contextBefore: sourceText.slice(Math.max(0, start - 80), start),
      contextAfter: sourceText.slice(end, Math.min(sourceText.length, end + 80)),
      state: 'anchored',
      startLine: startPos.line,
      endLine: endPos.line,
      startCharacter: startPos.character,
      endCharacter: endPos.character,
      updatedAt: now,
    };
    return this.createLocalDraft(anchor);
  }

  createLocalDraftAtInsertion(
    offset: number,
    sourceText: string = this.workingText,
  ): LocalThreadRecord | undefined {
    const bounded = Math.max(0, Math.min(sourceText.length, offset));
    const position = localAnchorPosition(sourceText, bounded);
    const now = new Date().toISOString();
    const anchor: LocalSourceAnchor = {
      kind: 'insertion',
      startOffset: bounded,
      endOffset: bounded,
      quotedText: '',
      contextBefore: sourceText.slice(Math.max(0, bounded - 80), bounded),
      contextAfter: sourceText.slice(bounded, Math.min(sourceText.length, bounded + 80)),
      state: 'anchored',
      startLine: position.line,
      endLine: position.line,
      startCharacter: position.character,
      endCharacter: position.character,
      updatedAt: now,
    };
    return this.createLocalDraft(anchor);
  }

  createLocalDraft(anchor: LocalSourceAnchor): LocalThreadRecord | undefined {
    if (
      !Number.isSafeInteger(anchor.startOffset) ||
      !Number.isSafeInteger(anchor.endOffset) ||
      anchor.startOffset < 0 ||
      anchor.endOffset < anchor.startOffset ||
      (anchor.kind === 'range' && anchor.startOffset === anchor.endOffset)
    ) {
      return undefined;
    }
    const now = new Date().toISOString();
    const anchorWithCurrentText = recalculateAnchor(this.workingText, { ...anchor, updatedAt: now });
    const threadId = randomUUID();
    const thread: LocalThreadRecord = {
      id: threadId,
      documentUri: this.options.documentUri,
      status: 'active',
      anchor: anchorWithCurrentText,
      comments: [{
        id: randomUUID(),
        threadId,
        inReplyToId: null,
        author: this.localAuthor,
        body: '',
        status: 'draft',
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      }],
      createdAt: now,
      updatedAt: now,
      resolvedAt: null,
      reopenedAt: null,
      deletedAt: null,
    };
    this.localThreads.push(thread);
    this.selectedLocalThreadId = threadId;
    void this.saveLocalSidecar();
    return structuredClone(thread);
  }

  postLocalDraft(threadId: string, body: string): boolean {
    if (!threadId || typeof body !== 'string' || !body.trim() || body.length > 65_536) return false;
    const thread = this.localThreads.find((candidate) => candidate.id === threadId && candidate.deletedAt === null);
    if (!thread) return false;
    const draft = thread.comments.find((comment) => comment.status === 'draft');
    if (!draft) return false;
    const now = new Date().toISOString();
    draft.body = body.trim();
    draft.status = 'active';
    draft.updatedAt = now;
    thread.updatedAt = now;
    this.recalculateLocalAnchors();
    void this.saveLocalSidecar();
    return true;
  }

  cancelLocalDraft(threadId: string): boolean {
    const thread = this.localThreads.find((candidate) => candidate.id === threadId);
    if (!thread) return false;
    const draft = thread.comments.find((comment) => comment.status === 'draft');
    if (!draft) return false;
    thread.deletedAt = new Date().toISOString();
    draft.deletedAt = thread.deletedAt;
    draft.status = 'deleted';
    thread.updatedAt = thread.deletedAt;
    if (this.selectedLocalThreadId === threadId) this.selectedLocalThreadId = null;
    void this.saveLocalSidecar();
    return true;
  }

  replyToLocalThread(threadId: string, body: string, inReplyToId: string | null = null): boolean {
    if (!threadId || typeof body !== 'string' || !body.trim() || body.length > 65_536) return false;
    const thread = this.localThreads.find((candidate) =>
      candidate.id === threadId && candidate.deletedAt === null);
    if (!thread) return false;
    if (thread.comments.every((comment) => comment.status !== 'active')) return false;
    const now = new Date().toISOString();
    thread.comments.push({
      id: randomUUID(),
      threadId,
      inReplyToId,
      author: this.localAuthor,
      body: body.trim(),
      status: 'active',
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    });
    thread.updatedAt = now;
    void this.saveLocalSidecar();
    return true;
  }

  editLocalComment(threadId: string, commentId: string, body: string): boolean {
    if (typeof body !== 'string' || !body.trim() || body.length > 65_536) return false;
    const thread = this.localThreads.find((candidate) => candidate.id === threadId);
    const comment = thread?.comments.find((candidate) =>
      candidate.id === commentId &&
      candidate.status !== 'deleted' &&
      candidate.author === this.localAuthor);
    if (!thread || !comment) return false;
    const now = new Date().toISOString();
    comment.body = body.trim();
    comment.updatedAt = now;
    thread.updatedAt = now;
    void this.saveLocalSidecar();
    return true;
  }

  deleteLocalComment(threadId: string, commentId: string): boolean {
    const thread = this.localThreads.find((candidate) => candidate.id === threadId);
    const comment = thread?.comments.find((candidate) =>
      candidate.id === commentId &&
      candidate.status !== 'deleted' &&
      candidate.author === this.localAuthor);
    if (!thread || !comment) return false;
    const now = new Date().toISOString();
    comment.status = 'deleted';
    comment.deletedAt = now;
    comment.updatedAt = now;
    const remaining = thread.comments.filter((candidate) => candidate.status !== 'deleted');
    if (remaining.length === 0) {
      thread.deletedAt = now;
      thread.status = 'active';
    }
    thread.updatedAt = now;
    this.recalculateLocalAnchors();
    void this.saveLocalSidecar();
    return true;
  }

  resolveLocalThread(threadId: string): boolean {
    const thread = this.localThreads.find((candidate) =>
      candidate.id === threadId && candidate.deletedAt === null);
    if (!thread) return false;
    const now = new Date().toISOString();
    thread.status = 'resolved';
    thread.resolvedAt = now;
    thread.reopenedAt = null;
    thread.updatedAt = now;
    this.recalculateLocalAnchors();
    void this.saveLocalSidecar();
    return true;
  }

  reopenLocalThread(threadId: string): boolean {
    const thread = this.localThreads.find((candidate) =>
      candidate.id === threadId && candidate.deletedAt === null);
    if (!thread) return false;
    const now = new Date().toISOString();
    thread.status = 'active';
    thread.reopenedAt = now;
    thread.updatedAt = now;
    this.recalculateLocalAnchors();
    void this.saveLocalSidecar();
    return true;
  }

  setLocalCommentFilter(filter: LocalCommentFilter): boolean {
    if (!['all', 'active', 'resolved'].includes(filter)) return false;
    this.localFilter = filter;
    return true;
  }

  setLocalCommentMode(mode: LocalCommentMode): boolean {
    if (!['list', 'contextual'].includes(mode)) return false;
    this.localMode = mode;
    return true;
  }

  selectLocalThread(threadId: string): boolean {
    if (!this.localThreads.some((thread) => thread.id === threadId && thread.deletedAt === null)) {
      return false;
    }
    this.selectedLocalThreadId = threadId;
    return true;
  }

  getLocalThread(threadId: string): LocalThreadRecord | undefined {
    const thread = this.localThreads.find((candidate) =>
      candidate.id === threadId && candidate.deletedAt === null);
    return thread ? structuredClone(thread) : undefined;
  }

  navigateLocalComment(direction: 'next' | 'previous'): string | null {
    const sourceThreads = this.localThreads
      .filter((thread) => thread.deletedAt === null &&
        thread.anchor.state !== 'unanchored' &&
        thread.comments.some((comment) => comment.status === 'active'))
      .sort((a, b) => (a.anchor.startOffset - b.anchor.startOffset));
    if (sourceThreads.length === 0) return null;
    const current = sourceThreads.findIndex((thread) => thread.id === this.selectedLocalThreadId);
    const step = direction === 'next' ? 1 : -1;
    const index = current < 0
      ? (direction === 'next' ? 0 : sourceThreads.length - 1)
      : (current + step + sourceThreads.length) % sourceThreads.length;
    this.selectedLocalThreadId = sourceThreads[index].id;
    return sourceThreads[index].id;
  }

  recalculateLocalAnchors(): void {
    for (const thread of this.localThreads) {
      thread.anchor = recalculateAnchor(this.workingText, thread.anchor);
      thread.updatedAt = thread.anchor.updatedAt;
    }
  }

  private localSidecarPath(): string | undefined {
    if (!this.options.sidecarDirectory) return undefined;
    const documentHash = createHash('sha256').update(this.options.documentUri).digest('hex');
    return path.join(this.options.sidecarDirectory, `${documentHash}.json`);
  }

  private async loadLocalSidecar(): Promise<void> {
    const sidecarPath = this.localSidecarPath();
    if (!sidecarPath) return;
    try {
      const contents = await readFile(sidecarPath, 'utf8');
      const parsed: unknown = JSON.parse(contents);
      if (
        !isRecord(parsed) ||
        parsed.version !== 1 ||
        typeof parsed.author !== 'string' ||
        !Array.isArray(parsed.threads)
      ) {
        this.notice = 'The local comment sidecar was invalid and was ignored.';
        return;
      }
      const threads = parsed.threads.filter(isLocalThreadRecord).filter((thread) =>
        thread.documentUri === this.options.documentUri);
      if (threads.length !== parsed.threads.length) {
        this.notice = 'Some invalid local comment records were ignored.';
      }
      this.localAuthor = parsed.author.slice(0, 1024);
      this.localThreads = threads;
      this.recalculateLocalAnchors();
    } catch (error) {
      if (!(error instanceof Error) || !('code' in error) || error.code !== 'ENOENT') {
        this.notice = 'The local comment sidecar could not be loaded.';
      }
    }
  }

  private async saveLocalSidecar(): Promise<void> {
    const sidecarPath = this.localSidecarPath();
    if (!sidecarPath) return;
    try {
      await mkdir(path.dirname(sidecarPath), { recursive: true });
      const sidecar: LocalSidecar = {
        version: 1,
        author: this.localAuthor,
        threads: this.localThreads,
      };
      const temporaryPath = `${sidecarPath}.tmp`;
      await writeFile(temporaryPath, `${JSON.stringify(sidecar, null, 2)}\n`, {
        encoding: 'utf8',
        flag: 'w',
        mode: 0o600,
      });
      await rename(temporaryPath, sidecarPath);
    } catch {
      this.notice = 'The local comment sidecar could not be saved.';
    }
  }

  private localCommentsView(): LocalCommentsPanelView {
    const threads = this.localThreads
      .filter((thread) => thread.deletedAt === null)
      .filter((thread) => this.localFilter === 'all' ||
        (this.localFilter === 'active' && thread.status === 'active') ||
        (this.localFilter === 'resolved' && thread.status === 'resolved'))
      .sort((a, b) => a.anchor.startOffset - b.anchor.startOffset);
    const views: LocalCommentView[] = threads.flatMap((thread) => {
      const activeComments = thread.comments.filter((comment) => comment.status !== 'deleted');
      if (activeComments.length === 0) return [];
      const primary = activeComments.find((comment) => comment.status === 'active') ??
        activeComments[0];
      return [{
        id: primary.id,
        threadId: thread.id,
        sourceKind: 'local',
        provider: 'local',
        providerId: primary.id,
        inReplyToId: primary.inReplyToId,
        author: primary.author,
        body: primary.body,
        status: primary.status,
        createdAt: primary.createdAt,
        updatedAt: primary.updatedAt,
        anchor: structuredClone(thread.anchor),
        threadStatus: thread.status,
        replyCount: activeComments.filter((comment) =>
          comment.status === 'active' && comment.id !== primary.id).length,
        excerpt: thread.anchor.quotedText
          ? thread.anchor.quotedText.slice(0, 160)
          : thread.anchor.contextBefore.slice(-80) || '(insertion point)',
        deletedAt: thread.deletedAt,
      }];
    });
    if (this.localFilter !== 'resolved') {
      const now = new Date().toISOString();
      for (const entry of this.history) {
        const anchor: LocalSourceAnchor = {
          kind: 'insertion',
          startOffset: 0,
          endOffset: 0,
          quotedText: '',
          contextBefore: '',
          contextAfter: '',
          state: 'unanchored',
          startLine: null,
          endLine: null,
          startCharacter: null,
          endCharacter: null,
          updatedAt: now,
        };
        const body = entry.message || entry.subject || '(commit message)';
        views.push({
          id: `git-text-${entry.revision}`,
          threadId: `git-text-${entry.revision}`,
          sourceKind: 'commit-text',
          provider: 'git',
          providerId: entry.revision,
          inReplyToId: null,
          author: entry.author || 'Unknown author',
          body,
          status: 'active',
          createdAt: entry.authoredAt || now,
          updatedAt: entry.authoredAt || now,
          anchor,
          threadStatus: 'active',
          replyCount: 0,
          excerpt: body.slice(0, 160),
          deletedAt: null,
        });
      }
      for (const comment of [
        ...this.github.commitComments,
        ...this.github.reviewComments,
      ]) {
        const line = comment.line ?? comment.originalLine ?? comment.startLine ?? comment.originalStartLine;
        const startOffset = Math.max(0, (line ?? 1) - 1);
        const anchor: LocalSourceAnchor = {
          kind: line === null ? 'insertion' : 'range',
          startOffset,
          endOffset: startOffset,
          quotedText: '',
          contextBefore: '',
          contextAfter: '',
          state: comment.anchorState,
          startLine: line,
          endLine: line,
          startCharacter: null,
          endCharacter: null,
          updatedAt: comment.createdAt,
        };
        const providerId = String(comment.id);
        views.push({
          id: `github-comment-${providerId}`,
          threadId: `github-comment-${providerId}`,
          sourceKind: 'commit-comment',
          provider: 'github',
          providerId,
          inReplyToId: comment.inReplyToId === null ? null : String(comment.inReplyToId),
          author: comment.author ?? 'Unknown author',
          body: comment.body,
          status: 'active',
          createdAt: comment.createdAt,
          updatedAt: comment.createdAt,
          anchor,
          threadStatus: 'active',
          replyCount: 0,
          excerpt: comment.body.slice(0, 160),
          deletedAt: null,
        });
      }
    }
    if (this.localMode === 'contextual') {
      const contextual = views.filter((entry) => entry.threadStatus === 'active');
      const selected = contextual.find((entry) => entry.threadId === this.selectedLocalThreadId);
      if (selected) {
        views.splice(0, views.length, selected);
      } else if (contextual.length > 0) {
        views.splice(0, views.length, ...contextual.slice(0, 20));
      } else {
        views.splice(0, views.length);
      }
    }
    return {
      author: this.localAuthor,
      threads: views,
      filter: this.localFilter,
      mode: this.localMode,
      selectedThreadId: this.selectedLocalThreadId,
      draftThreadId: this.localThreads.find((thread) =>
        thread.deletedAt === null &&
        thread.comments.some((comment) => comment.status === 'draft'))?.id ?? null,
      ...(this.notice ? { notice: this.notice } : {}),
    };
  }

  private async loadHistory(): Promise<void> {
    if (!this.workspaceTrusted()) {
      this.historyError = workspaceTrustMessage;
      this.github.notice = workspaceTrustMessage;
      return;
    }
    if (!this.options.git || !this.options.filePath) {
      return;
    }
    try {
      const result = await this.options.git.getFileHistory(this.options.filePath, 100);
      this.branchState = result.entries.length > 0
        ? await this.options.git.getCurrentBranchState()
        : undefined;
      const current = result.entries.length > 0
        ? await this.options.git.getCurrentRevision(this.options.filePath)
        : undefined;
      const entries = current && current.revision !== result.entries[0]?.revision
        ? [current, ...result.entries]
        : result.entries;
      this.history.splice(0, this.history.length, ...entries.slice(0, 100));
      this.historyHasMore = result.hasMore || entries.length > 100;
      this.selectedIndex = result.entries.length > 0 ? 0 : null;
      this.comparisonIndex = this.history.length > 1 ? 1 : null;
      this.setDefaultComparison();
      this.historyError = undefined;
    } catch (error) {
      this.historyError = gitErrorMessage(error);
    }
  }

  private async reloadHistory(selectedRevision?: string): Promise<void> {
    if (!this.workspaceTrusted() || !this.options.git || !this.options.filePath) {
      return;
    }
    const result = await this.options.git.getFileHistory(this.options.filePath, 100);
    this.branchState = result.entries.length > 0
      ? await this.options.git.getCurrentBranchState()
      : undefined;
    const current = result.entries.length > 0
      ? await this.options.git.getCurrentRevision(this.options.filePath)
      : undefined;
    const entries = current && current.revision !== result.entries[0]?.revision
      ? [current, ...result.entries]
      : result.entries;
    this.history.splice(0, this.history.length, ...entries.slice(0, 100));
    this.historyHasMore = result.hasMore || entries.length > 100;
    const index = selectedRevision
      ? entries.findIndex((entry) => entry.revision === selectedRevision)
      : 0;
    this.selectedIndex =
      index >= 0 ? index : result.entries.length > 0 ? 0 : null;
    this.historyError = undefined;
    this.setDefaultComparison();
    this.generation += 1;
    this.resetRevisionData(false);
  }

  private selectedEntry(): FileRevision | undefined {
    return this.selectedIndex === null ? undefined : this.history[this.selectedIndex];
  }

  private emptyStaleView(): PreviewSessionView {
    return {
      mode: this.mode,
      branch: this.branchState?.branch ?? null,
      canCommit: false,
      canUseGitHub: false,
      history: [],
      selectedIndex: null,
      comparisonIndex: null,
      selectedRevision: null,
      historyHasMore: false,
      historyError: this.historyError,
      panes: [],
      changes: [],
      changesTruncated: false,
      github: structuredClone(this.github),
      localComments: this.localCommentsView(),
    };
  }

  private resetRevisionData(incrementGeneration = true): void {
    this.github = noGitHubData(this.githubAccess);
    this.commitPreview = undefined;
    this.notice = undefined;
    this.pendingLineComment = undefined;
    this.lineCommentStatus = undefined;
    if (incrementGeneration) {
      this.generation += 1;
    }
  }

  private async readRevision(entry: FileRevision): Promise<string> {
    if (!this.workspaceTrusted()) {
      throw new GitServiceError('unsafe-state', workspaceTrustMessage);
    }
    if (!this.options.git) {
      throw new GitServiceError('unavailable', 'Git is unavailable.');
    }
    return decodeBlob(await this.options.git.readBlob(entry.revision, entry.path));
  }

  private renderPane(
    side: ContentPaneView['side'],
    label: string,
    revision: string,
    filePath: string,
    text: string,
    author?: string,
  ): ContentPaneView {
    const rendered = renderMarkdown(text, {
      documentUri: this.options.documentUri,
      path: filePath,
      revision,
    });
    return {
      side,
      label,
      revision,
      path: filePath,
      ...(author ? { author } : {}),
      ...rendered,
    };
  }

  private async getGitHub(access: RepositoryAccess = this.githubAccess): Promise<{
    service: PreviewGitHubService;
    authentication: PreviewGitHubAuthentication;
  } | undefined> {
    if (!this.workspaceTrusted()) {
      return undefined;
    }
    if (access === 'private' && !this.privateAccessConfirmed) {
      return undefined;
    }
    if (!this.options.githubFactory) {
      return undefined;
    }
    try {
      let promise = this.githubPromises.get(access);
      if (!promise) {
        promise = this.options.githubFactory(access);
        this.githubPromises.set(access, promise);
      }
      return await promise;
    } catch {
      return undefined;
    }
  }

  private workspaceTrusted(): boolean {
    try {
      return this.options.isWorkspaceTrusted?.() ?? true;
    } catch {
      return false;
    }
  }

  private setDefaultComparison(): void {
    if (this.selectedIndex === null) {
      this.comparisonIndex = null;
      this.mode = 'revision';
      return;
    }
    if (this.selectedIndex + 1 < this.history.length) {
      this.comparisonIndex = this.selectedIndex + 1;
    } else {
      this.comparisonIndex = null;
    }
    this.mode = this.comparisonIndex === null ? 'revision' : 'comparison';
  }

  private applyReadResult(
    result: ReadResult,
    kind: Comment['kind'],
    selected: FileRevision,
  ): void {
    const targetState = kind === 'commit' ? 'commit' : 'review';
    if (result.status === 'error') {
      this.github[`${targetState}State`] = 'error';
      this.github[`${targetState}Error`] = userFacingGitHubError(result.error);
      if (result.error === 'authentication-denied') {
        this.github.authorization = 'read';
      }
      return;
    }
    this.github.target = result.target;

    const comments = result.comments.map((comment) =>
      commentView(comment, selected.revision, selected.path),
    );
    if (targetState === 'commit') {
      this.github.commitState = result.status;
      this.github.commitError =
        result.status === 'partial' ? userFacingGitHubError(result.error) : undefined;
      this.github.commitComments = comments;
    } else {
      this.github.reviewState = result.status;
      this.github.reviewError =
        result.status === 'partial' ? userFacingGitHubError(result.error) : undefined;
      this.github.reviewComments = comments;
    }
  }

  private applyPullRequestResult(result: PullRequestDiscoveryResult): void {
    if (result.status === 'error') {
      this.github.pullRequestState = 'error';
      this.github.pullRequestError = userFacingGitHubError(result.error);
      if (result.error === 'authentication-denied') {
        this.github.authorization = 'read';
      }
      return;
    }
    this.github.target = result.target;
    this.github.pullRequests = [...result.pullRequests];
    this.github.pullRequestState = result.status;
    this.github.pullRequestError =
      result.status === 'partial' ? userFacingGitHubError(result.error) : undefined;
  }
}
