import { createHash } from 'node:crypto';
import { CommitDiff, DiffFailure, resolveDiffPosition } from './commitDiff';

/**
 * GitHub access is deliberately adapter-only. Adapters must use the supplied
 * github.com target, never follow pagination links to another host, and must
 * not log or return credentials.
 */
export interface GitHubTarget {
  readonly host: 'github.com';
  readonly owner: string;
  readonly repo: string;
}

export type RepositoryAccess = 'public' | 'private';

export interface RemoteDiscovery {
  listRemotes(): Promise<readonly string[]>;
}

/** The session is opaque; request only the permissions needed for the given purpose. */
export interface Authentication<Session> {
  getSession(purpose: 'read' | 'write'): Promise<
    | { readonly status: 'ok'; readonly session: Session }
    | { readonly status: 'canceled' | 'denied' }
  >;
}

export interface Page<T> {
  readonly items: readonly T[];
  /** A page number, not an arbitrary URL. Null means the last page. */
  readonly nextPage: number | null;
}

export interface ApiComment {
  readonly id: number;
  readonly body: string;
  readonly user: { readonly login: string } | null;
  readonly created_at: string;
  readonly updated_at: string;
  readonly html_url: string;
  readonly path?: string | null;
  readonly position?: number | null;
  readonly original_position?: number | null;
  readonly line?: number | null;
  readonly original_line?: number | null;
  readonly start_line?: number | null;
  readonly original_start_line?: number | null;
  readonly side?: 'LEFT' | 'RIGHT' | null;
  readonly start_side?: 'LEFT' | 'RIGHT' | null;
  readonly commit_id?: string | null;
  readonly original_commit_id?: string | null;
  readonly in_reply_to_id?: number | null;
}

export interface ApiPullRequest {
  readonly number: number;
  readonly title: string;
  readonly html_url: string;
  readonly state: string;
  readonly base: { readonly repo: { readonly full_name: string } | null };
}

/**
 * Adapters reject failed requests with status/code fields (403 rate limits use
 * code RATE_LIMITED). They must not retry writes and must keep sessions private.
 */
export interface GitHubApi<Session> {
  listCommitComments(session: Session, target: GitHubTarget, sha: string, page: number, perPage: number): Promise<Page<ApiComment>>;
  getPullRequest(session: Session, target: GitHubTarget, number: number): Promise<{ readonly number: number; readonly base: { readonly repo: { readonly full_name: string } | null } }>;
  listPullRequestReviewComments(session: Session, target: GitHubTarget, number: number, page: number, perPage: number): Promise<Page<ApiComment>>;
  listPullRequestsForCommit(session: Session, target: GitHubTarget, sha: string, page: number, perPage: number): Promise<Page<ApiPullRequest>>;
  getCommitDiff(session: Session, target: GitHubTarget, sha: string): Promise<CommitDiff>;
  /** Resolve only for a confirmed successful HTTP response; reject all other outcomes. */
  createCommitComment(session: Session, target: GitHubTarget, sha: string, body: string, anchor?: CommitCommentAnchor): Promise<{ readonly id: number }>;
}

/** Position is a GitHub diff position, not a source line number. */
export interface CommitCommentAnchor {
  readonly path: string;
  readonly position: number;
}

export interface CommentAnchor {
  /** A source-line coordinate still requires matching commitId and side to the displayed revision. */
  readonly state: 'anchored' | 'approximate' | 'unanchored';
  readonly path: string | null;
  readonly line: number | null;
  readonly startLine: number | null;
  readonly side: 'LEFT' | 'RIGHT' | null;
  readonly startSide: 'LEFT' | 'RIGHT' | null;
  readonly position: number | null;
  readonly originalLine: number | null;
  readonly originalStartLine: number | null;
  readonly originalPosition: number | null;
  readonly commitId: string | null;
  readonly originalCommitId: string | null;
}

export interface Comment {
  readonly kind: 'commit' | 'pull-request-review';
  readonly id: number;
  readonly body: string;
  readonly author: string | null;
  readonly createdAt: string;
  readonly updatedAt: string;
  /** Untrusted provider data; validate link schemes and escape content at the UI boundary. */
  readonly url: string;
  readonly inReplyToId: number | null;
  readonly anchor: CommentAnchor;
}

export type FailureCode =
  | 'missing-remote' | 'ambiguous-remote' | 'unsupported-remote'
  | 'discovery-failed' | 'invalid-request' | 'authentication-canceled'
  | 'authentication-denied' | 'permission-denied' | 'not-found'
  | 'rate-limited' | 'offline' | 'stale-anchor-or-invalid-comment' | 'unavailable'
  | 'invalid-response' | 'pagination-limit' | 'uncertain-write' | 'workspace-untrusted';

