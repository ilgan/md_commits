import test from 'node:test';
import assert from 'node:assert/strict';
import { GitHubService, GitHubTarget } from '../../src/github/githubService';
import {
  createOctokitClient, GitHubRestClient, OctokitGitHubApi, RestResponse,
  VSCodeGitHubAuthentication,
} from '../../src/github/vscodeGitHub';

const sha = 'a'.repeat(40);
const target: GitHubTarget = { host: 'github.com', owner: 'Example', repo: 'Project' };
const root = `https://api.github.com/repos/Example/Project/commits/${sha}`;
const pr = (number: number) => ({
  number, title: `PR ${number}`, html_url: `https://github.com/Example/Project/pull/${number}`,
  state: 'open', base: { repo: { full_name: 'Example/Project' } },
});
const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json', ...headers } });

function harness(transport: typeof fetch) {
  const authCalls: { provider: string; scopes: readonly string[]; options: unknown }[] = [];
  const authentication = new VSCodeGitHubAuthentication({
    getSession: async (provider, scopes, options) => {
      authCalls.push({ provider, scopes, options });
      return { accessToken: 'secret-token' };
    },
  });
  const api = new OctokitGitHubApi(token => createOctokitClient(token, transport));
  const service = new GitHubService({ listRemotes: async () => ['https://github.com/Example/Project.git'] }, authentication, api);
  return { authentication, service, authCalls };
}

test('authorization is explicit, scopes depend on purpose, and sessions contain no token', async () => {
  const calls: { scopes: readonly string[]; options: unknown }[] = [];
  const provider = {
    getSession: async (_provider: string, scopes: readonly string[], options: { silent?: boolean; createIfNone?: boolean }) => {
      calls.push({ scopes, options }); return { accessToken: 'secret-token' };
    },
  };
  const auth = new VSCodeGitHubAuthentication(provider);
  const silent = await auth.getSession('read');
  assert.equal(silent.status, 'ok');
  assert.ok(!JSON.stringify(silent).includes('secret-token'));
  assert.deepEqual(calls, [{ scopes: [], options: { silent: true } }]);
  assert.deepEqual(await auth.authorize('write'), { status: 'ok' });
  assert.deepEqual(calls[1], { scopes: ['public_repo'], options: { createIfNone: true } });
  const privateAuth = new VSCodeGitHubAuthentication(provider, 'private');
  await privateAuth.getSession('read');
  await privateAuth.authorize('write');
  assert.deepEqual(calls.slice(2), [
    { scopes: ['repo'], options: { silent: true } },
    { scopes: ['repo'], options: { createIfNone: true } },
  ]);
  const canceled = new VSCodeGitHubAuthentication({ getSession: async () => { throw { name: 'CancellationError', message: 'secret-token' }; } });
  assert.deepEqual(await canceled.authorize('read'), { status: 'canceled' });
  assert.deepEqual(await canceled.getSession('read'), { status: 'denied' });
  const missing = new VSCodeGitHubAuthentication({ getSession: async () => undefined });
  assert.deepEqual(await missing.authorize('read'), { status: 'canceled' });
  assert.deepEqual(await missing.getSession('read'), { status: 'denied' });
});

test('Octokit discovers associated PRs through trusted, paginated REST requests', async () => {
  const urls: string[] = [];
  const h = harness(async (input, init) => {
    const url = new URL(String(input));
    urls.push(url.href);
    assert.equal(init?.redirect, 'error');
    assert.equal(new Headers(init?.headers).get('authorization'), 'token secret-token');
    if (url.searchParams.get('page') === '1') {
      return json([pr(1)], 200, { link: `<${root}/pulls?per_page=100&page=2>; rel="next", <${root}/pulls?per_page=100&page=2>; rel="last"` });
    }
    return json([pr(2), pr(1)]);
  });
  const result = await h.service.discoverPullRequestsForCommit(sha);
  assert.equal(result.status, 'complete');
  assert.deepEqual(result.pullRequests.map(item => item.number), [1, 2]);
  assert.equal(urls.length, 2);
  assert.deepEqual(urls.map(url => new URL(url).pathname), [`/repos/Example/Project/commits/${sha}/pulls`, `/repos/Example/Project/commits/${sha}/pulls`]);
  assert.deepEqual(h.authCalls, [{ provider: 'github', scopes: [], options: { silent: true } }]);
  assert.ok(!JSON.stringify(result).includes('secret-token'));
});

test('rejects forged, skipped and malformed pagination links without following them', async () => {
  for (const link of [
    `<https://evil.example/repos/Example/Project/commits/${sha}/pulls?page=2>; rel="next"`,
    `<${root}/comments?page=2>; rel="next"`,
    `<${root}/pulls?page=3>; rel="next"`,
    `<${root}/pulls?page=2&page=3>; rel="next"`,
    `<${root}/pulls?page=2&per_page=50>; rel="next"`,
    `<${root}/pulls?page=2>; rel="last"`,
    'garbage',
  ]) {
    let requests = 0;
    const h = harness(async () => { requests++; return json([pr(1)], 200, { link }); });
    assert.deepEqual(await h.service.discoverPullRequestsForCommit(sha), { status: 'error', pullRequests: [], error: 'invalid-response' });
    assert.equal(requests, 1);
  }
});

