import assert from 'node:assert/strict';
import test from 'node:test';
import {
  hasMatchingContext,
  hasMatchingPanel,
  isAllowedExternalUrl,
  isHostMessage,
  isRequestEnvelope,
  isWebviewMessage,
  type RequestEnvelope,
} from '../../src/shared/protocol';

const envelope: RequestEnvelope = {
  requestId: 'request-1',
  documentUri: 'file:///workspace/readme.md',
  revision: 'working-tree',
};

function panelState() {
  return {
    mode: 'working',
    branch: 'main',
    canCommit: true,
    canUseGitHub: true,
    history: [],
    selectedIndex: null,
    comparisonIndex: null,
    selectedRevision: null,
    historyHasMore: false,
    panes: [
      {
        side: 'working',
        label: 'Working tree',
        revision: 'working-tree',
        path: 'readme.md',
        html: '<p>Hello</p>',
        blocks: [],
      },
    ],
    changes: [],
    changesTruncated: false,
    localComments: {
      author: 'Local Author',
      threads: [],
      filter: 'all',
      mode: 'list',
      selectedThreadId: null,
      draftThreadId: null,
    },
    github: {
      access: 'public',
      commitState: 'idle',
      commitComments: [],
      pullRequestState: 'idle',
      pullRequests: [],
      reviewState: 'idle',
      reviewComments: [],
    },
  };
}

test('accepts complete request contexts and rejects malformed contexts', () => {
  assert.equal(isRequestEnvelope(envelope), true);
  assert.equal(isRequestEnvelope(null), false);
  assert.equal(isRequestEnvelope([]), false);
  assert.equal(isRequestEnvelope({ ...envelope, requestId: '' }), false);
  assert.equal(isRequestEnvelope({ ...envelope, revision: '  ' }), false);
  assert.equal(
    isRequestEnvelope({ ...envelope, documentUri: 'x'.repeat(4097) }),
    false,
  );
});

test('accepts only explicit, schema-valid panel actions', () => {
  assert.equal(isWebviewMessage({ type: 'ready', ...envelope }), true);
  assert.equal(isWebviewMessage({
    type: 'postLocalComment',
    ...envelope,
    threadId: 'thread-1',
    body: 'Local comment',
  }), true);
  assert.equal(isWebviewMessage({
    type: 'setLocalCommentFilter',
    ...envelope,
    filter: 'resolved',
  }), true);
  assert.equal(isWebviewMessage({
    type: 'navigateLocalComment',
    ...envelope,
    direction: 'next',
  }), true);
  assert.equal(
    isWebviewMessage({ type: 'navigate', ...envelope, direction: 'older' }),
    true,
  );
  assert.equal(
    isWebviewMessage({ type: 'selectHistory', ...envelope, index: 0 }),
    true,
  );
  assert.equal(isWebviewMessage({ type: 'selectComparison', ...envelope, index: 1 }), true);
  assert.equal(isWebviewMessage({ type: 'selectComparison', ...envelope, index: -1 }), false);
  assert.equal(isWebviewMessage({ type: 'navigateComparison', ...envelope, direction: 'older' }), true);
  assert.equal(
    isWebviewMessage({ type: 'compareHistory', ...envelope, direction: 'newer' }),
    true,
  );
  assert.equal(
    isWebviewMessage({ type: 'compareHistory', ...envelope, direction: 'current' }),
    false,
  );
  assert.equal(
    isWebviewMessage({ type: 'setGitHubAccess', ...envelope, access: 'private' }),
    true,
  );
  assert.equal(
    isWebviewMessage({ type: 'setGitHubAccess', ...envelope, access: 'all' }),
    false,
  );
  assert.equal(
    isWebviewMessage({
      type: 'postCommitComment',
      ...envelope,
      sha: 'a'.repeat(40),
      body: '<script>not trusted</script>',
    }),
    true,
  );
  assert.equal(
    isWebviewMessage({
      type: 'postCommitComment',
      ...envelope,
      sha: 'not-a-full-sha',
      body: 'body',
    }),
    false,
  );
  assert.equal(
    isWebviewMessage({
      type: 'resolveCommitLine',
      ...envelope,
      sha: 'a'.repeat(40),
      line: 12,
    }),
    true,
  );
  assert.equal(
    isWebviewMessage({
      type: 'resolveCommitLine',
      ...envelope,
      sha: 'a'.repeat(40),
      line: 0,
    }),
    false,
  );
  assert.equal(
    isWebviewMessage({
      type: 'resolveCommitLine',
      ...envelope,
      sha: 'a'.repeat(40),
      line: 1.5,
    }),
    false,
  );
  assert.equal(
    isWebviewMessage({
      type: 'postResolvedLineComment',
      ...envelope,
      token: 'resolution-1',
      sha: 'a'.repeat(40),
      line: 12,
      body: 'A line-specific note',
    }),
    true,
  );
  assert.equal(
    isWebviewMessage({
      type: 'cancelResolvedLineComment',
      ...envelope,
      token: '',
    }),
    false,
  );
  assert.equal(
    isWebviewMessage({
      type: 'prepareCommit',
      ...envelope,
      message: 'x'.repeat(65_537),
    }),
    false,
  );
  assert.equal(
    isWebviewMessage({
      type: 'authorizeGitHub',
      ...envelope,
      purpose: 'admin',
    }),
    false,
  );
  assert.equal(isWebviewMessage({ type: 'unknown', ...envelope }), false);
});

