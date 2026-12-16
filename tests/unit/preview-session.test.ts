import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { GitService } from '../../src/git/gitService';
import { changedLineView } from '../../src/preview/session';
import type {
  Comment,
  GitHubTarget,
  LineCommentResolution,
  LinePostResult,
  PullRequestDiscoveryResult,
  ReadResult,
  ResolveLineResult,
  RepositoryAccess,
} from '../../src/github/githubService';
import {
  PreviewSessionController,
  type PreviewGitHubAuthentication,
  type PreviewGitHubFactory,
  type PreviewGitHubService,
} from '../../src/preview/session';
import { TestRepository } from '../fixtures/git/repository';

const target: GitHubTarget = {
  host: 'github.com',
  owner: 'Example',
  repo: 'Project',
};

function makeSession(
  repo: TestRepository,
  workingText: string,
  githubFactory?: PreviewGitHubFactory,
  sidecarDirectory?: string,
): Promise<PreviewSessionController> {
  return GitService.open(repo.root).then(
    (git) =>
      new PreviewSessionController({
        documentUri: 'file:///fixture/doc.md',
        workingPath: 'doc.md',
        workingText,
        ...(sidecarDirectory ? { sidecarDirectory } : {}),
        git,
        filePath: 'doc.md',
        githubFactory,
      }),
  );
}

function comment(
  id: number,
  revision: string | null,
  line: number | null,
  pathName: string | null = 'doc.md',
): Comment {
  return {
    kind: 'commit',
    id,
    body: `<script>untrusted ${id}</script>`,
    author: `author-${id}`,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    url: `https://github.com/Example/Project/comments/${id}`,
    inReplyToId: null,
    anchor: {
      state: revision && line !== null ? 'anchored' : 'unanchored',
      path: pathName,
      line,
      startLine: null,
      side: line === null ? null : 'RIGHT',
      startSide: null,
      position: null,
      originalLine: null,
      originalStartLine: null,
      originalPosition: null,
      commitId: revision,
      originalCommitId: null,
    },
  };
}

function harness(overrides: {
  commitResult?: ReadResult;
  pullRequests?: PullRequestDiscoveryResult;
  reviewResult?: ReadResult;
  remotesResult?: { target: GitHubTarget } | { error: 'missing-remote' };
  lineResolutionResult?: ResolveLineResult;
  linePostResult?: LinePostResult;
} = {}) {
  const calls: string[] = [];
  const factoryAccesses: RepositoryAccess[] = [];
  const lineResolutions: LineCommentResolution[] = [];
  const linePostResolutions: LineCommentResolution[] = [];
  const service: PreviewGitHubService = {
    discoverTarget: async () => {
      calls.push('target');
      return overrides.remotesResult ?? { target };
    },
    readCommitComments: async (sha) => {
      calls.push(`commit:${sha}`);
      return (
        overrides.commitResult ?? {
          status: 'complete',
          target,
          comments: [],
        }
      );
    },
    discoverPullRequestsForCommit: async (sha) => {
      calls.push(`pulls:${sha}`);
      return (
        overrides.pullRequests ?? {
          status: 'complete',
          target,
          pullRequests: [],
        }
      );
    },
    readPullRequestReviewComments: async (number) => {
      calls.push(`review:${number}`);
      return (
        overrides.reviewResult ?? {
          status: 'complete',
          target,
          comments: [],
        }
      );
    },
    resolveCommitLine: async (request) => {
      calls.push(`resolve:${request.sha}:${request.path}:${request.line}`);
      if (overrides.lineResolutionResult) {
        return overrides.lineResolutionResult;
      }
      const resolution: LineCommentResolution = {
        target: request.target,
        sha: request.sha,
        path: request.path,
        line: request.line,
        position: 7,
      };
      lineResolutions.push(resolution);
      return { status: 'resolved', resolution };
    },
    postCommitLineComment: async (request) => {
      calls.push(`post-line:${request.confirmed}:${request.body}`);
      linePostResolutions.push(request.resolution);
      return overrides.linePostResult ?? { status: 'posted', target, id: 101 };
    },
    postCommitComment: async (request) => {
      calls.push(
        `post:${request.target.owner}/${request.target.repo}:${request.sha}:${request.confirmed}`,
      );
      return { status: 'posted', target, id: 99 };
    },
  };
  const authentication: PreviewGitHubAuthentication = {
    authorize: async (purpose) => {
      calls.push(`authorize:${purpose}`);
      return { status: 'ok' };
    },
  };
  return {
    calls,
    factoryAccesses,
    lineResolutions,
    linePostResolutions,
    factory: async (access: RepositoryAccess) => {
      factoryAccesses.push(access);
      return { service, authentication };
    },
  };
}

