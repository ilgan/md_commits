import test from 'node:test';
import assert from 'node:assert/strict';
import { CommitDiff, resolveDiffPosition } from '../../src/github/commitDiff';
import { GitHubApi, GitHubService, GitHubTarget } from '../../src/github/githubService';

const sha = 'a'.repeat(40);
const target: GitHubTarget = { host: 'github.com', owner: 'Example', repo: 'Project' };
const diff = [
  'diff --git a/doc.md b/doc.md', 'index 1111111..2222222 100644',
  '--- a/doc.md', '+++ b/doc.md',
  '@@ -10,3 +10,4 @@ section', ' before', '-old', '+new', '+extra', ' after',
  '@@ -30,2 +31,2 @@ another', ' context', '-old2', '+new2', '',
].join('\n');
const commit = (): CommitDiff => ({
  sha, parents: ['b'.repeat(40)],
  files: [{ filename: 'doc.md', status: 'modified', additions: 3, deletions: 2 }],
  diff,
});

function harness(getDiff: () => Promise<CommitDiff> = async () => commit(), remotes = async () => ['git@github.com:Example/Project.git']) {
  const posts: unknown[] = [];
  const calls: string[] = [];
  const api: GitHubApi<string> = {
    listCommitComments: async () => ({ items: [], nextPage: null }),
    getPullRequest: async () => ({ number: 1, base: { repo: { full_name: 'Example/Project' } } }),
    listPullRequestReviewComments: async () => ({ items: [], nextPage: null }),
    listPullRequestsForCommit: async () => ({ items: [], nextPage: null }),
    getCommitDiff: async () => { calls.push('diff'); return getDiff(); },
    createCommitComment: async (_s, t, revision, body, anchor) => { posts.push({ t, revision, body, anchor }); return { id: 8 }; },
  };
  const service = new GitHubService({ listRemotes: remotes }, {
    getSession: async purpose => { calls.push(`auth:${purpose}`); return { status: 'ok', session: 'secret' }; },
  }, api);
  return { service, calls, posts };
}
const request = { target, sha, path: 'doc.md', line: 32 };

test('resolves new-side source lines using GitHub diff positions across hunks', () => {
  for (const [line, position] of [[10, 1], [11, 3], [12, 4], [13, 5], [31, 7], [32, 9]]) {
    assert.deepEqual(resolveDiffPosition(commit(), sha, 'doc.md', line), { position });
  }
  assert.deepEqual(resolveDiffPosition(commit(), sha, 'doc.md', 14), { error: 'line-not-in-diff' });
});

test('resets positions for each file and checks that every metadata file appears', () => {
  const second = ['diff --git a/other.md b/other.md', '--- a/other.md', '+++ b/other.md',
    '@@ -4 +4 @@', '-old', '+new', ''].join('\n');
  const multiple = {
    ...commit(), files: [...commit().files, { filename: 'other.md', status: 'modified', additions: 1, deletions: 1 }],
    diff: diff + second,
  };
  assert.deepEqual(resolveDiffPosition(multiple, sha, 'other.md', 4), { position: 2 });
  assert.deepEqual(resolveDiffPosition(multiple, sha, 'doc.md', 32), { position: 9 });
});

test('resolves renamed paths, rejects deleted, missing, binary and ambiguous files', () => {
  const renamed: CommitDiff = {
    sha, parents: ['b'.repeat(40)],
    files: [{ filename: 'new.md', previous_filename: 'old.md', status: 'renamed', additions: 1, deletions: 1 }],
    diff: ['diff --git a/old.md b/new.md', 'similarity index 75%', 'rename from old.md', 'rename to new.md',
      '--- a/old.md', '+++ b/new.md', '@@ -1 +1 @@', '-old', '+new', ''].join('\n'),
  };
  assert.deepEqual(resolveDiffPosition(renamed, sha, 'new.md', 1), { position: 2 });
  assert.deepEqual(resolveDiffPosition(renamed, sha, 'old.md', 1), { error: 'diff-missing' });
  assert.deepEqual(resolveDiffPosition({ ...renamed, files: [{ filename: 'old.md', status: 'removed', additions: 0, deletions: 1 }] }, sha, 'old.md', 1), { error: 'diff-missing' });
  assert.deepEqual(resolveDiffPosition({ ...commit(), files: [commit().files[0], commit().files[0]] }, sha, 'doc.md', 10), { error: 'diff-ambiguous' });
  assert.deepEqual(resolveDiffPosition({
    sha, parents: [], files: [{ filename: 'doc.md', status: 'modified', additions: 0, deletions: 0 }],
    diff: 'diff --git a/doc.md b/doc.md\nBinary files a/doc.md and b/doc.md differ\n',
  }, sha, 'doc.md', 1), { error: 'diff-binary' });
});

