import {
  ApiComment, ApiPullRequest, Authentication, CommitCommentAnchor, GitHubApi,
  GitHubService, GitHubTarget, Page, RemoteDiscovery, RepositoryAccess,
} from './githubService';
import { CommitDiff, CommitDiffFile } from './commitDiff';

type Purpose = 'read' | 'write';
export interface VSCodeAuthentication {
  getSession(provider: string, scopes: readonly string[], options: { readonly silent?: boolean; readonly createIfNone?: boolean }):
    PromiseLike<{ readonly accessToken: string } | undefined>;
}

declare const sessionBrand: unique symbol;
/** Opaque handle: credentials are retained privately, not in this object. */
export interface VSCodeGitHubSession { readonly [sessionBrand]: true }
const tokens = new WeakMap<VSCodeGitHubSession, string>();

export class VSCodeGitHubAuthentication implements Authentication<VSCodeGitHubSession> {
  constructor(private readonly authentication: VSCodeAuthentication, private readonly access: RepositoryAccess = 'public') {}

  private scopes(purpose: Purpose): readonly string[] {
    // Classic OAuth has no read-only private-repository scope.
    return this.access === 'private' ? ['repo'] : purpose === 'write' ? ['public_repo'] : [];
  }

  /** Call only in response to an explicit sign-in/authorization action. Returns no session or token. */
  async authorize(purpose: Purpose): Promise<{ status: 'ok' | 'canceled' | 'denied' }> {
    try {
      const session = await this.authentication.getSession('github', this.scopes(purpose), { createIfNone: true });
      return { status: session?.accessToken ? 'ok' : 'canceled' };
    } catch (error) {
      const e = error as { name?: unknown; code?: unknown } | null;
      return { status: e?.name === 'CancellationError' || e?.name === 'Canceled' || e?.code === 'CANCELED' ? 'canceled' : 'denied' };
    }
  }

  /** Service operations only look up existing sessions and never prompt. */
  async getSession(purpose: Purpose): Promise<{ status: 'ok'; session: VSCodeGitHubSession } | { status: 'denied' }> {
    try {
      const session = await this.authentication.getSession('github', this.scopes(purpose), { silent: true });
      if (!session?.accessToken) return { status: 'denied' };
      const handle = Object.freeze({}) as VSCodeGitHubSession;
      tokens.set(handle, session.accessToken);
      return { status: 'ok', session: handle };
    } catch { return { status: 'denied' }; }
  }
}

export interface RestResponse {
  readonly status: number;
  readonly data: unknown;
  readonly headers: Readonly<Record<string, string | number | undefined>>;
}
type Params = Readonly<Record<string, string | number>>;
/** An injected client is trusted to target GitHub, protect credentials and never retry writes. */
export interface GitHubRestClient {
  listCommitComments(params: Params): Promise<RestResponse>;
  getPullRequest(params: Params): Promise<RestResponse>;
  listReviewComments(params: Params): Promise<RestResponse>;
  listPullRequestsForCommit(params: Params): Promise<RestResponse>;
  getCommit(params: Params): Promise<RestResponse>;
  getCommitDiff(params: Params): Promise<RestResponse>;
  createCommitComment(params: Params): Promise<RestResponse>;
}
export type GitHubRestClientFactory = (token: string) => Promise<GitHubRestClient>;

