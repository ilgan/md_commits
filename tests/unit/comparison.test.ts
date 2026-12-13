import test from 'node:test';
import assert from 'node:assert/strict';
import { adjacentHistory, compareRevisions } from '../../src/git/comparison';
import type { FileRevision } from '../../src/git/gitService';

test('changes preserve side, revision, path and honest line numbers', () => {
  const result = compareRevisions(
    { revision: 'old', path: 'old.md', text: 'a\nsame\nremove\nend' },
    { revision: 'new', path: 'new.md', text: 'a\nsame\nadded\nend\n' },
  );
  assert.deepEqual(result.lines.map(({ kind, text, oldLine, newLine }) => [kind, text, oldLine, newLine]), [
    ['unchanged', 'a\n', 1, 1], ['unchanged', 'same\n', 2, 2],
    ['deleted', 'remove\n', 3, undefined], ['deleted', 'end', 4, undefined],
    ['added', 'added\n', undefined, 3], ['added', 'end\n', undefined, 4],
  ]);
  assert.equal(result.lines[2].oldPath, 'old.md');
  assert.equal(result.lines[2].newRevision, undefined);
  assert.equal(result.lines[4].newPath, 'new.md');
  assert.equal(result.lines[4].oldLine, undefined);
  assert.deepEqual(result.hunks.map(({ oldStart, oldCount, newStart, newCount }) =>
    [oldStart, oldCount, newStart, newCount]), [[3, 2, 3, 2]]);
});

test('hunks separate changes and give insertion positions on empty sides', () => {
  const result = compareRevisions({ revision: 'a', path: 'p', text: 'one\ntwo\n' },
    { revision: 'b', path: 'p', text: 'zero\none\ntwo\nthree\n' });
  assert.deepEqual(result.hunks.map(({ oldStart, oldCount, newStart, newCount }) =>
    [oldStart, oldCount, newStart, newCount]), [[1, 0, 1, 1], [3, 0, 4, 1]]);
});

test('empty, duplicate, moved, unicode and newline variants are represented accurately', () => {
  const old = 'é\r\nsame\r\nsame\r\nmove\r\n';
  const next = 'move\né\r\nsame\r\nsame\r\n';
  const result = compareRevisions({ revision: 'a', path: 'p', text: old }, { revision: 'b', path: 'p', text: next });
  assert.equal(result.lines.filter(line => line.kind !== 'added').map(line => line.text).join(''), old);
  assert.equal(result.lines.filter(line => line.kind !== 'deleted').map(line => line.text).join(''), next);
  assert.deepEqual(compareRevisions({ revision: 'a', path: 'p', text: '' },
    { revision: 'b', path: 'p', text: '' }).lines, []);
});

test('navigation uses adjacent displayed entries and validates boundaries', () => {
  const entries = ['a', 'b', 'c'].map(revision => ({ revision, path: 'p', author: '', email: '', authoredAt: '', subject: '' } as FileRevision));
  assert.deepEqual(adjacentHistory(entries, 0), { newer: undefined, older: entries[1] });
  assert.deepEqual(adjacentHistory(entries, 2), { newer: entries[1], older: undefined });
  assert.throws(() => adjacentHistory(entries, -1), RangeError);
});
