const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { downloadAndUnzipVSCode } = require('@vscode/test-electron');

const root = path.resolve(__dirname, '..');
const vsix = path.resolve(root, process.argv[2] || 'artifacts/markdown-history-preview.vsix');
const runDirectory = path.join(root, '.vscode-test', `smoke-${process.pid}-${Date.now()}`);

function command(executable, args) {
  const invocation = process.platform === 'win32' && executable.toLowerCase().endsWith('.cmd')
    ? { executable: process.env.ComSpec || 'cmd.exe', args: ['/d', '/s', '/c', executable, ...args] }
    : { executable, args };
  const result = spawnSync(invocation.executable, invocation.args, {
    cwd: root,
    encoding: 'utf8',
    windowsHide: true,
    timeout: 120_000,
  });
  process.stdout.write(result.stdout || '');
  process.stderr.write(result.stderr || '');
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${path.basename(executable)} exited ${result.status}`);
  return `${result.stdout || ''}\n${result.stderr || ''}`;
}

async function main() {
  if (!fs.existsSync(vsix)) throw new Error(`VSIX not found: ${vsix}`);
  fs.mkdirSync(runDirectory, { recursive: true });
  const executable = process.env.VSCODE_EXECUTABLE_PATH ||
    await downloadAndUnzipVSCode(process.env.VSCODE_TEST_VERSION || '1.150.0');
  const windowsCli = process.platform === 'win32'
    ? path.join(path.dirname(executable), 'bin', 'code.cmd')
    : null;
  const cli = windowsCli && fs.existsSync(windowsCli) ? windowsCli : executable;
  const common = [
    `--user-data-dir=${path.join(runDirectory, 'user-data')}`,
    `--extensions-dir=${path.join(runDirectory, 'extensions')}`,
    '--disable-extensions',
  ];
  try {
    command(cli, [...common, '--install-extension', vsix, '--force']);
    const listed = command(cli, [...common, '--list-extensions', '--show-versions']);
    if (!listed.includes('mdcommits.markdown-history-preview@0.0.1')) {
      throw new Error('Installed VSIX extension ID/version was not listed');
    }
    const extensionRoot = path.join(
      runDirectory,
      'extensions',
      'mdcommits.markdown-history-preview-0.0.1',
    );
    if (!fs.existsSync(path.join(extensionRoot, 'dist', 'extension.js')) ||
      !fs.existsSync(path.join(extensionRoot, 'dist', 'webview.js')) ||
      !fs.existsSync(path.join(extensionRoot, 'dist', 'preview.css'))) {
      throw new Error('Installed extension is missing runtime assets');
    }
    console.log('Isolated VSIX install smoke check passed.');
  } finally {
    fs.rmSync(runDirectory, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack : String(error));
  process.exitCode = 1;
});