export type ReadResult =
  | { readonly status: 'complete'; readonly target: GitHubTarget; readonly comments: readonly Comment[] }
  | { readonly status: 'partial'; readonly target: GitHubTarget; readonly comments: readonly Comment[]; readonly error: FailureCode }
  | { readonly status: 'error'; readonly comments: readonly Comment[]; readonly error: FailureCode };

export type PostResult =
  | { readonly status: 'posted'; readonly target: GitHubTarget; readonly id: number }
  | { readonly status: 'error'; readonly error: FailureCode };

export interface PullRequest {
  readonly number: number;
  /** Untrusted provider data; escape text and validate URL schemes before display. */
  readonly title: string;
  readonly url: string;
  readonly state: 'open' | 'closed';
}

export type PullRequestDiscoveryResult =
  | { readonly status: 'complete'; readonly target: GitHubTarget; readonly pullRequests: readonly PullRequest[] }
  | { readonly status: 'partial'; readonly target: GitHubTarget; readonly pullRequests: readonly PullRequest[]; readonly error: FailureCode }
  | { readonly status: 'error'; readonly pullRequests: readonly PullRequest[]; readonly error: FailureCode };

export interface PostCommitComment {
  readonly confirmed: boolean;
  /** The target shown to the user at confirmation time. */
  readonly target: GitHubTarget;
  readonly sha: string;
  readonly body: string;
  readonly anchor?: CommitCommentAnchor;
}

export interface LineCommentResolution {
  readonly target: GitHubTarget;
  readonly sha: string;
  readonly path: string;
  readonly line: number;
  readonly position: number;
}

export type LineFailureCode = FailureCode | 'diff-changed' | 'resolution-used' | DiffFailure;
export type ResolveLineResult =
  | { readonly status: 'resolved'; readonly resolution: LineCommentResolution }
  | { readonly status: 'error'; readonly error: LineFailureCode };
export type LinePostResult =
  | { readonly status: 'posted'; readonly target: GitHubTarget; readonly id: number }
  | { readonly status: 'error'; readonly error: LineFailureCode };

interface ResolutionState {
  readonly fingerprint: string;
  used: boolean;
}

const PER_PAGE = 100;
const MAX_PAGES = 100;
const MAX_COMMENT_BYTES = 64 * 1024;
const SHA = /^[a-f\d]{40}$/i;
const NAME = /^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i;
const REPO = /^[a-z\d._-]+$/i;