test('reports partial PR discovery, invalid data and permission/rate failures accurately', async () => {
  let requests = 0;
  const h = harness(async () => {
    requests++;
    return requests === 1
      ? json([pr(1)], 200, { link: `<${root}/pulls?page=2>; rel="next"` })
      : json({ message: 'secret-token' }, 403, { 'x-ratelimit-remaining': '0' });
  });
  const result = await h.service.discoverPullRequestsForCommit(sha);
  assert.equal(result.status, 'partial');
  assert.equal('error' in result && result.error, 'rate-limited');
  assert.equal(result.pullRequests.length, 1);
  assert.ok(!JSON.stringify(result).includes('secret-token'));
  const invalid = harness(async () => json([{ ...pr(2), base: { repo: { full_name: 'wrong/repo' } } }]));
  assert.deepEqual(await invalid.service.discoverPullRequestsForCommit(sha), { status: 'error', pullRequests: [], error: 'invalid-response' });
  const forbidden = harness(async () => json({ message: 'denied' }, 403));
  assert.equal((await forbidden.service.discoverPullRequestsForCommit(sha)).status, 'error');
  assert.deepEqual(await forbidden.service.discoverPullRequestsForCommit('not-a-sha'), { status: 'error', pullRequests: [], error: 'invalid-request' });
});

test('Octokit reads commit and verified PR review comments through the correct endpoints', async () => {
  const paths: string[] = [];
  const h = harness(async input => {
    const path = new URL(String(input)).pathname;
    paths.push(path);
    if (path.endsWith('/pulls/7')) return json({ number: 7, base: { repo: { full_name: 'example/project' } } });
    return json([{
      id: 1, body: 'hello', user: { login: 'author' }, created_at: 'date', updated_at: 'date',
      html_url: 'https://github.com/Example/Project/comment/1', path: 'doc.md', original_line: 4,
    }]);
  });
  assert.equal((await h.service.readCommitComments(sha)).status, 'complete');
  assert.equal((await h.service.readPullRequestReviewComments(7)).status, 'complete');
  assert.deepEqual(paths, [
    `/repos/Example/Project/commits/${sha}/comments`,
    '/repos/Example/Project/pulls/7',
    '/repos/Example/Project/pulls/7/comments',
  ]);
});

test('explicit commit-wide write sends one POST, and uncertain failure is not retried', async () => {
  let requests = 0;
  const h = harness(async (input, init) => {
    requests++;
    assert.equal(new URL(String(input)).pathname, `/repos/Example/Project/commits/${sha}/comments`);
    assert.equal(init?.method, 'POST');
    assert.equal(init?.redirect, 'error');
    assert.deepEqual(JSON.parse(String(init?.body)), { body: 'hello' });
    return json({ id: 12 }, 201);
  });
  const input = { target, sha, body: 'hello', confirmed: true };
  assert.equal((await h.service.postCommitComment({ ...input, confirmed: false })).status, 'error');
  assert.equal(requests, 0);
  assert.deepEqual(await h.service.postCommitComment(input), { status: 'posted', target, id: 12 });
  assert.equal(requests, 1);
  assert.deepEqual(h.authCalls[0].scopes, ['public_repo']);
  const failing = harness(async () => { requests++; throw new Error('secret-token'); });
  const result = await failing.service.postCommitComment(input);
  assert.deepEqual(result, { status: 'error', error: 'uncertain-write' });
  assert.equal(requests, 2);
});

test('client validation prevents requests to unsupported targets and does not leak errors', async () => {
  let calls = 0;
  const response: RestResponse = { status: 200, data: [], headers: {} };
  const client: GitHubRestClient = {
    listCommitComments: async () => { calls++; return response; },
    getPullRequest: async () => response, listReviewComments: async () => response,
    listPullRequestsForCommit: async () => response, getCommit: async () => response,
    getCommitDiff: async () => response, createCommitComment: async () => response,
  };
  const auth = new VSCodeGitHubAuthentication({ getSession: async () => ({ accessToken: 'secret-token' }) });
  const session = await auth.getSession('read');
  assert.equal(session.status, 'ok');
  if (session.status !== 'ok') return;
  const api = new OctokitGitHubApi(async () => client);
  await assert.rejects(api.listCommitComments(session.session, { ...target, owner: '../evil' }, sha, 1, 100),
    (error: unknown) => JSON.stringify(error) === '{"code":"INVALID_RESPONSE"}');
  assert.equal(calls, 0);
  const failingApi = new OctokitGitHubApi(async () => ({
    ...client,
    listCommitComments: async () => { throw { code: 'secret-token', message: 'secret-token' }; },
  }));
  await assert.rejects(failingApi.listCommitComments(session.session, target, sha, 1, 100),
    (error: unknown) => !JSON.stringify(error).includes('secret-token'));
});

