import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';

export type GitErrorCode = 'missing-git' | 'not-repository' | 'unavailable' | 'cancelled' |
  'output-limit' | 'invalid-argument' | 'missing-blob' | 'stale' | 'unsafe-state' | 'git-failed';

export class GitServiceError extends Error {
  constructor(public readonly code: GitErrorCode, message: string) {
    super(message);
    this.name = 'GitServiceError';
  }
}

export interface GitOptions {
  /** Path to the Git executable; defaults to git on PATH. */
  gitExecutable?: string;
  signal?: AbortSignal;
}

export interface FileRevision {
  revision: string;
  path: string;
  author: string;
  email: string;
  authoredAt: string;
  subject: string;
  message?: string;
}

export interface FileHistory {
  entries: FileRevision[];
  /** True when a further history entry exists, not merely when the limit was reached. */
  hasMore: boolean;
}

export interface StagedChange {
  status: string;
  path: string;
  previousPath?: string;
}

export interface CommitPreview {
  /** Opaque, single-use token bound to the exact preview and message. */
  token: string;
  repository: string;
  branch: string | null;
  head: string | null;
  changes: StagedChange[];
  message: string;
}

interface Prepared {
  preview: CommitPreview;
  tree: string;
  indexHash: string;
}

const OUTPUT_LIMIT = 8 * 1024 * 1024;
const MAX_BLOB = 4 * 1024 * 1024;
const HASH = /^[0-9a-f]{40}(?:[0-9a-f]{24})?$/;

/** Git operations use argument arrays, no shell, and bounded stdout and stderr. */
export class GitService {
  private readonly pending = new Map<string, Prepared>();

  private constructor(
    public readonly root: string,
    private readonly executable: string,
  ) {}

  static async open(directory: string, options: GitOptions = {}): Promise<GitService> {
    try {
      if (!(await fs.stat(directory)).isDirectory()) throw new Error('Not a directory');
    } catch {
      throw new GitServiceError('unavailable', 'The working directory is unavailable.');
    }
    const executable = options.gitExecutable ?? 'git';
    const output = await run(executable, directory, ['rev-parse', '--show-toplevel'], options.signal);
    if (output.status !== 0) {
      const message = output.stderr.toString('utf8');
      if (/not a git repository|must be run in a work tree/i.test(message)) {
        throw new GitServiceError('not-repository', 'The directory is not a working-tree repository.');
      }
      throw new GitServiceError('unavailable', 'Cannot inspect the working-tree repository.');
    }
    return new GitService(withoutFinalNewline(output.stdout), executable);
  }

  private async git(args: string[], signal?: AbortSignal, env?: Record<string, string | undefined>, input?: string): Promise<Buffer> {
    const result = await run(this.executable, this.root, args, signal, env, input);
    if (result.status !== 0) {
      throw new GitServiceError('git-failed', `Git failed (${result.status}): ${result.stderr.toString('utf8').trim().slice(0, 1000)}`);
    }
    return result.stdout;
  }

  private async result(args: string[], signal?: AbortSignal): Promise<GitResult> {
    return run(this.executable, this.root, args, signal);
  }

  /** First-parent, newest-first file history; renames are followed where Git detects them.
   * Paths on each entry refer to that revision, including deleted paths with no blob.
   * History simplification and Git's rename heuristics may omit other merge-side history.
   */
  async getFileHistory(filePath: string, limit = 50, signal?: AbortSignal): Promise<FileHistory> {
    const initialPath = checkedPath(filePath);
    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      throw new GitServiceError('invalid-argument', 'History limit must be between 1 and 100.');
    }

