import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { GitService, GitServiceError } from '../../src/git/gitService';
import { TestRepository } from '../fixtures/git/repository';

async function fixture(fn: (repo: TestRepository, service: GitService) => Promise<void>): Promise<void> {
  const repo = new TestRepository();
  try { await fn(repo, await GitService.open(repo.root)); } finally { repo.dispose(); }
}

function code(expected: string): (error: unknown) => boolean {
  return error => error instanceof GitServiceError && error.code === expected;
}

test('history follows renames and reads historical paths, including deletion and boundaries', async () => {
  await fixture(async (repo, service) => {
    repo.write('old name.md', 'original\n');
    const first = repo.commit('initial');
    repo.git('mv', 'old name.md', 'new ;name.md');
    const renamed = repo.commit('rename');
    repo.write('new ;name.md', 'original\nsecond\n');
    const modified = repo.commit('edit');
    repo.git('rm', 'new ;name.md');
    const deleted = repo.commit('delete');
    const history = await service.getFileHistory('new ;name.md');
    assert.deepEqual(history.entries.map(e => [e.revision, e.path]), [
      [deleted, 'new ;name.md'], [modified, 'new ;name.md'], [renamed, 'new ;name.md'], [first, 'old name.md'],
    ]);
    assert.equal((await service.readBlob(first, 'old name.md')).toString(), 'original\n');
    await assert.rejects(service.readBlob(deleted, 'new ;name.md'), code('missing-blob'));
    assert.equal((await service.getFileHistory('new ;name.md', 2)).hasMore, true);
    assert.equal((await service.getFileHistory('untracked.md')).entries.length, 0);
    await assert.rejects(service.readBlob(first, '../outside'), code('invalid-argument'));
    await assert.rejects(service.readBlob('HEAD', 'old name.md'), code('invalid-argument'));
  });
});

test('literal unusual file names are not interpreted as pathspecs or shell commands', async () => {
  await fixture(async (repo, service) => {
    const file = '-[glob] & name.md';
    repo.write(file, 'literal');
    const rev = repo.commit('literal');
    assert.equal((await service.getFileHistory(file)).entries[0].revision, rev);
    assert.equal((await service.readBlob(rev, file)).toString(), 'literal');
  });
});

test('lists configured remote URLs without requiring a configured remote', async () => {
  await fixture(async (repo, service) => {
    assert.deepEqual(await service.listRemoteUrls(), []);
    repo.git('remote', 'add', 'origin', 'https://github.com/example/project.git');
    repo.git('remote', 'add', 'upstream', 'git@github.com:example/upstream.git');
    assert.deepEqual(await service.listRemoteUrls(), [
      'https://github.com/example/project.git',
      'git@github.com:example/upstream.git',
    ]);
  });
});

test('history is restricted to the current branch and detached HEAD is explicit', async () => {
  await fixture(async (repo, service) => {
    repo.write('doc.md', 'root\n');
    const root = repo.commit('root');
    const main = repo.git('symbolic-ref', '--short', 'HEAD');
    repo.git('checkout', '--quiet', '-b', 'sibling');
    repo.write('doc.md', 'sibling\n');
    const sibling = repo.commit('sibling commit');
    repo.git('checkout', '--quiet', main);
    repo.write('doc.md', 'main\n');
    const current = repo.commit('main commit\n\nBody Ω');

    const history = await service.getFileHistory('doc.md');
    assert.deepEqual(history.entries.map((entry) => entry.revision), [current, root]);
    assert.equal(history.entries.some((entry) => entry.revision === sibling), false);
    assert.equal(history.entries[0].message, 'main commit\n\nBody Ω');
    assert.deepEqual(await service.getCurrentBranchState(), {
      branch: main,
      head: current,
    });

    repo.git('checkout', '--quiet', '--detach', current);
    await assert.rejects(service.getFileHistory('doc.md'), code('unsafe-state'));
    await assert.rejects(service.getCurrentBranchState(), code('unsafe-state'));
  });
});

test('missing Git, invalid repository and cancellation are distinct', async () => {
  await fixture(async (repo, service) => {
    await assert.rejects(GitService.open(repo.root, { gitExecutable: 'git-does-not-exist-73' }), code('missing-git'));
    repo.git('init', '--bare', '--quiet', 'bare.git');
    await assert.rejects(GitService.open(path.join(repo.root, 'bare.git')), code('not-repository'));
    const controller = new AbortController();
    controller.abort();
    await assert.rejects(service.getFileHistory('a.md', 3, controller.signal), code('cancelled'));
  });
});

test('confirmation commits only staged content, preserving later unstaged edits and untracked files', async () => {
  await fixture(async (repo, service) => {
    repo.write('a.md', 'base\n');
    repo.commit('initial');
    repo.write('a.md', 'staged\n');
    repo.git('add', 'a.md');
    repo.write('a.md', 'unstaged\n');
    repo.write('untracked.md', 'untouched');
    const preview = await service.prepareCommit('confirmed message', false);
    assert.deepEqual(preview.changes.map(c => c.path), ['a.md']);
    const result = await service.commitPrepared(preview.token, true, false);
    assert.equal(result.revision, repo.git('rev-parse', 'HEAD'));
    assert.equal(repo.git('show', 'HEAD:a.md'), 'staged');
    assert.equal(readFileSync(path.join(repo.root, 'a.md'), 'utf8'), 'unstaged\n');
    assert.equal(readFileSync(path.join(repo.root, 'untracked.md'), 'utf8'), 'untouched');
    assert.equal(repo.git('diff', '--cached', '--name-only'), '');
  });
});