async function withRepo(
  action: (repo: TestRepository) => Promise<void>,
): Promise<void> {
  const repo = new TestRepository();
  try {
    await action(repo);
  } finally {
    repo.dispose();
  }
}

test('defaults to a selected pair from the current branch and preserves source truth', async () => {
  await withRepo(async (repo) => {
    repo.write('doc.md', '# First\n\nremove this\nkeep\n');
    const first = repo.commit('first revision');
    repo.write('doc.md', '# Second\n\nkeep\nadd this\n');
    const second = repo.commit('second revision');
    const session = await makeSession(repo, '# Uncommitted working content\n');
    await session.initialize();

    let view = await session.view();
    assert.equal(view.mode, 'comparison');
    assert.match(view.panes[0].html, /remove[\s\S]*this/);
    assert.doesNotMatch(view.panes[0].html, /Uncommitted working content/);
    session.updateWorkingText('# Live working edit\n');
    view = await session.view();
    assert.doesNotMatch(view.panes[0].html, /Live working edit/);
    assert.equal(view.selectedRevision, second);
    assert.equal(view.history[0].author, 'Fixture Author');
    assert.equal(view.history[0].subject, 'second revision');
    assert.equal(view.historyHasMore, false);

    assert.equal(session.compareWithNewer(), false);
    assert.equal(session.selectComparison(0), false);
    assert.equal(session.compareWithOlder(), true);
    view = await session.view();
    assert.equal(view.selectedIndex, 0);
    assert.equal(view.selectedRevision, second);
    assert.deepEqual(
      view.panes.map((pane) => [pane.side, pane.revision, pane.path]),
      [
        ['selected', second, 'doc.md'],
      ],
    );
    assert.match(view.panes[0].html, /comparison-secondary/);
    assert.match(view.panes[0].html, /comparison-primary/);
    assert.deepEqual(
      view.changes.map((line) => [line.kind, line.line, line.revision, line.text]),
      [
        ['deleted', 1, first, '# First'],
        ['added', 1, second, '# Second'],
        ['deleted', 3, first, 'remove this'],
        ['added', 4, second, 'add this'],
      ],
    );

    assert.equal(session.selectOlder(), true);
    view = await session.view();
    assert.equal(view.mode, 'revision');
    assert.equal(view.selectedRevision, first);
    assert.equal(view.selectedIndex, 1);
    assert.equal(session.compareWithOlder(), false);
    assert.equal(session.compareWithNewer(), true);
    view = await session.view();
    assert.equal(view.selectedIndex, 1);
    assert.equal(view.selectedRevision, first);
    assert.deepEqual(
      view.panes.map((pane) => [pane.side, pane.revision]),
      [
        ['selected', first],
      ],
    );
    assert.match(view.panes[0].label, new RegExp(`Primary ${first.slice(0, 12)}; secondary ${second.slice(0, 12)}`));
    assert.equal(session.selectOlder(), false);
    assert.equal(session.selectNewer(), true);
    view = await session.view();
    assert.equal(view.mode, 'comparison');
    assert.equal(view.selectedRevision, second);
    assert.equal(session.showSelectedRevision(), true);
    assert.equal((await session.view()).mode, 'revision');
  });
});

test('rename-followed comparison uses each revision path', async () => {
  await withRepo(async (repo) => {
    repo.write('old.md', '# Before\n\nA stable paragraph that makes rename detection unambiguous.\n');
    const first = repo.commit('before rename');
    repo.git('mv', 'old.md', 'doc.md');
    repo.write('doc.md', '# After\n\nA stable paragraph that makes rename detection unambiguous.\n');
    const second = repo.commit('after rename');
    const git = await GitService.open(repo.root);
    const session = new PreviewSessionController({
      documentUri: 'file:///fixture/doc.md',
      workingPath: 'doc.md',
      workingText: '# Current\n',
      git,
      filePath: 'doc.md',
    });
    await session.initialize();
    assert.equal(session.showComparison(), true);
    const view = await session.view();
    assert.deepEqual(
      view.panes.map((pane) => [pane.revision, pane.path]),
      [
        [second, 'doc.md'],
      ],
    );
    assert.match(view.panes[0].label, new RegExp(first.slice(0, 12)));
  });
});

