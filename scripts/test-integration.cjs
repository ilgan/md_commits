const fs = require('node:fs');
const path = require('node:path');
const { runTests } = require('@vscode/test-electron');

const root = path.resolve(__dirname, '..');
const extensionTestsPath = path.join(
  root,
  '.test-build',
  'tests',
  'integration',
  'index.js',
);

if (!fs.existsSync(extensionTestsPath)) {
  console.error(`Compiled integration entry point not found: ${extensionTestsPath}`);
  process.exit(1);
}

const runDirectory = path.join(
  root,
  '.vscode-test',
  `run-${process.pid}-${Date.now()}`,
);
const vscodeExecutablePath = process.env.VSCODE_EXECUTABLE_PATH;

async function main() {
  fs.mkdirSync(runDirectory, { recursive: true });
  try {
    await runTests({
      ...(vscodeExecutablePath ? { vscodeExecutablePath } : {}),
      version: process.env.VSCODE_TEST_VERSION || 'stable',
      extensionDevelopmentPath: root,
      extensionTestsPath,
      launchArgs: [
        '--disable-extensions',
        '--disable-gpu',
        `--user-data-dir=${path.join(runDirectory, 'user-data')}`,
        `--extensions-dir=${path.join(runDirectory, 'extensions')}`,
      ],
    });
    console.log('VS Code integration suite completed; the harness rejects zero tests.');
  } finally {
    fs.rmSync(runDirectory, { recursive: true, force: true });
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.stack : String(error));
  process.exitCode = 1;
});