test('fails closed on truncated, merge, mismatched and unsupported diffs', () => {
  assert.deepEqual(resolveDiffPosition({ ...commit(), parents: ['b'.repeat(40), 'c'.repeat(40)] }, sha, 'doc.md', 10), { error: 'diff-merge-unsupported' });
  assert.deepEqual(resolveDiffPosition({ ...commit(), sha: 'b'.repeat(40) }, sha, 'doc.md', 10), { error: 'diff-truncated' });
  assert.deepEqual(resolveDiffPosition({ ...commit(), diff: diff.slice(0, -5) }, sha, 'doc.md', 10), { error: 'diff-truncated' });
  assert.deepEqual(resolveDiffPosition({ ...commit(), diff: diff.replace('+new2\n', '') }, sha, 'doc.md', 10), { error: 'diff-truncated' });
  assert.deepEqual(resolveDiffPosition({ ...commit(), files: [{ ...commit().files[0], additions: 4 }] }, sha, 'doc.md', 10), { error: 'diff-truncated' });
  assert.deepEqual(resolveDiffPosition({ ...commit(), files: [...commit().files, { filename: 'other.md', status: 'added', additions: 1, deletions: 0 }] }, sha, 'doc.md', 10), { error: 'diff-truncated' });
  assert.deepEqual(resolveDiffPosition({ ...commit(), diff: diff.replace('+new2\n', '+new2\n\\ No newline at end of file\n') }, sha, 'doc.md', 10), { error: 'diff-unsupported' });
  assert.deepEqual(resolveDiffPosition(commit(), sha, 'a b.md', 10), { error: 'diff-unsupported' });
});

test('only a genuine single-use resolution can post after fresh diff and target checks', async () => {
  const h = harness();
  const result = await h.service.resolveCommitLine(request);
  assert.equal(result.status, 'resolved');
  if (result.status !== 'resolved') return;
  assert.equal(result.resolution.position, 9);
  assert.deepEqual(h.posts, []);
  assert.deepEqual(await h.service.postCommitLineComment({ confirmed: false, resolution: result.resolution, body: 'hello' }), { status: 'error', error: 'invalid-request' });
  assert.deepEqual(await h.service.postCommitLineComment({ confirmed: true, resolution: { ...result.resolution }, body: 'hello' }), { status: 'error', error: 'invalid-request' });
  assert.deepEqual(await h.service.postCommitComment({ confirmed: true, target, sha, body: 'hello', anchor: { path: 'doc.md', position: 9 } }), { status: 'error', error: 'invalid-request' });
  assert.deepEqual(await h.service.postCommitLineComment({ confirmed: true, resolution: result.resolution, body: 'hello' }), { status: 'posted', target, id: 8 });
  assert.deepEqual(h.posts, [{ t: target, revision: sha, body: 'hello', anchor: { path: 'doc.md', position: 9 } }]);
  assert.deepEqual(await h.service.postCommitLineComment({ confirmed: true, resolution: result.resolution, body: 'hello' }), { status: 'error', error: 'resolution-used' });
  assert.deepEqual(h.calls, ['auth:read', 'diff', 'auth:write', 'diff']);
});

test('rejects changed diffs, destination races, oversized bodies and provider errors without posting', async () => {
  let fetches = 0;
  const changed = harness(async () => ++fetches === 1 ? commit() : { ...commit(), diff: diff.replace(' before', ' changed') });
  const resolved = await changed.service.resolveCommitLine(request);
  assert.equal(resolved.status, 'resolved');
  if (resolved.status !== 'resolved') return;
  assert.deepEqual(await changed.service.postCommitLineComment({ confirmed: true, resolution: resolved.resolution, body: 'x'.repeat(65537) }), { status: 'error', error: 'invalid-request' });
  assert.deepEqual(await changed.service.postCommitLineComment({ confirmed: true, resolution: resolved.resolution, body: 'hello' }), { status: 'error', error: 'diff-changed' });
  assert.deepEqual(changed.posts, []);
  let discovery = 0;
  const racing = harness(async () => commit(), async () => ++discovery < 3 ? ['https://github.com/Example/Project'] : ['https://github.com/Example/Other']);
  const first = await racing.service.resolveCommitLine(request);
  if (first.status !== 'resolved') throw new Error('expected resolution');
  assert.deepEqual(await racing.service.postCommitLineComment({ confirmed: true, resolution: first.resolution, body: 'hello' }), { status: 'error', error: 'invalid-request' });
  assert.deepEqual(racing.posts, []);
  const offline = harness(async () => { throw { code: 'ENOTFOUND', message: 'secret' }; });
  assert.deepEqual(await offline.service.resolveCommitLine(request), { status: 'error', error: 'offline' });
  assert.deepEqual(offline.posts, []);
});

test('never retries an uncertain line write, including concurrent confirmations', async () => {
  let posts = 0;
  const api: GitHubApi<string> = {
    listCommitComments: async () => ({ items: [], nextPage: null }),
    getPullRequest: async () => ({ number: 1, base: { repo: { full_name: 'Example/Project' } } }),
    listPullRequestReviewComments: async () => ({ items: [], nextPage: null }),
    listPullRequestsForCommit: async () => ({ items: [], nextPage: null }),
    getCommitDiff: async () => commit(),
    createCommitComment: async () => { posts++; throw { code: 'ETIMEDOUT' }; },
  };
  const service = new GitHubService({ listRemotes: async () => ['git@github.com:Example/Project.git'] },
    { getSession: async () => ({ status: 'ok', session: 'secret' }) }, api);
  const resolved = await service.resolveCommitLine(request);
  if (resolved.status !== 'resolved') throw new Error('expected resolution');
  const write = { confirmed: true, resolution: resolved.resolution, body: 'hello' };
  const [first, second] = await Promise.all([service.postCommitLineComment(write), service.postCommitLineComment(write)]);
  assert.deepEqual(first, { status: 'error', error: 'uncertain-write' });
  assert.deepEqual(second, { status: 'error', error: 'resolution-used' });
  assert.equal(posts, 1);
});