test('defaults to HEAD and navigates secondary revisions without changing primary', async () => {
  await withRepo(async (repo) => {
    repo.write('doc.md', 'original text\n');
    const first = repo.commit('first');
    repo.write('doc.md', 'revised text\n');
    const second = repo.commit('second');
    repo.write('other.md', 'unrelated\n');
    const head = repo.commit('current head');
    const session = await makeSession(repo, 'working text\n');
    await session.initialize();
    let view = await session.view();
    assert.equal(view.selectedRevision, head);
    assert.equal(view.comparisonIndex, 1);
    assert.equal(view.history[1].revision, second);
    assert.equal(session.navigateComparison('older'), true);
    view = await session.view();
    assert.equal(view.selectedRevision, head);
    assert.equal(view.history[view.comparisonIndex!].revision, first);
    assert.match(view.panes[0].html, /comparison-secondary/);
    assert.match(view.panes[0].html, /comparison-primary/);
    assert.equal(session.navigateComparison('older'), false);
    assert.equal(session.selectComparison(0), false);
    assert.equal(session.selectHistory(2), true);
    assert.equal(session.selectComparison(0), true);
    view = await session.view();
    assert.equal(view.selectedRevision, first);
    assert.match(view.panes[0].html, /comparison-secondary[^>]*>.*revised/);
    assert.match(view.panes[0].html, /comparison-primary[^>]*>.*original/);
    assert.equal(session.navigateComparison('newer'), false);
  });
});

test('invalidates an open comparison when the current branch changes', async () => {
  await withRepo(async (repo) => {
    repo.write('doc.md', 'initial\n');
    repo.commit('initial');
    const session = await makeSession(repo, 'working\n');
    await session.initialize();
    assert.equal((await session.view()).historyError, undefined);
    repo.git('checkout', '--quiet', '-b', 'other');
    const stale = await session.view();
    assert.match(stale.historyError ?? '', /branch changed/i);
    assert.deepEqual(stale.panes, []);
    assert.deepEqual(stale.history, []);
    assert.equal(stale.selectedIndex, null);
    assert.equal(stale.comparisonIndex, null);
  });
});

test('missing comparison coordinates stay unavailable instead of becoming line one', () => {
  const mapped = changedLineView({
    kind: 'deleted',
    text: 'deleted line\n',
  });
  assert.equal(mapped?.line, null);
  assert.equal(mapped?.revision, null);
  assert.equal(mapped?.path, null);
});

test('workspace trust blocks Git, GitHub, authentication, and commit operations', async () => {
  const calls: string[] = [];
  const git = {
    root: 'C:/untrusted',
    getFileHistory: async () => { calls.push('history'); return { entries: [], hasMore: false }; },
    readBlob: async () => { calls.push('blob'); return Buffer.from(''); },
    prepareCommit: async () => { calls.push('prepare'); throw new Error('unexpected'); },
    commitPrepared: async () => { calls.push('commit'); throw new Error('unexpected'); },
  } as unknown as GitService;
  const harnessState = harness();
  const session = new PreviewSessionController({
    documentUri: 'file:///untrusted/doc.md',
    workingPath: 'doc.md',
    workingText: '# Safe working preview\n',
    git,
    filePath: 'doc.md',
    isWorkspaceTrusted: () => false,
    githubFactory: harnessState.factory,
  });

  await session.initialize();
  const view = await session.view();
  assert.equal(view.canCommit, false);
  assert.equal(view.canUseGitHub, false);
  assert.match(view.historyError ?? '', /Trust this workspace/);
  assert.match(view.panes[0].html, /Safe working preview/);
  await session.loadGitHubComments();
  await session.authorizeGitHub('read', true);
  assert.deepEqual(await session.discoverCommentTarget(), { error: 'workspace-untrusted' });
  assert.deepEqual(
    await session.postCommitComment(target, 'a'.repeat(40), 'body', true),
    { status: 'error', error: 'workspace-untrusted' },
  );
  assert.equal((await session.prepareCommit('message', false)).status, 'error');
  assert.equal((await session.commitPrepared('token', true, false)).status, 'error');
  assert.deepEqual(calls, []);
  assert.deepEqual(harnessState.calls, []);
  assert.deepEqual(harnessState.factoryAccesses, []);
});