test('commit rejects changed index, unsaved buffers, empty message and cancellation', async () => {
  await fixture(async (repo, service) => {
    repo.write('a', 'base'); repo.commit('initial');
    repo.write('a', 'one'); repo.git('add', 'a');
    await assert.rejects(service.prepareCommit(' ', false), code('invalid-argument'));
    await assert.rejects(service.prepareCommit('message', true), code('unsafe-state'));
    const cancelled = await service.prepareCommit('message', false);
    await assert.rejects(service.commitPrepared(cancelled.token, false, false), code('unsafe-state'));
    const unsaved = await service.prepareCommit('message', false);
    await assert.rejects(service.commitPrepared(unsaved.token, true, true), code('unsafe-state'));
    const stale = await service.prepareCommit('message', false);
    repo.write('a', 'two'); repo.git('add', 'a');
    await assert.rejects(service.commitPrepared(stale.token, true, false), code('stale'));
    assert.equal(repo.git('log', '-1', '--format=%s'), 'initial');
  });
});

test('active hooks are refused, signing failures surface and preserve the index', async () => {
  await fixture(async (repo, service) => {
    repo.write('a', 'base'); repo.commit('initial');
    repo.write('a', 'staged'); repo.git('add', 'a');
    const hooks = path.join(repo.root, '.fixture-hooks');
    mkdirSync(hooks);
    writeFileSync(path.join(hooks, 'pre-commit'), 'exit 1\n');
    await assert.rejects(service.prepareCommit('message', false), code('unsafe-state'));
    // Test signing separately, without running a hook.
    repo.git('config', 'core.hooksPath', '.no-hooks');
    repo.git('config', 'commit.gpgsign', 'true');
    repo.git('config', 'gpg.program', 'nonexistent-signing-program');
    const prepared = await service.prepareCommit('message', false);
    await assert.rejects(service.commitPrepared(prepared.token, true, false));
    assert.equal(repo.git('show', 'HEAD:a'), 'base');
    assert.equal(repo.git('diff', '--cached', '--name-only'), 'a');
  });
});

test('unborn history and staged initial commit work without silently adding files', async () => {
  await fixture(async (repo, service) => {
    assert.deepEqual(await service.getFileHistory('a'), { entries: [], hasMore: false });
    repo.write('a', 'initial'); repo.git('add', 'a');
    repo.write('other', 'untracked');
    const preview = await service.prepareCommit('initial commit', false);
    assert.equal(preview.head, null);
    const commit = await service.commitPrepared(preview.token, true, false);
    assert.equal(repo.git('show', `${commit.revision}:a`), 'initial');
    assert.equal(repo.git('ls-tree', '--name-only', 'HEAD'), 'a');
  });
});

test('locked index and changed HEAD fail before committing', async () => {
  await fixture(async (repo, service) => {
    repo.write('a', 'base'); repo.commit('initial');
    repo.write('a', 'staged'); repo.git('add', 'a');
    const preview = await service.prepareCommit('candidate', false);
    const lockPath = path.join(repo.root, '.git', 'index.lock');
    writeFileSync(lockPath, 'owned by another Git process');
    await assert.rejects(service.commitPrepared(preview.token, true, false), code('stale'));
    assert.equal(readFileSync(lockPath, 'utf8'), 'owned by another Git process');
    // The test owns this lock and removes it before running another Git command.
    const fs = await import('node:fs/promises');
    await fs.unlink(lockPath);
    const next = await service.prepareCommit('candidate', false);
    repo.git('commit', '--quiet', '-m', 'external');
    await assert.rejects(service.commitPrepared(next.token, true, false), code('stale'));
    assert.equal(repo.git('log', '-1', '--format=%s'), 'external');
  });
});

test('rename preview shows both names and first-parent history skips unrelated merge changes', async () => {
  await fixture(async (repo, service) => {
    repo.write('old.md', 'text\n');
    const first = repo.commit('first');
    const branch = repo.git('symbolic-ref', '--short', 'HEAD');
    repo.git('checkout', '--quiet', '-b', 'side');
    repo.write('side.md', 'side');
    repo.commit('side');
    repo.git('checkout', '--quiet', branch);
    repo.git('mv', 'old.md', 'renamed.md');
    const preview = await service.prepareCommit('rename', false);
    assert.deepEqual(preview.changes, [{ status: 'R100', previousPath: 'old.md', path: 'renamed.md' }]);
    const renamed = (await service.commitPrepared(preview.token, true, false)).revision;
    repo.git('merge', '--quiet', '--no-ff', 'side', '-m', 'merge');
    const history = await service.getFileHistory('renamed.md');
    assert.deepEqual(history.entries.map(entry => [entry.revision, entry.path]),
      [[renamed, 'renamed.md'], [first, 'old.md']]);
  });
});