    const state = await this.headState(signal);
    if (state.head === null) return { entries: [], hasMore: false };
    if (state.branch === null) {
      throw new GitServiceError('unsafe-state', 'Comparison requires a current branch; detached HEAD is not supported.');
    }
    const logResult = await this.result(['--literal-pathspecs', 'log', '--first-parent', '--follow',
      `-n${limit + 1}`, `--format=%H%x00%an%x00%ae%x00%aI%x00%s%x00%B%x00`,
      state.head, '--', initialPath], signal);
    if (logResult.status !== 0) {
      if (!(await this.headState(signal)).head) return { entries: [], hasMore: false };
      throw new GitServiceError('git-failed', 'Cannot retrieve file history.');
    }
    const tokens = logResult.stdout.toString('utf8').split('\0');
    const entries: FileRevision[] = [];
    let currentPath = initialPath;
    for (let i = 0; i + 5 < tokens.length; i += 6) {
      const revision = tokens[i].replace(/^\n/, '');
      if (!HASH.test(revision)) {
        throw new GitServiceError('unavailable', 'Git returned an invalid history record.');
      }
      if (entries.length === limit) return { entries, hasMore: true };
      entries.push({ revision, path: currentPath, author: tokens[i + 1], email: tokens[i + 2],
        authoredAt: tokens[i + 3], subject: tokens[i + 4], message: tokens[i + 5].trimEnd() });
      const diff = await this.git(['diff-tree', '--root', '--first-parent', '-r', '-M',
        '--no-commit-id', '--name-status', '-z', revision], signal);
      for (const change of parseChanges(diff)) {
        if (change.status.startsWith('R') && change.path === currentPath && change.previousPath) {
          currentPath = change.previousPath;
          break;
        }
      }
    }
    return { entries, hasMore: false };
  }

  async getCurrentRevision(filePath: string, signal?: AbortSignal): Promise<FileRevision> {
    const currentPath = checkedPath(filePath);
    const state = await this.headState(signal);
    if (state.branch === null || state.head === null) {
      throw new GitServiceError('unsafe-state', 'Comparison requires a current branch; detached HEAD is not supported.');
    }
    const output = await this.git(
      ['log', '-1', '--format=%H%x00%an%x00%ae%x00%aI%x00%s%x00%B%x00', state.head],
      signal,
    );
    const [revision, author, email, authoredAt, subject, message] = output.toString('utf8').split('\0');
    if (!HASH.test(revision) || subject === undefined) {
      throw new GitServiceError('unavailable', 'Git returned an invalid HEAD record.');
    }
    return { revision, path: currentPath, author, email, authoredAt, subject, message: message.trimEnd() };
  }

  async getCurrentBranchState(signal?: AbortSignal): Promise<{ branch: string; head: string }> {
    const state = await this.headState(signal);
    if (state.branch === null || state.head === null) {
      throw new GitServiceError('unsafe-state', 'Comparison requires a current branch; detached HEAD is not supported.');
    }
    return { branch: state.branch, head: state.head };
  }

  /** Return configured remote URLs for trusted-host discovery without invoking a shell. */
  async listRemoteUrls(signal?: AbortSignal): Promise<readonly string[]> {
    const result = await this.result(
      ['config', '--null', '--get-regexp', '^remote\\..*\\.url$'],
      signal,
    );
    if (result.status === 1 && result.stdout.length === 0) {
      return [];
    }
    if (result.status !== 0) {
      throw new GitServiceError('git-failed', 'Cannot inspect configured Git remotes.');
    }

    let records: string[];
    try {
      records = new TextDecoder('utf-8', { fatal: true })
        .decode(result.stdout)
        .split('\0')
        .filter((record) => record.length > 0);
    } catch {
      throw new GitServiceError('unavailable', 'Git returned invalid remote configuration.');
    }
    return records.map((record) => {
      const separator = record.indexOf('\n');
      if (separator <= 0 || separator === record.length - 1) {
        throw new GitServiceError('unavailable', 'Git returned invalid remote configuration.');
      }
      return record.slice(separator + 1);
    });
  }

  /** Read an immutable commit/path blob; a missing path is an error, never an empty blob. */
  async readBlob(revision: string, filePath: string, signal?: AbortSignal): Promise<Buffer> {
    if (!HASH.test(revision)) throw new GitServiceError('invalid-argument', 'A full hexadecimal commit ID is required.');
    const target = checkedPath(filePath);
    const revisionType = (await this.git(['cat-file', '-t', revision], signal)).toString('ascii').trim();
    if (revisionType !== 'commit') throw new GitServiceError('invalid-argument', 'Revision must identify a commit.');
    const entry = await this.git(['--literal-pathspecs', 'ls-tree', '-z', '--full-tree', revision, '--', target], signal);
    if (!entry.length) throw new GitServiceError('missing-blob', 'The path does not exist in this revision.');
    const tab = entry.indexOf(9);
    const header = tab < 0 ? '' : entry.subarray(0, tab).toString('ascii');
    const match = /^\d{6} blob ([0-9a-f]{40}(?:[0-9a-f]{24})?)$/.exec(header);
    if (!match) throw new GitServiceError('missing-blob', 'The path is not a blob.');
    const object = match[1];
    const size = Number((await this.git(['cat-file', '-s', object], signal)).toString('ascii').trim());
    if (!Number.isSafeInteger(size) || size < 0 || size > MAX_BLOB) {
      throw new GitServiceError('output-limit', 'Blob exceeds the supported size.');
    }
    return this.git(['cat-file', 'blob', object], signal);
  }

  /** Prepare a confirmation. Caller must reject unsaved buffers before preparing AND committing. */
  async prepareCommit(message: string, hasUnsavedBuffers: boolean, signal?: AbortSignal): Promise<CommitPreview> {
    if (typeof message !== 'string' || !message.trim() || message.includes('\0') || message.length > 65536) {
      throw new GitServiceError('invalid-argument', 'A nonempty commit message of at most 65536 characters is required.');
    }
    if (hasUnsavedBuffers !== false) throw new GitServiceError('unsafe-state', 'Save or close unsaved buffers before committing.');
    return this.withLockedIndex(signal, async (indexFile, indexBytes) => {
      await this.assertSafeState(signal);
      const state = await this.headState(signal);
      const env = { GIT_INDEX_FILE: indexFile };
      const changes = parseChanges(await this.git(['diff', '--cached', '--name-status', '-z', '-M'], signal, env));
      if (!changes.length) throw new GitServiceError('unsafe-state', 'There are no staged changes.');
      const tree = (await this.git(['write-tree'], signal, env)).toString('ascii').trim();
      const preview: CommitPreview = { token: randomUUID(), repository: this.root, branch: state.branch,
        head: state.head, changes, message };
      // Keep an independent copy; callers cannot modify the operation through the preview.
      this.pending.clear();
      this.pending.set(preview.token, { preview: structuredClone(preview), tree, indexHash: digest(indexBytes) });
      return preview;
    });
  }

  /** Explicit confirmation is mandatory. Never stages or invokes push. Runs git commit
   * with an isolated copy of the confirmed index, while holding the real index lock.
   * Existing hooks are refused (not bypassed): arbitrary hooks can stage different
   * content or perform remote actions. Signing is delegated to Git. Non-cooperating
   * processes modifying repository files directly are not protected by Git's index lock.
   */
  async commitPrepared(token: string, confirmed: boolean, hasUnsavedBuffers: boolean,
    signal?: AbortSignal): Promise<{ revision: string }> {
    const prepared = this.pending.get(token);
    this.pending.delete(token);
    if (!prepared || confirmed !== true) throw new GitServiceError('unsafe-state', 'Commit was not confirmed or the preview expired.');
    if (hasUnsavedBuffers !== false) throw new GitServiceError('unsafe-state', 'Unsaved buffers prevent committing.');
    return this.withLockedIndex(signal, async (indexFile, indexBytes) => {
      if (digest(indexBytes) !== prepared.indexHash) throw new GitServiceError('stale', 'The index changed after confirmation.');
      await this.assertSafeState(signal);
      const state = await this.headState(signal);
      if (state.branch !== prepared.preview.branch || state.head !== prepared.preview.head) {
        throw new GitServiceError('stale', 'HEAD changed after confirmation.');
      }
      const tree = (await this.git(['write-tree'], signal, { GIT_INDEX_FILE: indexFile })).toString('ascii').trim();
      if (tree !== prepared.tree) throw new GitServiceError('stale', 'The staged tree changed after confirmation.');
      if (signal?.aborted) throw new GitServiceError('cancelled', 'Git operation cancelled.');
      // Do not cancel once commit begins: killing Git can leave an uncertain outcome.
      try {
        await this.git(['commit', '--file=-', '--cleanup=verbatim'], undefined,
          { GIT_INDEX_FILE: indexFile }, prepared.preview.message);
      } catch {
        throw new GitServiceError('unavailable', 'Git did not confirm the commit; inspect history before retrying.');
      }
      const after = await this.headState();
      const revision = after.head;
      if (!revision || revision === state.head || after.branch !== state.branch) {
        throw new GitServiceError('unavailable', 'Commit outcome is uncertain; inspect Git history before retrying.');
      }
      const actualTree = (await this.git(['rev-parse', `${revision}^{tree}`])).toString('ascii').trim();
      if (actualTree !== tree) throw new GitServiceError('unavailable', 'Commit tree differs from the confirmed staged tree; inspect history.');
      return { revision };
    });
  }

  private async gitPath(name: string, signal?: AbortSignal): Promise<string> {
    const result = withoutFinalNewline(await this.git(['rev-parse', '--git-path', name], signal));
    return path.resolve(this.root, result);
  }

  private async withLockedIndex<T>(signal: AbortSignal | undefined,
    action: (indexFile: string, bytes: Buffer) => Promise<T>): Promise<T> {
    const index = await this.gitPath('index', signal);
    const indexFile = `${index}.lock`;
    let lock: fs.FileHandle;
    try { lock = await fs.open(indexFile, 'wx'); } catch {
      throw new GitServiceError('stale', 'The Git index is locked or unavailable.');
    }
    let open = true;
    try {
      let bytes: Buffer;
      try { bytes = await fs.readFile(index); } catch {
        throw new GitServiceError('unsafe-state', 'The index is missing or unreadable.');
      }
      await lock.writeFile(bytes);
      await lock.close();
      open = false;
      return await action(indexFile, bytes);
    } finally {
      if (open) await lock.close();
      await fs.unlink(indexFile);
    }
  }

  private async headState(signal?: AbortSignal): Promise<{ branch: string | null; head: string | null }> {
    const branchResult = await this.result(['symbolic-ref', '--quiet', 'HEAD'], signal);
    if (branchResult.status !== 0 && branchResult.status !== 1) throw new GitServiceError('git-failed', 'Cannot inspect HEAD.');
    const headResult = await this.result(['rev-parse', '--verify', 'HEAD'], signal);
    const ref = branchResult.status === 0 ? branchResult.stdout.toString('utf8').trim() : null;
    if (ref !== null && !ref.startsWith('refs/heads/')) throw new GitServiceError('unsafe-state', 'HEAD does not point to a local branch.');
    const branch = ref === null ? null : ref.slice('refs/heads/'.length);
    const head = headResult.status === 0 ? headResult.stdout.toString('ascii').trim() : null;
    if ((!head && !branch) || (head !== null && !HASH.test(head))) throw new GitServiceError('unavailable', 'Cannot resolve HEAD.');
    return { branch, head };
  }

  private async assertSafeState(signal?: AbortSignal): Promise<void> {
    for (const name of ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'REVERT_HEAD', 'rebase-merge', 'rebase-apply', 'sequencer']) {
      if (await exists(await this.gitPath(name, signal))) throw new GitServiceError('unsafe-state', 'An in-progress Git operation must be finished first.');
    }
    let hooks: string[];
    try { hooks = await fs.readdir(await this.gitPath('hooks', signal)); } catch (error) {
      if (['ENOENT', 'ENOTDIR'].includes((error as Error & { code?: string }).code ?? '')) return;
      throw new GitServiceError('unavailable', 'Cannot inspect Git hooks.');
    }
    if (hooks.some(name => !name.endsWith('.sample'))) {
      throw new GitServiceError('unsafe-state', 'Configured Git hooks are not supported by this backend.');
    }
  }
}

