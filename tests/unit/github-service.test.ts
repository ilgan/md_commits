import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ApiComment, Authentication, GitHubApi, GitHubService, GitHubTarget, Page,
  RemoteDiscovery,
} from '../../src/github/githubService';

const sha = 'a'.repeat(40);
const target: GitHubTarget = { host: 'github.com', owner: 'Example', repo: 'Project' };
const comment = (id: number, extra: Partial<ApiComment> = {}): ApiComment => ({
  id, body: `comment ${id}`, user: { login: 'author' },
  created_at: '2026-01-01', updated_at: '2026-01-02',
  html_url: `https://github.com/Example/Project/comments/${id}`,
  ...extra,
});
const page = (items: ApiComment[], nextPage: number | null = null): Page<ApiComment> => ({ items, nextPage });

function harness(overrides: {
  remotes?: RemoteDiscovery;
  auth?: Authentication<string>;
  api?: Partial<GitHubApi<string>>;
} = {}) {
  const calls: string[] = [];
  const remotes: RemoteDiscovery = overrides.remotes ?? { listRemotes: async () => ['git@github.com:Example/Project.git'] };
  const auth: Authentication<string> = overrides.auth ?? {
    getSession: async purpose => { calls.push(`auth:${purpose}`); return { status: 'ok', session: 'secret-token' }; },
  };
  const api: GitHubApi<string> = {
    listCommitComments: async (_s, _t, _sha, n) => { calls.push(`commit:${n}`); return page([]); },
    getPullRequest: async (_s, _t, n) => { calls.push(`pr:${n}`); return { number: n, base: { repo: { full_name: 'example/project' } } }; },
    listPullRequestReviewComments: async (_s, _t, _n, p) => { calls.push(`review:${p}`); return page([]); },
    listPullRequestsForCommit: async () => ({ items: [], nextPage: null }),
    getCommitDiff: async () => ({ sha, parents: [], files: [], diff: '' }),
    createCommitComment: async () => { calls.push('post'); return { id: 8 }; },
    ...overrides.api,
  };
  return { service: new GitHubService(remotes, auth, api), calls };
}

test('discovers only unambiguous github.com remotes before authentication', async () => {
  for (const [remotes, expected] of [
    [[], 'missing-remote'],
    [['https://example.com/o/r'], 'unsupported-remote'],
    [['https://token@github.com/o/r'], 'unsupported-remote'],
    [['https://github.com.evil.test/o/r'], 'unsupported-remote'],
    [['https://github.com:444/o/r'], 'unsupported-remote'],
    [['https://github.com/o/r', 'git@github.com:o/other.git'], 'ambiguous-remote'],
    [['https://github.com/o/r', 'https://other.example/o/r'], 'ambiguous-remote'],
  ] as const) {
    const h = harness({ remotes: { listRemotes: async () => remotes } });
    assert.deepEqual(await h.service.readCommitComments(sha), { status: 'error', comments: [], error: expected });
    assert.deepEqual(h.calls, []);
  }
  const h = harness({ remotes: { listRemotes: async () => ['https://github.com/Example/Project.git', 'ssh://git@github.com/example/project'] } });
  assert.equal((await h.service.readCommitComments(sha)).status, 'complete');
  assert.deepEqual(h.calls, ['auth:read', 'commit:1']);
});

test('authentication cancellation, denial and discovery failures are explicit and sanitized', async () => {
  for (const status of ['canceled', 'denied'] as const) {
    const h = harness({ auth: { getSession: async () => ({ status }) } });
    assert.deepEqual(await h.service.readCommitComments(sha), {
      status: 'error', comments: [], error: `authentication-${status}`,
    });
    assert.deepEqual(h.calls, []);
  }
  const h = harness({ remotes: { listRemotes: async () => { throw new Error('secret-token'); } } });
  assert.deepEqual(await h.service.discoverTarget(), { error: 'discovery-failed' });
});