const MAX_COMMIT_BYTES = 4 * 1024 * 1024;
async function boundCommitResponse(response: Response, requireUtf8: boolean): Promise<Response> {
  const length = response.headers.get('content-length');
  if (length && /^\d+$/.test(length) && Number(length) > MAX_COMMIT_BYTES) throw { code: 'DIFF_TRUNCATED' };
  if (!response.body) return response;
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const part = await reader.read();
    if (part.done) break;
    total += part.value.byteLength;
    if (total > MAX_COMMIT_BYTES) {
      await reader.cancel().catch(() => undefined);
      throw { code: 'DIFF_TRUNCATED' };
    }
    chunks.push(part.value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  if (requireUtf8) {
    try { new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { throw invalidResponse(); }
  }
  return new Response(bytes, { status: response.status, statusText: response.statusText, headers: response.headers });
}

/** Default Octokit transport rejects redirects so neither credentials nor write bodies leave api.github.com. */
export async function createOctokitClient(token: string, transport: typeof fetch = globalThis.fetch): Promise<GitHubRestClient> {
  const { Octokit } = await import('@octokit/rest');
  const safeFetch: typeof fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' || input instanceof URL ? input.toString() : input.url);
    if (url.protocol !== 'https:' || url.host !== 'api.github.com' || url.username || url.password) {
      throw new Error('Untrusted GitHub API endpoint');
    }
    const response = await transport(input, { ...init, redirect: 'error' });
    if (response.redirected) throw new Error('Redirected GitHub API request');
    return /^\/repos\/[^/]+\/[^/]+\/commits\/[a-f\d]{40}$/i.test(url.pathname) && (init?.method ?? 'GET') === 'GET'
      ? boundCommitResponse(response, new Headers(init?.headers).get('accept') === 'application/vnd.github.diff') : response;
  };
  const octokit = new Octokit({
    auth: token,
    baseUrl: 'https://api.github.com',
    request: { fetch: safeFetch },
    log: { debug() {}, info() {}, warn() {}, error() {} },
  });
  return {
    listCommitComments: p => octokit.rest.repos.listCommentsForCommit(p as Parameters<typeof octokit.rest.repos.listCommentsForCommit>[0]),
    getPullRequest: p => octokit.rest.pulls.get(p as Parameters<typeof octokit.rest.pulls.get>[0]),
    listReviewComments: p => octokit.rest.pulls.listReviewComments(p as Parameters<typeof octokit.rest.pulls.listReviewComments>[0]),
    listPullRequestsForCommit: p => octokit.rest.repos.listPullRequestsAssociatedWithCommit(p as Parameters<typeof octokit.rest.repos.listPullRequestsAssociatedWithCommit>[0]),
    getCommit: p => octokit.rest.repos.getCommit(p as Parameters<typeof octokit.rest.repos.getCommit>[0]),
    getCommitDiff: p => octokit.rest.repos.getCommit({ ...p, headers: { accept: 'application/vnd.github.diff' } } as Parameters<typeof octokit.rest.repos.getCommit>[0]),
    createCommitComment: p => octokit.rest.repos.createCommitComment(p as Parameters<typeof octokit.rest.repos.createCommitComment>[0]),
  };
}

const invalidResponse = () => ({ code: 'INVALID_RESPONSE' });
const validNumber = (n: number) => Number.isSafeInteger(n) && n > 0;
const validSha = (s: string) => typeof s === 'string' && /^[a-f\d]{40}$/i.test(s);
function validateTarget(target: GitHubTarget): void {
  if (!target || target.host !== 'github.com' || typeof target.owner !== 'string' || typeof target.repo !== 'string' ||
    !/^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i.test(target.owner) ||
    !/^[a-z\d._-]+$/i.test(target.repo) || target.repo === '.' || target.repo === '..') throw invalidResponse();
}

/** Parse Link metadata only; never request a URL from a response. */
function nextPage(link: string | number | undefined, targetPath: string, page: number, perPage: number): number | null {
  if (link === undefined) return null;
  if (typeof link !== 'string' || !link.trim()) throw invalidResponse();
  let next: number | null = null;
  const seen = new Set<string>();
  for (const part of link.split(',')) {
    const match = /^\s*<([^>]+)>\s*;\s*rel="(next|prev|first|last)"\s*$/.exec(part);
    if (!match || seen.has(match[2])) throw invalidResponse();
    seen.add(match[2]);
    let url: URL;
    try { url = new URL(match[1]); } catch { throw invalidResponse(); }
    if (url.protocol !== 'https:' || url.host !== 'api.github.com' || url.username || url.password || url.hash ||
      url.pathname.toLowerCase() !== targetPath.toLowerCase() || [...url.searchParams.keys()].some(k => k !== 'page' && k !== 'per_page') ||
      url.searchParams.getAll('page').length !== 1 || url.searchParams.getAll('per_page').length > 1 ||
      (url.searchParams.has('per_page') && url.searchParams.get('per_page') !== String(perPage))) throw invalidResponse();
    const rawPage = url.searchParams.get('page');
    if (!rawPage || !/^[1-9]\d*$/.test(rawPage) || !validNumber(Number(rawPage))) throw invalidResponse();
    if (match[2] === 'next') {
      if (Number(rawPage) !== page + 1) throw invalidResponse();
      next = page + 1;
    }
  }
  if (seen.has('last') && !seen.has('next')) throw invalidResponse();
  return next;
}

function mapError(error: unknown): { status?: number; code?: string } {
  const e = typeof error === 'object' && error !== null ? error as {
    status?: unknown; code?: unknown; cause?: { code?: unknown };
    response?: { headers?: Record<string, unknown> };
  } : {};
  const status = typeof e.status === 'number' ? e.status : undefined;
  const headers = e.response?.headers;
  const knownCodes = new Set(['INVALID_RESPONSE', 'DIFF_TRUNCATED', 'ENOTFOUND', 'EAI_AGAIN', 'ENETUNREACH', 'ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT']);
  const originalCode = typeof e.code === 'string' && knownCodes.has(e.code) ? e.code : e.cause?.code;
  const code = status === 403 && (headers?.['x-ratelimit-remaining'] === '0' || headers?.['retry-after'] !== undefined)
    ? 'RATE_LIMITED' : typeof originalCode === 'string' && knownCodes.has(originalCode) ? originalCode : undefined;
  return { status, code };
}

export class OctokitGitHubApi implements GitHubApi<VSCodeGitHubSession> {
  constructor(private readonly clientFactory: GitHubRestClientFactory = createOctokitClient) {}

  private async client(session: VSCodeGitHubSession, target: GitHubTarget): Promise<GitHubRestClient> {
    validateTarget(target);
    const token = tokens.get(session);
    if (!token) throw { status: 401 };
    return this.clientFactory(token);
  }

  private async request<T>(operation: () => Promise<T>): Promise<T> {
    try { return await operation(); } catch (error) { throw mapError(error); }
  }

  private async paged<T>(session: VSCodeGitHubSession, target: GitHubTarget, page: number, perPage: number, path: string,
    run: (client: GitHubRestClient, params: Params) => Promise<RestResponse>, extra: Params): Promise<Page<T>> {
    if (!validNumber(page) || !validNumber(perPage) || perPage > 100) throw invalidResponse();
    return this.request(async () => {
      const client = await this.client(session, target);
      const response = await run(client, { owner: target.owner, repo: target.repo, ...extra, page, per_page: perPage });
      if (!response || response.status !== 200 || !Array.isArray(response.data) || !response.headers) throw invalidResponse();
      return { items: response.data as T[], nextPage: nextPage(response.headers.link, path, page, perPage) };
    });
  }

  listCommitComments(session: VSCodeGitHubSession, target: GitHubTarget, sha: string, page: number, perPage: number): Promise<Page<ApiComment>> {
    if (!validSha(sha)) throw invalidResponse();
    return this.paged(session, target, page, perPage, `/repos/${target.owner}/${target.repo}/commits/${sha}/comments`,
      (client, params) => client.listCommitComments(params), { commit_sha: sha });
  }

  listPullRequestsForCommit(session: VSCodeGitHubSession, target: GitHubTarget, sha: string, page: number, perPage: number): Promise<Page<ApiPullRequest>> {
    if (!validSha(sha)) throw invalidResponse();
    return this.paged(session, target, page, perPage, `/repos/${target.owner}/${target.repo}/commits/${sha}/pulls`,
      (client, params) => client.listPullRequestsForCommit(params), { commit_sha: sha });
  }

  listPullRequestReviewComments(session: VSCodeGitHubSession, target: GitHubTarget, number: number, page: number, perPage: number): Promise<Page<ApiComment>> {
    if (!validNumber(number)) throw invalidResponse();
    return this.paged(session, target, page, perPage, `/repos/${target.owner}/${target.repo}/pulls/${number}/comments`,
      (client, params) => client.listReviewComments(params), { pull_number: number });
  }

  async getPullRequest(session: VSCodeGitHubSession, target: GitHubTarget, number: number): Promise<{ number: number; base: { repo: { full_name: string } | null } }> {
    if (!validNumber(number)) throw invalidResponse();
    return this.request(async () => {
      const client = await this.client(session, target);
      const response = await client.getPullRequest({ owner: target.owner, repo: target.repo, pull_number: number });
      if (!response || response.status !== 200 || !response.data || typeof response.data !== 'object') throw invalidResponse();
      return response.data as { number: number; base: { repo: { full_name: string } | null } };
    });
  }

  async getCommitDiff(session: VSCodeGitHubSession, target: GitHubTarget, sha: string): Promise<CommitDiff> {
    if (!validSha(sha)) throw invalidResponse();
    return this.request(async () => {
      const client = await this.client(session, target);
      const files: CommitDiffFile[] = [];
      let parents: string[] | undefined;
      const path = `/repos/${target.owner}/${target.repo}/commits/${sha}`;
      for (let page = 1; page <= 30; page++) {
        const response = await client.getCommit({ owner: target.owner, repo: target.repo, ref: sha, page, per_page: 100 });
        if (!response || response.status !== 200 || !response.headers || !response.data || typeof response.data !== 'object') throw invalidResponse();
        const data = response.data as { sha?: unknown; parents?: unknown; files?: unknown };
        if (typeof data.sha !== 'string' || data.sha.toLowerCase() !== sha.toLowerCase() ||
          !Array.isArray(data.parents) || !Array.isArray(data.files)) throw invalidResponse();
        const currentParents: string[] = [];
        for (const parent of data.parents) {
          if (!parent || typeof parent.sha !== 'string' || !validSha(parent.sha)) throw invalidResponse();
          currentParents.push(parent.sha);
        }
        if (parents && JSON.stringify(parents) !== JSON.stringify(currentParents)) throw invalidResponse();
        parents = currentParents;
        if (parents.length > 1) return { sha, parents, files: [], diff: '' };
        if (data.files.length > 100) throw invalidResponse();
        for (const raw of data.files) {
          if (!raw || typeof raw.filename !== 'string' || raw.filename.length > 1024 ||
            typeof raw.status !== 'string' || raw.status.length > 32 ||
            !Number.isSafeInteger(raw.additions) || raw.additions < 0 ||
            !Number.isSafeInteger(raw.deletions) || raw.deletions < 0 ||
            (raw.previous_filename !== undefined && (typeof raw.previous_filename !== 'string' || raw.previous_filename.length > 1024))) throw invalidResponse();
          files.push({ filename: raw.filename, status: raw.status, additions: raw.additions, deletions: raw.deletions,
            ...(raw.previous_filename === undefined ? {} : { previous_filename: raw.previous_filename }) });
        }
        const next = nextPage(response.headers.link, path, page, 100);
        if (files.length >= 3000 || (page === 30 && next !== null)) throw { code: 'DIFF_TRUNCATED' };
        if (next === null) break;
      }
      const raw = await client.getCommitDiff({ owner: target.owner, repo: target.repo, ref: sha });
      if (!raw || raw.status !== 200 || !raw.headers || raw.headers.link !== undefined) throw invalidResponse();
      let diff: string;
      if (typeof raw.data === 'string') diff = raw.data;
      else if (raw.data instanceof ArrayBuffer) {
        try { diff = new TextDecoder('utf-8', { fatal: true }).decode(raw.data); } catch { throw invalidResponse(); }
      } else throw invalidResponse();
      if (Buffer.byteLength(diff, 'utf8') > MAX_COMMIT_BYTES) throw { code: 'DIFF_TRUNCATED' };
      return { sha, parents: parents ?? [], files, diff };
    });
  }

  async createCommitComment(session: VSCodeGitHubSession, target: GitHubTarget, sha: string, body: string, anchor?: CommitCommentAnchor): Promise<{ id: number }> {
    if (!validSha(sha) || typeof body !== 'string' || !body.trim() || Buffer.byteLength(body, 'utf8') > 64 * 1024 ||
      (anchor && (typeof anchor.path !== 'string' || !anchor.path || anchor.path.length > 1024 || anchor.path.includes('\0') || !validNumber(anchor.position)))) throw invalidResponse();
    return this.request(async () => {
      const client = await this.client(session, target);
      const response = await client.createCommitComment({ owner: target.owner, repo: target.repo, commit_sha: sha, body,
        ...(anchor ? { path: anchor.path, position: anchor.position } : {}) });
      if (!response || response.status !== 201 || !response.data || typeof response.data !== 'object') throw invalidResponse();
      return response.data as { id: number };
    });
  }
}

/** Wire the real VS Code provider and Octokit; remotes must come from the selected local repository. */
export async function createVSCodeGitHubService(remotes: RemoteDiscovery, access: RepositoryAccess = 'public'): Promise<{
  service: GitHubService<VSCodeGitHubSession>;
  authentication: VSCodeGitHubAuthentication;
}> {
  const vscode = await import('vscode');
  const authentication = new VSCodeGitHubAuthentication({
    getSession: (provider, scopes, options) => vscode.authentication.getSession(provider, scopes, options),
  }, access);
  return { service: new GitHubService(remotes, authentication, new OctokitGitHubApi()), authentication };
}