test('a missing session cannot prompt during read or confirmed write', async () => {
  const optionsSeen: unknown[] = [];
  const auth = new VSCodeGitHubAuthentication({
    getSession: async (_provider, _scopes, options) => { optionsSeen.push(options); return undefined; },
  });
  let calls = 0;
  const api = new OctokitGitHubApi(async () => { calls++; throw new Error('unexpected'); });
  const service = new GitHubService({ listRemotes: async () => ['git@github.com:Example/Project.git'] }, auth, api);
  assert.deepEqual(await service.discoverPullRequestsForCommit(sha), { status: 'error', pullRequests: [], error: 'authentication-denied' });
  assert.deepEqual(await service.postCommitComment({ confirmed: true, target, sha, body: 'hello' }), { status: 'error', error: 'authentication-denied' });
  assert.deepEqual(optionsSeen, [{ silent: true }, { silent: true }]);
  assert.equal(calls, 0);
});

test('resolves and posts a line using GitHub commit metadata and raw diff', async () => {
  const rawDiff = ['diff --git a/doc.md b/doc.md', '--- a/doc.md', '+++ b/doc.md',
    '@@ -4,2 +4,2 @@', ' context', '-old', '+new', ''].join('\n');
  const requests: string[] = [];
  const h = harness(async (input, init) => {
    const url = new URL(String(input));
    const accept = new Headers(init?.headers).get('accept');
    requests.push(`${init?.method}:${accept}`);
    assert.equal(url.host, 'api.github.com');
    assert.equal(init?.redirect, 'error');
    if (init?.method === 'POST') {
      assert.deepEqual(JSON.parse(String(init.body)), { body: 'line comment', path: 'doc.md', position: 3 });
      return json({ id: 33 }, 201);
    }
    if (accept === 'application/vnd.github.diff') {
      return new Response(rawDiff, { status: 200, headers: { 'content-type': 'text/plain; charset=utf-8' } });
    }
    assert.equal(url.searchParams.get('per_page'), '100');
    return json({ sha, parents: [{ sha: 'b'.repeat(40) }], files: [{ filename: 'doc.md', status: 'modified', additions: 1, deletions: 1 }] });
  });
  const resolved = await h.service.resolveCommitLine({ target, sha, path: 'doc.md', line: 5 });
  assert.equal(resolved.status, 'resolved');
  if (resolved.status !== 'resolved') return;
  assert.equal(resolved.resolution.position, 3);
  assert.equal(requests.length, 2);
  assert.deepEqual(await h.service.postCommitLineComment({ confirmed: true, resolution: resolved.resolution, body: 'line comment' }), { status: 'posted', target, id: 33 });
  assert.equal(requests.length, 5);
  assert.deepEqual(h.authCalls.map(call => call.options), [{ silent: true }, { silent: true }]);
});

test('rejects oversized metadata before parsing and never posts', async () => {
  let count = 0;
  const h = harness(async () => {
    count++;
    return new Response('{}', { status: 200, headers: { 'content-type': 'application/json', 'content-length': '4194305' } });
  });
  assert.deepEqual(await h.service.resolveCommitLine({ target, sha, path: 'doc.md', line: 1 }), { status: 'error', error: 'diff-truncated' });
  assert.equal(count, 1);
});

test('paginates commit metadata and rejects malformed or oversized diff responses', async () => {
  const auth = new VSCodeGitHubAuthentication({ getSession: async () => ({ accessToken: 'secret-token' }) });
  const session = await auth.getSession('read');
  if (session.status !== 'ok') throw new Error('expected session');
  let count = 0;
  const api = new OctokitGitHubApi(token => createOctokitClient(token, async (input, init) => {
    count++;
    const url = new URL(String(input));
    if (new Headers(init?.headers).get('accept') === 'application/vnd.github.diff') {
      return new Response('diff --git a/a b/a\n', { headers: { 'content-type': 'text/plain' } });
    }
    return json({
      sha, parents: [{ sha: 'b'.repeat(40) }],
      files: url.searchParams.get('page') === '1' ? [{ filename: 'a', status: 'modified', additions: 0, deletions: 0 }] : [],
    }, 200, url.searchParams.get('page') === '1'
      ? { link: `<https://api.github.com/repos/Example/Project/commits/${sha}?per_page=100&page=2>; rel="next"` } : {});
  }));
  const result = await api.getCommitDiff(session.session, target, sha);
  assert.equal(result.files.length, 1);
  assert.equal(count, 3);

  const h = harness(async (_input, init) => {
    if (new Headers(init?.headers).get('accept') === 'application/vnd.github.diff') {
      return new Response(new Uint8Array([0xff]), { headers: { 'content-type': 'text/plain' } });
    }
    return json({ sha, parents: [], files: [{ filename: 'doc.md', status: 'modified', additions: 1, deletions: 0 }] });
  });
  assert.deepEqual(await h.service.resolveCommitLine({ target, sha, path: 'doc.md', line: 1 }), { status: 'error', error: 'invalid-response' });
  const large = harness(async () => new Response(new Uint8Array(4 * 1024 * 1024 + 1), { headers: { 'content-type': 'application/json' } }));
  assert.deepEqual(await large.service.resolveCommitLine({ target, sha, path: 'doc.md', line: 1 }), { status: 'error', error: 'diff-truncated' });
});