function checkedPath(value: string): string {
  if (typeof value !== 'string' || !value || value.includes('\0') || path.isAbsolute(value) || path.win32.isAbsolute(value) ||
      value.split(/[\\/]/).some(part => part === '..' || part === '')) {
    throw new GitServiceError('invalid-argument', 'A repository-relative file path is required.');
  }
  return path.sep === '\\' ? value.replace(/\\/g, '/') : value;
}

function parseChanges(buffer: Buffer): StagedChange[] {
  let text: string;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(buffer); } catch {
    throw new GitServiceError('unavailable', 'Git returned a path that is not valid UTF-8.');
  }
  const fields = text.split('\0');
  const changes: StagedChange[] = [];
  for (let i = 0; i < fields.length && fields[i];) {
    const status = fields[i++];
    const first = fields[i++];
    if (first === undefined) throw new GitServiceError('unavailable', 'Invalid Git change record.');
    if (/^[RC]/.test(status)) {
      const next = fields[i++];
      if (next === undefined) throw new GitServiceError('unavailable', 'Invalid Git rename record.');
      changes.push({ status, path: next, previousPath: first });
    } else changes.push({ status, path: first });
  }
  return changes;
}

function digest(bytes: Buffer): string { return createHash('sha256').update(bytes).digest('hex'); }
function withoutFinalNewline(bytes: Buffer): string { return bytes.toString('utf8').replace(/\r?\n$/, ''); }

