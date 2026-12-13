import assert from 'node:assert/strict';
import test from 'node:test';
import type { CommentView } from '../../src/preview/session';
import { findCommentBlock } from '../../src/webview/annotationPlacement';

const revision = 'a'.repeat(40);
const comment: CommentView = {
  kind: 'commit',
  id: 1,
  body: 'A note',
  author: 'Reviewer',
  createdAt: '',
  url: '',
  inReplyToId: null,
  anchorState: 'anchored',
  path: 'doc.md',
  line: 4,
  startLine: null,
  side: 'RIGHT',
  startSide: null,
  position: null,
  commitId: revision,
  originalLine: null,
  originalStartLine: null,
  originalPosition: null,
  originalCommitId: null,
};
const ranges = [{ startLine: 1, endLine: 2 }, { startLine: 4, endLine: 6 }];

test('places only exact primary-side comments within one mapped block', () => {
  assert.equal(findCommentBlock(comment, revision, 'doc.md', ranges), 1);
  assert.equal(findCommentBlock({ ...comment, startLine: 4, line: 6, startSide: 'RIGHT' }, revision, 'doc.md', ranges), 1);
  assert.equal(findCommentBlock({ ...comment, startLine: 2, startSide: 'RIGHT' }, revision, 'doc.md', ranges), undefined);
  assert.equal(findCommentBlock({ ...comment, anchorState: 'approximate' }, revision, 'doc.md', ranges), undefined);
  assert.equal(findCommentBlock({ ...comment, side: 'LEFT' }, revision, 'doc.md', ranges), undefined);
  assert.equal(findCommentBlock({ ...comment, inReplyToId: 7 }, revision, 'doc.md', ranges), undefined);
  assert.equal(findCommentBlock(comment, 'b'.repeat(40), 'doc.md', ranges), undefined);
  assert.equal(findCommentBlock(comment, revision, 'other.md', ranges), undefined);
  assert.equal(findCommentBlock(comment, revision, 'doc.md', [...ranges, ranges[1]]), undefined);
});
