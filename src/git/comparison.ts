import { diffArrays } from 'diff';
import type { FileRevision } from './gitService';

export interface RevisionText {
  revision: string;
  path: string;
  text: string;
}

export interface ComparedLine {
  kind: 'unchanged' | 'added' | 'deleted';
  /** Includes the original line ending, if any. */
  text: string;
  oldLine?: number;
  newLine?: number;
  oldRevision?: string;
  oldPath?: string;
  newRevision?: string;
  newPath?: string;
}

export interface Comparison {
  old: { revision: string; path: string };
  new: { revision: string; path: string };
  lines: ComparedLine[];
  /** Contiguous changes without context. Start is the one-based insertion position
   * when its side has zero lines; count can be zero.
   */
  hunks: ComparisonHunk[];
}

export interface ComparisonHunk {
  oldStart: number;
  oldCount: number;
  newStart: number;
  newCount: number;
  lines: ComparedLine[];
}

/** Compare immutable texts without guessing anchors: deletions only have old coordinates,
 * additions only new coordinates, unchanged lines have both. A line ending change is a
 * real change. Throws if bounded diff computation cannot complete.
 */
export function compareRevisions(oldText: RevisionText, newText: RevisionText): Comparison {
  if (oldText.text.length + newText.text.length > 4 * 1024 * 1024) throw new Error('Comparison exceeds the size limit.');
  const oldLines = splitLines(oldText.text);
  const newLines = splitLines(newText.text);
  if (oldLines.length + newLines.length > 100_000) throw new Error('Comparison exceeds the line limit.');
  const changes = diffArrays(oldLines, newLines, { timeout: 1000, maxEditLength: 10_000 });
  if (!changes) throw new Error('Comparison exceeded the computation limit.');
  let oldLine = 1;
  let newLine = 1;
  const lines: ComparedLine[] = [];
  for (const change of changes) {
    for (const text of change.value) {
      if (change.removed) {
        lines.push({ kind: 'deleted', text, oldLine: oldLine++, oldRevision: oldText.revision, oldPath: oldText.path });
      } else if (change.added) {
        lines.push({ kind: 'added', text, newLine: newLine++, newRevision: newText.revision, newPath: newText.path });
      } else {
        lines.push({ kind: 'unchanged', text, oldLine: oldLine++, newLine: newLine++,
          oldRevision: oldText.revision, oldPath: oldText.path, newRevision: newText.revision, newPath: newText.path });
      }
    }
  }
  const hunks: ComparisonHunk[] = [];
  let oldPosition = 1;
  let newPosition = 1;
  let active: ComparisonHunk | undefined;
  for (const line of lines) {
    if (line.kind === 'unchanged') {
      active = undefined;
      oldPosition++;
      newPosition++;
      continue;
    }
    if (!active) {
      active = { oldStart: oldPosition, oldCount: 0, newStart: newPosition, newCount: 0, lines: [] };
      hunks.push(active);
    }
    active.lines.push(line);
    if (line.kind === 'deleted') { active.oldCount++; oldPosition++; }
    else { active.newCount++; newPosition++; }
  }
  return { old: { revision: oldText.revision, path: oldText.path },
    new: { revision: newText.revision, path: newText.path }, lines, hunks };
}

/** Entries are displayed newest first. Boundaries return undefined; navigation is over
 * displayed entries, not Git parents, and must be refreshed when history changes.
 */
export function adjacentHistory(entries: readonly FileRevision[], selectedIndex: number):
  { older?: FileRevision; newer?: FileRevision } {
  if (!Number.isInteger(selectedIndex) || selectedIndex < 0 || selectedIndex >= entries.length) {
    throw new RangeError('Selected history index is out of range.');
  }
  return { older: entries[selectedIndex + 1], newer: entries[selectedIndex - 1] };
}

function splitLines(text: string): string[] {
  return text.match(/[^\r\n]*(?:\r\n|\r|\n)|[^\r\n]+$/g) ?? [];
}