function remoteTarget(remote: string): GitHubTarget | null {
  let path: string;
  const ssh = /^git@github\.com:([^?#]+)$/i.exec(remote);
  if (ssh) {
    path = ssh[1];
  } else {
    let url: URL;
    try { url = new URL(remote); } catch { return null; }
    if ((url.protocol !== 'https:' && url.protocol !== 'ssh:') ||
      url.hostname.toLowerCase() !== 'github.com' || url.port || url.search || url.hash ||
      url.password || (url.protocol === 'https:' ? !!url.username : url.username !== 'git')) {
      return null;
    }
    path = url.pathname.slice(1);
  }
  const match = /^([^/]+)\/([^/]+?)(?:\.git)?\/?$/i.exec(path);
  if (!match || !NAME.test(match[1]) || !REPO.test(match[2]) || match[2] === '.' || match[2] === '..') return null;
  return { host: 'github.com', owner: match[1], repo: match[2] };
}

function failure(error: unknown, writing = false): FailureCode {
  const e = typeof error === 'object' && error !== null ? error as { status?: unknown; code?: unknown } : {};
  if (!writing && e.code === 'INVALID_RESPONSE') return 'invalid-response';
  if (e.status === 429 || (e.status === 403 && e.code === 'RATE_LIMITED')) return 'rate-limited';
  if (e.status === 401 || e.status === 403) return 'permission-denied';
  if (e.status === 404) return 'not-found';
  if (writing && e.status === 422) return 'stale-anchor-or-invalid-comment';
  if (writing) return 'uncertain-write';
  if (e.code === 'ENOTFOUND' || e.code === 'EAI_AGAIN' || e.code === 'ENETUNREACH' || e.code === 'ECONNREFUSED' || e.code === 'ECONNRESET' || e.code === 'ETIMEDOUT') return 'offline';
  return 'unavailable';
}

function lineFailure(error: unknown): LineFailureCode {
  if (typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 'DIFF_TRUNCATED') return 'diff-truncated';
  return failure(error);
}

function positive(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function normalize(raw: ApiComment, kind: Comment['kind']): Comment {
  if (!raw || !positive(raw.id) || typeof raw.body !== 'string' ||
    typeof raw.created_at !== 'string' || typeof raw.updated_at !== 'string' ||
    typeof raw.html_url !== 'string' || (raw.user !== null && typeof raw.user?.login !== 'string')) {
    throw new Error('invalid response');
  }
  const path = typeof raw.path === 'string' && raw.path.length > 0 ? raw.path : null;
  const line = positive(raw.line) ? raw.line : null;
  const startLine = positive(raw.start_line) ? raw.start_line : null;
  const position = positive(raw.position) ? raw.position : null;
  const side = raw.side === 'LEFT' || raw.side === 'RIGHT' ? raw.side : null;
  const startSide = raw.start_side === 'LEFT' || raw.start_side === 'RIGHT' ? raw.start_side : null;
  const originalLine = positive(raw.original_line) ? raw.original_line : null;
  const originalStartLine = positive(raw.original_start_line) ? raw.original_start_line : null;
  const originalPosition = positive(raw.original_position) ? raw.original_position : null;
  // Diff positions and outdated coordinates cannot establish an exact source line.
  const exact = path && line && side && raw.position !== null && typeof raw.commit_id === 'string' &&
    SHA.test(raw.commit_id) && (!startLine || (startLine <= line && startSide === side));
  const state = exact ? 'anchored' : path && (line || position || originalLine || originalPosition) ? 'approximate' : 'unanchored';
  return {
    kind, id: raw.id, body: raw.body, author: raw.user?.login ?? null,
    createdAt: raw.created_at, updatedAt: raw.updated_at, url: raw.html_url,
    inReplyToId: positive(raw.in_reply_to_id) ? raw.in_reply_to_id : null,
    anchor: {
      state, path, line, startLine, side, startSide, position, originalLine,
      originalStartLine, originalPosition,
      commitId: typeof raw.commit_id === 'string' ? raw.commit_id : null,
      originalCommitId: typeof raw.original_commit_id === 'string' ? raw.original_commit_id : null,
    },
  };
}

export class GitHubService<Session> {
  private readonly resolutions = new WeakMap<LineCommentResolution, ResolutionState>();
  constructor(
    private readonly remotes: RemoteDiscovery,
    private readonly auth: Authentication<Session>,
    private readonly api: GitHubApi<Session>,
  ) {}

  /** Resolve a destination for display before confirming a write; does not authenticate. */
  async discoverTarget(): Promise<{ target: GitHubTarget } | { error: FailureCode }> {
    let remotes: readonly string[];
    try { remotes = await this.remotes.listRemotes(); } catch { return { error: 'discovery-failed' }; }
    if (!Array.isArray(remotes)) return { error: 'discovery-failed' };
    if (!remotes.length) return { error: 'missing-remote' };
    const targets = new Map<string, GitHubTarget>();
    for (const remote of remotes) {
      const target = typeof remote === 'string' ? remoteTarget(remote) : null;
      if (target) targets.set(`${target.owner.toLowerCase()}/${target.repo.toLowerCase()}`, target);
    }
    if (!targets.size) return { error: 'unsupported-remote' };
    // Unknown remotes must not silently resolve to a different repository.
    if (targets.size !== 1 || remotes.some(remote => typeof remote !== 'string' || !remoteTarget(remote))) return { error: 'ambiguous-remote' };
    return { target: [...targets.values()][0] };
  }

  private async context(purpose: 'read' | 'write', expected?: GitHubTarget): Promise<
    | { target: GitHubTarget; session: Session }
    | { error: FailureCode }
  > {
    const resolved = await this.discoverTarget();
    if ('error' in resolved) return resolved;
    const target = resolved.target;
    if (expected && (expected.host !== target.host || expected.owner.toLowerCase() !== target.owner.toLowerCase() ||
      expected.repo.toLowerCase() !== target.repo.toLowerCase())) return { error: 'invalid-request' };
    let auth: Awaited<ReturnType<Authentication<Session>['getSession']>>;
    try { auth = await this.auth.getSession(purpose); } catch { return { error: 'authentication-denied' }; }
    if (!auth || auth.status !== 'ok') return { error: auth?.status === 'canceled' ? 'authentication-canceled' : 'authentication-denied' };
    return { target, session: auth.session };
  }

  private async pages<Raw, Item>(load: (page: number) => Promise<Page<Raw>>, normalizeItem: (raw: Raw) => Item, key: (item: Item) => number): Promise<
    | { status: 'complete'; items: Item[] }
    | { status: 'partial' | 'error'; items: Item[]; error: FailureCode }
  > {
    const items: Item[] = [];
    const ids = new Set<number>();
    let page = 1;
    const fail = (error: FailureCode) => ({ status: items.length ? 'partial' as const : 'error' as const, items, error });
    for (let count = 0; count < MAX_PAGES; count++) {
      let result: Page<Raw>;
      try { result = await load(page); } catch (error) { return fail(failure(error)); }
      if (!result || !Array.isArray(result.items) || result.items.length > PER_PAGE ||
        (result.nextPage !== null && (!positive(result.nextPage) || result.nextPage !== page + 1))) return fail('invalid-response');
      try {
        for (const raw of result.items) {
          const item = normalizeItem(raw);
          const id = key(item);
          if (!ids.has(id)) { ids.add(id); items.push(item); }
        }
      } catch { return fail('invalid-response'); }
      if (result.nextPage === null) return { status: 'complete', items };
      page = result.nextPage;
    }
    return fail('pagination-limit');
  }

  private async commentPages(target: GitHubTarget, kind: Comment['kind'], load: (page: number) => Promise<Page<ApiComment>>): Promise<ReadResult> {
    const result = await this.pages(load, raw => normalize(raw, kind), item => item.id);
    if (result.status === 'complete') return { status: 'complete', target, comments: result.items };
    if (result.status === 'partial') return { status: 'partial', target, comments: result.items, error: result.error };
    return { status: 'error', comments: result.items, error: result.error };
  }

  async readCommitComments(sha: string): Promise<ReadResult> {
    if (typeof sha !== 'string' || !SHA.test(sha)) return { status: 'error', comments: [], error: 'invalid-request' };
    const ctx = await this.context('read');
    if ('error' in ctx) return { status: 'error', comments: [], error: ctx.error };
    return this.commentPages(ctx.target, 'commit', page => this.api.listCommitComments(ctx.session, ctx.target, sha, page, PER_PAGE));
  }

  /** GitHub associates commits with PRs according to its default-branch policy. */
  async discoverPullRequestsForCommit(sha: string): Promise<PullRequestDiscoveryResult> {
    if (typeof sha !== 'string' || !SHA.test(sha)) return { status: 'error', pullRequests: [], error: 'invalid-request' };
    const ctx = await this.context('read');
    if ('error' in ctx) return { status: 'error', pullRequests: [], error: ctx.error };
    const result = await this.pages(
      page => this.api.listPullRequestsForCommit(ctx.session, ctx.target, sha, page, PER_PAGE),
      (raw): PullRequest => {
        if (!raw || !positive(raw.number) || typeof raw.title !== 'string' || typeof raw.html_url !== 'string' ||
          (raw.state !== 'open' && raw.state !== 'closed') ||
          typeof raw.base?.repo?.full_name !== 'string' ||
          raw.base.repo.full_name.toLowerCase() !== `${ctx.target.owner}/${ctx.target.repo}`.toLowerCase()) {
          throw new Error('invalid response');
        }
        return { number: raw.number, title: raw.title, url: raw.html_url, state: raw.state };
      }, item => item.number,
    );
    if (result.status === 'complete') return { status: 'complete', target: ctx.target, pullRequests: result.items };
    if (result.status === 'partial') return { status: 'partial', target: ctx.target, pullRequests: result.items, error: result.error };
    return { status: 'error', pullRequests: result.items, error: result.error };
  }

  /** Reads a verified PR's review comments; these are not necessarily on a selected commit. */
  async readPullRequestReviewComments(number: number): Promise<ReadResult> {
    if (!positive(number)) return { status: 'error', comments: [], error: 'invalid-request' };
    const ctx = await this.context('read');
    if ('error' in ctx) return { status: 'error', comments: [], error: ctx.error };
    try {
      const pr = await this.api.getPullRequest(ctx.session, ctx.target, number);
      if (!pr || pr.number !== number || typeof pr.base?.repo?.full_name !== 'string' ||
        pr.base.repo.full_name.toLowerCase() !== `${ctx.target.owner}/${ctx.target.repo}`.toLowerCase()) {
        return { status: 'error', comments: [], error: 'invalid-response' };
      }
    } catch (error) { return { status: 'error', comments: [], error: failure(error) }; }
    return this.commentPages(ctx.target, 'pull-request-review', page => this.api.listPullRequestReviewComments(ctx.session, ctx.target, number, page, PER_PAGE));
  }

  /** Resolve a line in the selected commit's new-side file; this performs no writes. */
  async resolveCommitLine(request: { readonly target: GitHubTarget; readonly sha: string; readonly path: string; readonly line: number }): Promise<ResolveLineResult> {
    if (!request || !request.target || request.target.host !== 'github.com' ||
      typeof request.target.owner !== 'string' || typeof request.target.repo !== 'string' ||
      !NAME.test(request.target.owner) || !REPO.test(request.target.repo) ||
      typeof request.sha !== 'string' || !SHA.test(request.sha) || typeof request.path !== 'string' ||
      !request.path || request.path.length > 1024 || !positive(request.line)) return { status: 'error', error: 'invalid-request' };
    const target = { ...request.target };
    const { sha, path, line } = request;
    const ctx = await this.context('read', target);
    if ('error' in ctx) return { status: 'error', error: ctx.error };
    let commit: CommitDiff;
    try { commit = await this.api.getCommitDiff(ctx.session, ctx.target, sha); }
    catch (error) { return { status: 'error', error: lineFailure(error) }; }
    const result = resolveDiffPosition(commit, sha, path, line);
    if ('error' in result) return { status: 'error', error: result.error };
    const resolution = Object.freeze({ target: Object.freeze({ ...ctx.target }), sha, path, line, position: result.position });
    const fingerprint = createHash('sha256').update(JSON.stringify(commit)).digest('hex');
    this.resolutions.set(resolution, { fingerprint, used: false });
    return { status: 'resolved', resolution };
  }

  /** Confirm the exact resolution and body shown to the user. Handles are single-use, even on failure. */
  async postCommitLineComment(request: { readonly confirmed: boolean; readonly resolution: LineCommentResolution; readonly body: string }): Promise<LinePostResult> {
    if (!request || request.confirmed !== true || !request.resolution || typeof request.body !== 'string' ||
      !request.body.trim() || Buffer.byteLength(request.body, 'utf8') > MAX_COMMENT_BYTES) {
      return { status: 'error', error: 'invalid-request' };
    }
    const resolution = request.resolution;
    const state = this.resolutions.get(resolution);
    if (!state) return { status: 'error', error: 'invalid-request' };
    if (state.used) return { status: 'error', error: 'resolution-used' };
    state.used = true;
    const { sha, path, line, position, target } = resolution;
    const body = request.body;
    const ctx = await this.context('write', target);
    if ('error' in ctx) return { status: 'error', error: ctx.error };
    let commit: CommitDiff;
    try { commit = await this.api.getCommitDiff(ctx.session, ctx.target, sha); }
    catch (error) { return { status: 'error', error: lineFailure(error) }; }
    const checked = resolveDiffPosition(commit, sha, path, line);
    if ('error' in checked) return { status: 'error', error: checked.error };
    if (checked.position !== position || createHash('sha256').update(JSON.stringify(commit)).digest('hex') !== state.fingerprint) {
      return { status: 'error', error: 'diff-changed' };
    }
    const current = await this.discoverTarget();
    if ('error' in current) return { status: 'error', error: current.error };
    if (current.target.owner.toLowerCase() !== target.owner.toLowerCase() ||
      current.target.repo.toLowerCase() !== target.repo.toLowerCase()) return { status: 'error', error: 'invalid-request' };
    try {
      const response = await this.api.createCommitComment(ctx.session, ctx.target, sha, body, { path, position });
      if (!response || !positive(response.id)) return { status: 'error', error: 'uncertain-write' };
      return { status: 'posted', target: ctx.target, id: response.id };
    } catch (error) { return { status: 'error', error: failure(error, true) }; }
  }

  /** Call only after showing the exact target, body and anchor and receiving confirmation. */
  async postCommitComment(request: PostCommitComment): Promise<PostResult> {
    if (!request || request.confirmed !== true || !request.target || request.target.host !== 'github.com' ||
      typeof request.target.owner !== 'string' || typeof request.target.repo !== 'string' ||
      !NAME.test(request.target.owner) || !REPO.test(request.target.repo) ||
      typeof request.sha !== 'string' || !SHA.test(request.sha) ||
      typeof request.body !== 'string' || !request.body.trim() || Buffer.byteLength(request.body, 'utf8') > MAX_COMMENT_BYTES ||
      request.anchor !== undefined) {
      return { status: 'error', error: 'invalid-request' };
    }
    const { sha, body } = request;
    const target = { ...request.target };
    const ctx = await this.context('write', target);
    if ('error' in ctx) return { status: 'error', error: ctx.error };
    try {
      const response = await this.api.createCommitComment(ctx.session, ctx.target, sha, body);
      if (!response || !positive(response.id)) return { status: 'error', error: 'uncertain-write' };
      return { status: 'posted', target: ctx.target, id: response.id };
    } catch (error) { return { status: 'error', error: failure(error, true) }; }
  }
}