test('rejects unsafe URLs and credentials in host-opened links', () => {
  assert.equal(isAllowedExternalUrl('https://example.com/'), true);
  assert.equal(isAllowedExternalUrl('mailto:user@example.com'), true);
  assert.equal(isAllowedExternalUrl('mailto:'), false);
  assert.equal(isAllowedExternalUrl('data:text/html,hi'), false);
  assert.equal(isAllowedExternalUrl('file:///etc/passwd'), false);
  assert.equal(isAllowedExternalUrl('javascript:alert(1)'), false);
  assert.equal(
    isAllowedExternalUrl('https://user:password@example.com/'),
    false,
  );
  assert.equal(isAllowedExternalUrl(`https://example.com/${'x'.repeat(2048)}`), false);
});

test('distinguishes stale panel sessions from stale selected revisions', () => {
  assert.equal(hasMatchingPanel(envelope, envelope), true);
  assert.equal(
    hasMatchingPanel(envelope, { ...envelope, revision: 'different-revision' }),
    true,
  );
  assert.equal(
    hasMatchingPanel(envelope, { ...envelope, requestId: 'new-panel' }),
    false,
  );
  assert.equal(hasMatchingContext(envelope, envelope), true);
  assert.equal(
    hasMatchingContext(envelope, { ...envelope, revision: 'new-revision' }),
    false,
  );
});

test('validates full host state and nested source/comment data', () => {
  const message = {
    type: 'panelState',
    ...envelope,
    sequence: 1,
    state: panelState(),
  };
  assert.equal(isHostMessage(message), true);
  assert.equal(
    isHostMessage({
      ...message,
      state: {
        ...message.state,
        changes: [
          {
            kind: 'deleted',
            text: 'line',
            line: null,
            revision: null,
            path: null,
          },
        ],
      },
    }),
    true,
  );
  assert.equal(
    isHostMessage({
      ...message,
      state: {
        ...message.state,
        changes: [
          {
            kind: 'deleted',
            text: 'line',
            line: 0,
            revision: null,
            path: null,
          },
        ],
      },
    }),
    false,
  );
  assert.equal(
    isHostMessage({
      ...message,
      state: {
        ...message.state,
        panes: [{ ...message.state.panes[0], blocks: [{ startLine: 0 }] }],
      },
    }),
    false,
  );
  assert.equal(isHostMessage({ ...message, sequence: 0 }), false);
  assert.equal(
    isHostMessage({
      ...message,
      state: {
        ...message.state,
        lineCommentPreview: {
          token: 'resolution-1',
          target: { host: 'github.com', owner: 'Example', repo: 'Project' },
          sha: 'a'.repeat(40),
          path: 'readme.md',
          line: 12,
          position: 4,
        },
      },
    }),
    true,
  );
  assert.equal(
    isHostMessage({
      ...message,
      state: {
        ...message.state,
        lineCommentPreview: {
          token: 'resolution-1',
          target: { host: 'github.com', owner: 'Example', repo: 'Project' },
          sha: 'a'.repeat(40),
          path: 'readme.md',
          line: 12,
          position: 0,
        },
      },
    }),
    false,
  );
  assert.equal(
    isHostMessage({
      ...message,
      state: { ...message.state, mode: 'untrusted' },
    }),
    false,
  );
});