test('paginates, deduplicates, preserves original metadata and classifies anchors conservatively', async () => {
  const calls: number[] = [];
  const h = harness({ api: { listCommitComments: async (_s, _t, _sha, n, perPage) => {
    calls.push(n);
    assert.equal(perPage, 100);
    return n === 1 ? page([
      comment(1, { path: 'doc.md', line: 12, side: 'RIGHT', commit_id: sha, original_line: 10, original_commit_id: 'b'.repeat(40) }),
      comment(2, { path: 'old.md', position: null, original_position: 3, original_line: 7 }),
    ], 2) : page([
      comment(2), comment(3, { path: 'doc.md', line: 4, side: 'RIGHT', start_line: 2, start_side: 'LEFT', commit_id: sha }),
      comment(4, { path: null }),
    ]);
  } } });
  const result = await h.service.readCommitComments(sha);
  assert.equal(result.status, 'complete');
  if (result.status !== 'complete') return;
  assert.deepEqual(calls, [1, 2]);
  assert.deepEqual(result.comments.map(c => c.id), [1, 2, 3, 4]);
  assert.deepEqual(result.comments.map(c => c.anchor.state), ['anchored', 'approximate', 'approximate', 'unanchored']);
  assert.equal(result.comments[0].anchor.originalLine, 10);
  assert.equal(result.comments[0].anchor.originalCommitId, 'b'.repeat(40));
  assert.equal(result.comments[1].anchor.originalPosition, 3);
  assert.ok(!JSON.stringify(result).includes('secret-token'));
});

test('returns partial results on later errors and rejects malformed pagination', async () => {
  for (const [error, expected] of [
    [{ status: 403 }, 'permission-denied'],
    [{ status: 403, code: 'RATE_LIMITED' }, 'rate-limited'],
    [{ code: 'ENOTFOUND' }, 'offline'],
    [{ status: 500 }, 'unavailable'],
  ] as const) {
    const h = harness({ api: { listCommitComments: async (_s, _t, _sha, n) => {
      if (n === 1) return page([comment(1)], 2);
      throw error;
    } } });
    const result = await h.service.readCommitComments(sha);
    assert.equal(result.status, 'partial');
    assert.equal('error' in result && result.error, expected);
    assert.equal(result.comments.length, 1);
  }
  const h = harness({ api: { listCommitComments: async () => page([comment(1)], 1) } });
  assert.deepEqual(await h.service.readCommitComments(sha), { status: 'error', comments: [], error: 'invalid-response' });
  const skipped = harness({ api: { listCommitComments: async () => page([comment(1)], 3) } });
  assert.deepEqual(await skipped.service.readCommitComments(sha), { status: 'error', comments: [], error: 'invalid-response' });
  const malformed = harness({ api: { listCommitComments: async (_s, _t, _sha, n) =>
    n === 1 ? page([comment(1)], 2) : page([comment(2), { ...comment(3), body: undefined } as unknown as ApiComment]) } });
  const result = await malformed.service.readCommitComments(sha);
  assert.equal(result.status, 'partial');
  assert.deepEqual(result.comments.map(c => c.id), [1, 2]);
  assert.equal('error' in result && result.error, 'invalid-response');
});

test('bounds endless pagination and never presents it as complete', async () => {
  let count = 0;
  const h = harness({ api: { listCommitComments: async (_s, _t, _sha, n) => {
    count++;
    return page([comment(n)], n + 1);
  } } });
  const result = await h.service.readCommitComments(sha);
  assert.equal(count, 100);
  assert.equal(result.status, 'partial');
  assert.equal('error' in result && result.error, 'pagination-limit');
  assert.equal(result.comments.length, 100);
});

test('review comments require a real matching PR, and preserve review/reply context', async () => {
  const calls: string[] = [];
  const h = harness({ api: {
    getPullRequest: async (_s, _t, n) => { calls.push('pr'); return { number: n, base: { repo: { full_name: 'Example/Project' } } }; },
    listPullRequestReviewComments: async (_s, _t, n, p) => {
      calls.push(`review:${n}:${p}`);
      return p === 1 ? page([comment(1, { in_reply_to_id: 9 })], 2) : page([comment(2)]);
    },
  } });
  assert.equal((await h.service.readPullRequestReviewComments(0)).status, 'error');
  const result = await h.service.readPullRequestReviewComments(42);
  assert.equal(result.status, 'complete');
  assert.deepEqual(calls, ['pr', 'review:42:1', 'review:42:2']);
  assert.equal(result.comments[0].kind, 'pull-request-review');
  assert.equal(result.comments[0].inReplyToId, 9);
  const bad = harness({ api: { getPullRequest: async () => ({ number: 42, base: { repo: { full_name: 'other/repo' } } }) } });
  assert.deepEqual(await bad.service.readPullRequestReviewComments(42), { status: 'error', comments: [], error: 'invalid-response' });
  assert.deepEqual(bad.calls, ['auth:read']);
});