test('private GitHub access needs native consent before any private session is created', async () => {
  await withRepo(async (repo) => {
    repo.write('doc.md', 'committed\n');
    repo.commit('initial');
    const harnessState = harness();
    const session = await makeSession(repo, 'working\n', harnessState.factory);
    await session.initialize();
    assert.equal(session.setGitHubAccess('private'), true);

    await session.loadGitHubComments();
    assert.deepEqual(harnessState.factoryAccesses, []);
    assert.equal((await session.view()).github.authorization, 'read');

    await session.authorizeGitHub('read');
    assert.deepEqual(harnessState.factoryAccesses, []);
    await session.authorizeGitHub('read', true);
    assert.deepEqual(harnessState.factoryAccesses, ['private']);
    assert.ok(harnessState.calls.includes('authorize:read'));

    await session.loadGitHubComments();
    assert.ok(harnessState.calls.some((call) => call.startsWith('commit:')));
    assert.deepEqual(harnessState.factoryAccesses, ['private']);
  });
});

test('reads comments and never promotes mismatched GitHub anchors to exact locations', async () => {
  await withRepo(async (repo) => {
    repo.write('doc.md', 'version one\n');
    const first = repo.commit('first');
    repo.write('doc.md', 'version two\n');
    const second = repo.commit('second');
    const harnessState = harness({
      commitResult: {
        status: 'complete',
        target,
        comments: [
          comment(1, second, 1),
          comment(2, first, 1),
          comment(3, null, null, null),
        ],
      },
      pullRequests: {
        status: 'complete',
        target,
        pullRequests: [
          {
            number: 12,
            title: '<script>unsafe title</script>',
            url: 'https://github.com/Example/Project/pull/12',
            state: 'open',
          },
        ],
      },
      reviewResult: {
        status: 'complete',
        target,
        comments: [comment(4, first, 1)],
      },
    });
    const session = await makeSession(
      repo,
      'working tree\n',
      harnessState.factory,
    );
    await session.initialize();
    await session.loadGitHubComments();
    let view = await session.view();

    assert.deepEqual(
      view.github.commitComments.map((item) => item.anchorState),
      ['anchored', 'approximate', 'unanchored'],
    );
    assert.equal(view.github.commitComments[1].line, 1);
    assert.equal(view.github.commitComments[1].commitId, first);
    assert.equal(view.github.pullRequests[0].title, '<script>unsafe title</script>');
    assert.deepEqual(view.github.target, target);
    assert.ok(harnessState.calls.includes(`commit:${second}`));
    assert.ok(!harnessState.calls.some((call) => call.startsWith('authorize:')));

    await session.loadReviewComments(12);
    view = await session.view();
    assert.equal(view.github.reviewComments[0].anchorState, 'approximate');
    assert.equal(view.github.reviewComments[0].line, 1);
    assert.ok(harnessState.calls.includes('review:12'));

    const destination = await session.discoverCommentTarget();
    assert.deepEqual(destination, { target });
    const rejected = await session.postCommitComment(
      target,
      second,
      'comment body',
      false,
    );
    assert.deepEqual(rejected, { status: 'error', error: 'invalid-request' });
    assert.equal(harnessState.calls.some((call) => call.startsWith('post:')), false);
    const posted = await session.postCommitComment(
      target,
      second,
      'comment body',
      true,
    );
    assert.deepEqual(posted, { status: 'posted', target, id: 99 });
    assert.ok(harnessState.calls.includes(`post:Example/Project:${second}:true`));

    await session.authorizeGitHub('read');
    assert.ok(harnessState.calls.includes('authorize:read'));
  });
});

test('cancels stale comment reads when selection changes during provider setup', async () => {
  await withRepo(async (repo) => {
    repo.write('doc.md', 'first\n');
    repo.commit('first');
    repo.write('doc.md', 'second\n');
    repo.commit('second');
    const harnessState = harness();
    let resolveFactory:
      | ((value: Awaited<ReturnType<typeof harnessState.factory>>) => void)
      | undefined;
    const deferredFactory: PreviewGitHubFactory = async () =>
      new Promise<Awaited<ReturnType<typeof harnessState.factory>>>((resolve) => {
        resolveFactory = resolve;
      });
    const session = await makeSession(repo, 'working\n', deferredFactory);
    await session.initialize();
    const loading = session.loadGitHubComments();
    assert.equal(session.selectOlder(), true);
    resolveFactory?.(await harnessState.factory('public'));
    await loading;
    assert.equal(
      harnessState.calls.some((call) => call.startsWith('commit:')),
      false,
    );
    assert.equal((await session.view()).github.commitComments.length, 0);
  });
});

