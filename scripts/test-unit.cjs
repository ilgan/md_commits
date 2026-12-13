const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const testsDirectory = path.join(root, '.test-build', 'tests', 'unit');

function findTests(directory) {
  if (!fs.existsSync(directory)) {
    return [];
  }

  return fs.readdirSync(directory, { withFileTypes: true })
    .flatMap((entry) => {
      const entryPath = path.join(directory, entry.name);
      return entry.isDirectory()
        ? findTests(entryPath)
        : entry.isFile() && entry.name.endsWith('.test.js')
          ? [entryPath]
          : [];
    })
    .sort();
}

const tests = findTests(testsDirectory);
if (tests.length === 0) {
  console.error('Unit test discovery found zero compiled tests.');
  process.exit(1);
}

const result = spawnSync(
  process.execPath,
  ['--test', '--test-reporter=tap', ...tests],
  { cwd: root, encoding: 'utf8' },
);

process.stdout.write(result.stdout ?? '');
process.stderr.write(result.stderr ?? '');

if (result.error) {
  console.error(`Unable to launch the unit test runner: ${result.error.message}`);
  process.exit(1);
}
if (result.status !== 0) {
  process.exit(result.status ?? 1);
}

const testCount = [...(result.stdout ?? '').matchAll(/^# tests (\d+)$/gm)]
  .reduce((total, match) => total + Number(match[1]), 0);
const passingCount = [...(result.stdout ?? '').matchAll(/^# pass (\d+)$/gm)]
  .reduce((total, match) => total + Number(match[1]), 0);
if (testCount === 0 || passingCount === 0) {
  console.error('Unit test runner requires at least one test and one passing assertion.');
  process.exit(1);
}