test('posts commit-wide comments only for an explicitly confirmed matching target', async () => {
  const requests: unknown[] = [];
  const h = harness({ api: { createCommitComment: async (s, t, revision, body, anchor) => {
    requests.push({ s, t, revision, body, anchor }); return { id: 99 };
  } } });
  const input = { confirmed: true, target, sha, body: 'Hello' };
  assert.deepEqual(await h.service.discoverTarget(), { target });
  assert.deepEqual(h.calls, []);
  assert.deepEqual(await h.service.postCommitComment({ ...input, confirmed: false }), { status: 'error', error: 'invalid-request' });
  assert.deepEqual(await h.service.postCommitComment({ ...input, target: { ...target, repo: 'other' } }), { status: 'error', error: 'invalid-request' });
  assert.deepEqual(await h.service.postCommitComment({ ...input, anchor: { path: 'doc.md', position: 5 } }), { status: 'error', error: 'invalid-request' });
  assert.deepEqual(await h.service.postCommitComment({ ...input, body: ' ' }), { status: 'error', error: 'invalid-request' });
  assert.deepEqual(h.calls, []);
  const result = await h.service.postCommitComment(input);
  assert.deepEqual(result, { status: 'posted', target, id: 99 });
  assert.deepEqual(h.calls, ['auth:write']);
  assert.deepEqual(requests, [{ s: 'secret-token', t: target, revision: sha, body: 'Hello', anchor: undefined }]);
  assert.ok(!JSON.stringify(result).includes('secret-token'));
});

test('does not retry or report success for rejected or uncertain writes', async () => {
  for (const [failure, expected] of [
    [{ status: 403 }, 'permission-denied'],
    [{ status: 422 }, 'stale-anchor-or-invalid-comment'],
    [{ status: 429 }, 'rate-limited'],
    [{ code: 'ETIMEDOUT', message: 'secret-token' }, 'uncertain-write'],
    [{ status: 500 }, 'uncertain-write'],
  ] as const) {
    let count = 0;
    const h = harness({ api: { createCommitComment: async () => { count++; throw failure; } } });
    const result = await h.service.postCommitComment({ confirmed: true, target, sha, body: 'body' });
    assert.deepEqual(result, { status: 'error', error: expected });
    assert.equal(count, 1);
    assert.ok(!JSON.stringify(result).includes('secret-token'));
  }
  let count = 0;
  const h = harness({ api: { createCommitComment: async () => { count++; return { id: 0 }; } } });
  assert.deepEqual(await h.service.postCommitComment({ confirmed: true, target, sha, body: 'body' }), { status: 'error', error: 'uncertain-write' });
  assert.equal(count, 1);
});

test('rejects a changed destination and snapshots the confirmed write before awaiting discovery', async () => {
  let release: ((remotes: readonly string[]) => void) | undefined;
  const pending = new Promise<readonly string[]>(resolve => { release = resolve; });
  let observed: unknown;
  const h = harness({
    remotes: { listRemotes: () => pending },
    api: { createCommitComment: async (_s, t, revision, body, anchor) => {
      observed = { t, revision, body, anchor }; return { id: 1 };
    } },
  });
  const input = { confirmed: true, target: { ...target }, sha, body: 'original' };
  const result = h.service.postCommitComment(input);
  input.body = 'changed';
  input.target.repo = 'changed';
  release?.(['https://github.com/Example/Project']);
  assert.equal((await result).status, 'posted');
  assert.deepEqual(observed, { t: target, revision: sha, body: 'original', anchor: undefined });

  const changed = harness({ remotes: { listRemotes: async () => ['https://github.com/Example/Other'] } });
  assert.deepEqual(await changed.service.postCommitComment({ confirmed: true, target, sha, body: 'body' }), { status: 'error', error: 'invalid-request' });
  assert.deepEqual(changed.calls, []);
});