test('commit preview requires confirmation and commits only staged content', async () => {
  await withRepo(async (repo) => {
    repo.write('doc.md', 'base\n');
    repo.commit('initial');
    repo.write('doc.md', 'staged\n');
    repo.git('add', 'doc.md');
    repo.write('doc.md', 'unstaged\n');
    repo.write('untracked.md', 'not staged');
    const session = await makeSession(repo, 'unsaved editor buffer\n');
    await session.initialize();

    const unsaved = await session.prepareCommit('candidate message', true);
    assert.equal(unsaved.status, 'error');
    const prepared = await session.prepareCommit('candidate message', false);
    assert.equal(prepared.status, 'ready');
    if (prepared.status !== 'ready') {
      return;
    }
    assert.equal(
      path.resolve(prepared.preview.repository),
      path.resolve(repo.root),
    );
    assert.ok(prepared.preview.branch);
    assert.deepEqual(prepared.preview.changes.map((change) => change.path), ['doc.md']);
    const cancelled = await session.commitPrepared(
      prepared.preview.token,
      false,
      false,
    );
    assert.equal(cancelled.status, 'error');
    assert.equal(repo.git('log', '-1', '--format=%s'), 'initial');

    const next = await session.prepareCommit('candidate message', false);
    assert.equal(next.status, 'ready');
    if (next.status !== 'ready') {
      return;
    }
    const result = await session.commitPrepared(next.preview.token, true, false);
    assert.equal(result.status, 'committed');
    if (result.status !== 'committed') {
      return;
    }
    assert.equal(repo.git('show', `${result.revision}:doc.md`), 'staged');
    assert.equal(
      readFileSync(path.join(repo.root, 'doc.md'), 'utf8'),
      'unstaged\n',
    );
    assert.equal(repo.git('ls-tree', '--name-only', 'HEAD'), 'doc.md');
    const view = await session.view();
    assert.equal(view.selectedRevision, result.revision);
    assert.match(view.notice ?? '', /Nothing was pushed and no comment was posted/);
  });
});

test('resolves file lines through the provider and posts only the retained confirmed handle', async () => {
  await withRepo(async (repo) => {
    repo.write('doc.md', '# First\n');
    repo.commit('first');
    repo.write('doc.md', '# Second\n');
    const selected = repo.commit('second');
    const harnessState = harness();
    const session = await makeSession(repo, 'working\n', harnessState.factory);
    await session.initialize();

    const resolved = await session.resolveSelectedLineComment(selected, 1);
    assert.deepEqual(resolved, { status: 'resolved' });
    assert.ok(harnessState.calls.includes(`resolve:${selected}:doc.md:1`));
    const view = await session.view();
    assert.deepEqual(view.lineCommentPreview, {
      token: view.lineCommentPreview?.token,
      target,
      sha: selected,
      path: 'doc.md',
      line: 1,
      position: 7,
    });

    const token = view.lineCommentPreview?.token;
    assert.ok(token);
    session.cancelResolvedLineComment(token);
    assert.match((await session.view()).lineCommentStatus ?? '', /canceled/i);
    assert.equal(harnessState.linePostResolutions.length, 0);

    assert.deepEqual(
      await session.resolveSelectedLineComment(selected, 1),
      { status: 'resolved' },
    );
    const pending = session.pendingLineCommentPreview;
    assert.ok(pending);
    const posted = await session.postResolvedLineComment(
      pending.token,
      selected,
      1,
      'A line-specific note',
      true,
    );
    assert.deepEqual(posted, { status: 'posted', target, id: 101 });
    assert.equal(harnessState.linePostResolutions[0], harnessState.lineResolutions[1]);
    assert.equal(harnessState.calls.includes('post-line:true:A line-specific note'), true);
    assert.match((await session.view()).lineCommentStatus ?? '', /doc\.md:1/);
  });
});

