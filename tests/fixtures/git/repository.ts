import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';

/** Synthetic, local-only repository under the project; never uses a user's repository. */
export class TestRepository {
  readonly root = path.resolve('tests', 'fixtures', 'git', `repo-${randomUUID()}`);
  constructor() {
    mkdirSync(this.root, { recursive: true });
    this.git('init', '--quiet');
    this.git('config', 'user.name', 'Fixture Author');
    this.git('config', 'user.email', 'fixture@example.invalid');
    this.git('config', 'core.hooksPath', '.fixture-hooks');
    this.git('config', 'commit.gpgsign', 'false');
  }
  git(...args: string[]): string {
    const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: path.join(this.root, 'no-global-config'),
      GIT_TERMINAL_PROMPT: '0' };
    for (const key of Object.keys(env)) {
      if (key.startsWith('GIT_') && !['GIT_CONFIG_NOSYSTEM', 'GIT_CONFIG_GLOBAL', 'GIT_TERMINAL_PROMPT'].includes(key)) {
        delete env[key as keyof typeof env];
      }
    }
    return execFileSync('git', args, { cwd: this.root, env, encoding: 'utf8' }).trim();
  }
  write(name: string, value: string): void {
    const file = path.join(this.root, name);
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(file, value);
  }
  commit(message: string): string {
    this.git('add', '--all');
    this.git('commit', '--quiet', '-m', message);
    return this.git('rev-parse', 'HEAD');
  }
  dispose(): void { rmSync(this.root, { recursive: true, force: true }); }
}