async function exists(name: string): Promise<boolean> {
  try { await fs.lstat(name); return true; } catch (error) {
    if ((error as Error & { code?: string }).code === 'ENOENT') return false;
    throw new GitServiceError('unavailable', 'Cannot inspect Git state.');
  }
}

interface GitResult { status: number | null; stdout: Buffer; stderr: Buffer }

async function run(executable: string, cwd: string, args: string[], signal?: AbortSignal,
  extraEnv?: Record<string, string | undefined>, input?: string): Promise<GitResult> {
  if (signal?.aborted) throw new GitServiceError('cancelled', 'Git operation cancelled.');
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (key.toUpperCase().startsWith('GIT_')) delete env[key];
  Object.assign(env, { GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C' }, extraEnv);
  return new Promise((resolve, reject) => {
    const child = spawn(executable, ['-c', 'core.fsmonitor=false', ...args], { cwd, env, shell: false, windowsHide: true });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let size = 0;
    let failure: GitServiceError | undefined;
    const abort = (): void => { failure = new GitServiceError('cancelled', 'Git operation cancelled.'); child.kill(); };
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
    const collect = (target: Buffer[]) => (chunk: Buffer): void => {
      size += chunk.length;
      if (size > OUTPUT_LIMIT) {
        failure = new GitServiceError('output-limit', 'Git output exceeded the limit.');
        child.kill();
      } else target.push(chunk);
    };
    child.stdout.on('data', collect(out));
    child.stderr.on('data', collect(err));
    child.on('error', (error: Error & { code?: string }) => {
      failure = new GitServiceError(error.code === 'ENOENT' ? 'missing-git' : 'unavailable', 'Unable to start Git.');
    });
    child.on('close', status => {
      signal?.removeEventListener('abort', abort);
      if (failure) reject(failure);
      else resolve({ status, stdout: Buffer.concat(out), stderr: Buffer.concat(err) });
    });
    child.stdin.on('error', () => { /* Child exit is reported by close. */ });
    child.stdin.end(input);
  });
}
