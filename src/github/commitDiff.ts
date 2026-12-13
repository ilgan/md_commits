export interface CommitDiffFile {
  readonly filename: string;
  readonly status: string;
  readonly previous_filename?: string;
  readonly additions: number;
  readonly deletions: number;
}

export interface CommitDiff {
  readonly sha: string;
  readonly parents: readonly string[];
  readonly files: readonly CommitDiffFile[];
  readonly diff: string;
}

export type DiffFailure = 'diff-missing' | 'diff-truncated' | 'diff-ambiguous' | 'diff-binary' |
  'diff-merge-unsupported' | 'diff-unsupported' | 'line-not-in-diff';

const safePath = (path: string) => /^[a-z\d._/-]+$/i.test(path) && !path.startsWith('/') &&
  path.split('/').every(part => !!part && part !== '.' && part !== '..');
const count = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

/** GitHub positions count every diff line after the first hunk header, including later hunk headers. */
export function resolveDiffPosition(commit: CommitDiff, sha: string, path: string, line: number):
  { position: number } | { error: DiffFailure } {
  if (!commit || typeof commit.sha !== 'string' || commit.sha.toLowerCase() !== sha.toLowerCase() ||
    !Array.isArray(commit.parents) || !Array.isArray(commit.files) || typeof commit.diff !== 'string') return { error: 'diff-truncated' };
  if (commit.parents.length > 1) return { error: 'diff-merge-unsupported' };
  if (!safePath(path) || !Number.isSafeInteger(line) || line < 1) return { error: 'diff-unsupported' };
  if (commit.files.length >= 3000 || Buffer.byteLength(commit.diff, 'utf8') > 4 * 1024 * 1024) return { error: 'diff-truncated' };
  const files = new Map<string, CommitDiffFile>();
  for (const file of commit.files) {
    if (!file || typeof file.filename !== 'string' || file.filename.length > 1024 || !safePath(file.filename) || typeof file.status !== 'string' || file.status.length > 32 ||
      !count(file.additions) || !count(file.deletions) ||
      (file.previous_filename !== undefined && (typeof file.previous_filename !== 'string' || file.previous_filename.length > 1024 || !safePath(file.previous_filename)))) return { error: 'diff-unsupported' };
    if (files.has(file.filename)) return { error: 'diff-ambiguous' };
    files.set(file.filename, file);
  }
  const selected = files.get(path);
  if (!selected) return { error: 'diff-missing' };
  if (selected.status === 'removed') return { error: 'diff-missing' };
  if (!['added', 'modified', 'renamed'].includes(selected.status)) return { error: 'diff-unsupported' };
  if (!commit.diff.endsWith('\n')) return { error: 'diff-truncated' };

  const lines = commit.diff.slice(0, -1).split('\n');
  const seen = new Set<string>();
  let index = 0;
  let found: number | undefined;
  while (index < lines.length) {
    const header = /^diff --git a\/([a-z\d._/-]+) b\/([a-z\d._/-]+)$/i.exec(lines[index++]);
    if (!header || !safePath(header[1]) || !safePath(header[2])) return { error: 'diff-unsupported' };
    const [oldPath, newPath] = [header[1], header[2]];
    const file = files.get(newPath);
    if (!file || seen.has(newPath)) return { error: 'diff-ambiguous' };
    seen.add(newPath);
    if (file.status === 'renamed' ? file.previous_filename !== oldPath : oldPath !== newPath) return { error: 'diff-ambiguous' };
    let oldHeader: string | undefined;
    let newHeader: string | undefined;
    let renameFrom: string | undefined;
    let renameTo: string | undefined;
    let additions = 0;
    let deletions = 0;
    let position = 0;
    let hunks = 0;
    let lastOldEnd = 0;
    let lastNewEnd = 0;
    while (index < lines.length && !lines[index].startsWith('diff --git ')) {
      const current = lines[index++];
      if (current.startsWith('Binary files ') || current === 'GIT binary patch') return { error: 'diff-binary' };
      if (current.startsWith('\\ ')) return { error: 'diff-unsupported' };
      const hunk = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(?: .*)?$/.exec(current);
      if (hunk) {
        if (oldHeader === undefined || newHeader === undefined) return { error: 'diff-truncated' };
        const oldStart = Number(hunk[1]);
        const oldCount = hunk[2] === undefined ? 1 : Number(hunk[2]);
        const newStart = Number(hunk[3]);
        const newCount = hunk[4] === undefined ? 1 : Number(hunk[4]);
        if (![oldStart, oldCount, newStart, newCount].every(count) ||
          oldStart < lastOldEnd || newStart < lastNewEnd || (oldCount > 0 && !oldStart) || (newCount > 0 && !newStart)) return { error: 'diff-ambiguous' };
        lastOldEnd = oldStart + oldCount;
        lastNewEnd = newStart + newCount;
        if (!Number.isSafeInteger(lastOldEnd) || !Number.isSafeInteger(lastNewEnd)) return { error: 'diff-ambiguous' };
        if (hunks++) position++;
        let oldSeen = 0;
        let newSeen = 0;
        while (oldSeen < oldCount || newSeen < newCount) {
          if (index >= lines.length) return { error: 'diff-truncated' };
          const text = lines[index++];
          if (text.startsWith('\\ ')) return { error: 'diff-unsupported' };
          const prefix = text[0];
          if (prefix !== ' ' && prefix !== '+' && prefix !== '-') return { error: 'diff-truncated' };
          position++;
          if (prefix !== '+') oldSeen++;
          if (prefix !== '-') {
            const sourceLine = newStart + newSeen++;
            if (newPath === path && sourceLine === line) {
              if (found !== undefined) return { error: 'diff-ambiguous' };
              found = position;
            }
          }
          if (prefix === '+') additions++;
          if (prefix === '-') deletions++;
          if (oldSeen > oldCount || newSeen > newCount) return { error: 'diff-truncated' };
        }
      } else if (current.startsWith('--- ')) {
        if (oldHeader !== undefined || hunks) return { error: 'diff-ambiguous' };
        oldHeader = current.slice(4);
      } else if (current.startsWith('+++ ')) {
        if (newHeader !== undefined || hunks) return { error: 'diff-ambiguous' };
        newHeader = current.slice(4);
      } else if (current.startsWith('rename from ')) renameFrom = current.slice(12);
      else if (current.startsWith('rename to ')) renameTo = current.slice(10);
      else if (!/^(?:index |new file mode |deleted file mode |old mode |new mode |similarity index |dissimilarity index )/.test(current)) return { error: 'diff-unsupported' };
    }
    if (hunks && (oldHeader !== (file.status === 'added' ? '/dev/null' : `a/${oldPath}`) ||
      newHeader !== (file.status === 'removed' ? '/dev/null' : `b/${newPath}`))) return { error: 'diff-ambiguous' };
    if (file.status === 'renamed' && (renameFrom !== oldPath || renameTo !== newPath)) return { error: 'diff-ambiguous' };
    if (additions !== file.additions || deletions !== file.deletions) return { error: 'diff-truncated' };
  }
  if (seen.size !== files.size) return { error: 'diff-truncated' };
  return found === undefined ? { error: 'line-not-in-diff' } : { position: found };
}