test('line-comment resolution failures and stale selections never post', async () => {
  await withRepo(async (repo) => {
    repo.write('doc.md', 'first\n');
    repo.commit('first');
    repo.write('doc.md', 'second\n');
    const selected = repo.commit('second');
    const truncated = harness({
      lineResolutionResult: { status: 'error', error: 'diff-truncated' },
    });
    const session = await makeSession(repo, 'working\n', truncated.factory);
    await session.initialize();

    const failed = await session.resolveSelectedLineComment(selected, 1);
    assert.equal(failed.status, 'error');
    assert.match(failed.message, /incomplete or truncated/);
    assert.equal(truncated.linePostResolutions.length, 0);

    const usable = harness();
    const nextSession = await makeSession(repo, 'working\n', usable.factory);
    await nextSession.initialize();
    assert.deepEqual(
      await nextSession.resolveSelectedLineComment(selected, 1),
      { status: 'resolved' },
    );
    const pending = nextSession.pendingLineCommentPreview;
    assert.ok(pending);
    assert.equal(nextSession.selectOlder(), true);
    const stale = await nextSession.postResolvedLineComment(
      pending.token,
      selected,
      1,
      'stale comment',
      true,
    );
    assert.deepEqual(stale, { status: 'error', error: 'invalid-request' });
    assert.equal(usable.linePostResolutions.length, 0);
  });
});

test('reports uncertain line-comment writes without retrying the single-use resolution', async () => {
  await withRepo(async (repo) => {
    repo.write('doc.md', 'content\n');
    const selected = repo.commit('initial');
    const harnessState = harness({
      linePostResult: { status: 'error', error: 'uncertain-write' },
    });
    const session = await makeSession(repo, 'working\n', harnessState.factory);
    await session.initialize();
    assert.deepEqual(
      await session.resolveSelectedLineComment(selected, 1),
      { status: 'resolved' },
    );
    const pending = session.pendingLineCommentPreview;
    assert.ok(pending);
    const result = await session.postResolvedLineComment(
      pending.token,
      selected,
      1,
      'possibly posted',
      true,
    );
    assert.deepEqual(result, { status: 'error', error: 'uncertain-write' });
    assert.match((await session.view()).lineCommentStatus ?? '', /outcome is uncertain/);
    assert.equal(session.pendingLineCommentPreview, undefined);
    assert.equal(harnessState.linePostResolutions.length, 1);
  });
});

test('persists local drafts, replies, resolution and safe anchor recalculation', async () => {
  await withRepo(async (repo) => {
    repo.write('doc.md', '# Heading\n\nRepeated repeated repeated\n');
    repo.commit('initial');
    const sidecarDirectory = await mkdtemp(path.join(tmpdir(), 'md-commits-local-'));
    try {
      const text = '# Heading\n\nRepeated repeated repeated\n';
      const session = await makeSession(repo, text, undefined, sidecarDirectory);
      await session.initialize();

      const draft = session.createLocalDraftAtSelection(11, 19, text);
      assert.ok(draft);
      assert.equal(draft.comments[0].status, 'draft');
      assert.equal(draft.anchor.state, 'anchored');
      assert.equal(session.postLocalDraft(draft.id, 'Local note'), true);
      assert.equal(session.replyToLocalThread(draft.id, 'A reply'), true);
      assert.equal(session.resolveLocalThread(draft.id), true);
      assert.equal(session.reopenLocalThread(draft.id), true);
      assert.equal(session.setLocalCommentFilter('active'), true);
      await session.persistLocalComments();

      session.updateWorkingText('# Renamed\n\nRepeated repeated repeated\n');
      const view = await session.view();
      const entry = view.localComments.threads.find((thread) => thread.threadId === draft.id);
      assert.ok(entry);
      assert.equal(entry.threadStatus, 'active');
      assert.equal(entry.sourceKind, 'local');
      assert.equal(view.localComments.threads.some((thread) =>
        thread.sourceKind === 'commit-text' && thread.provider === 'git'), true);

      const reloaded = await makeSession(repo, '# Renamed\n\nRepeated repeated repeated\n', undefined, sidecarDirectory);
      await reloaded.initialize();
      const reloadedView = await reloaded.view();
      assert.equal(reloadedView.localComments.threads.some((thread) =>
        thread.threadId === draft.id && thread.status === 'active'), true);
      assert.equal(reloadedView.localComments.author, 'Local Author');
    } finally {
      await rm(sidecarDirectory, { recursive: true, force: true });
    }
  });
});
