const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const yauzl = require('yauzl');

const root = path.resolve(__dirname, '..');
const input = process.argv[2];
if (!input) {
  console.error('Usage: node scripts/verify-vsix.cjs <path-to-vsix>');
  process.exit(2);
}
const vsixPath = path.resolve(root, input);

const expected = [
  'extension/package.json',
  'extension/readme.md',
  'extension/license.txt',
  'extension/changelog.md',
  'extension/privacy.md',
  'extension/third_party_notices.md',
  'extension/media/icon.png',
  'extension/dist/extension.js',
  'extension/dist/webview.js',
  'extension/dist/preview.css',
];
const forbidden = [
  /^extension\/(?:src|tests|scripts|docs|\.github|\.vscode)\//,
  /^extension\/node_modules\//,
  /^extension\/\./,
  /^extension\/.*\.(?:ts|map)$/,
  /^extension\/.*\.vsix$/,
  /(?:token|credential|secret|private[-_]?key)/i,
];

function openZip(file) {
  return new Promise((resolve, reject) => {
    yauzl.open(file, { lazyEntries: true, autoClose: true }, (error, zip) => {
      if (error) reject(error);
      else resolve(zip);
    });
  });
}

function readEntry(zip, entry) {
  return new Promise((resolve, reject) => {
    zip.openReadStream(entry, (error, stream) => {
      if (error) return reject(error);
      const chunks = [];
      stream.on('data', (chunk) => chunks.push(chunk));
      stream.on('error', reject);
      stream.on('end', () => resolve(Buffer.concat(chunks)));
    });
  });
}

async function main() {
  const bytes = fs.readFileSync(vsixPath);
  assert.ok(bytes.length > 0, 'VSIX is empty');
  const entries = new Map();
  const zip = await openZip(vsixPath);
  await new Promise((resolve, reject) => {
    zip.on('entry', (entry) => {
      entries.set(entry.fileName, entry);
      zip.readEntry();
    });
    zip.on('error', reject);
    zip.on('end', resolve);
    zip.readEntry();
  });

  const names = [...entries.keys()];
  const normalizedNames = names.map((name) => name.toLowerCase());
  for (const required of expected) assert.ok(normalizedNames.includes(required), `Missing ${required}`);
  for (const name of names) {
    assert.equal(forbidden.some((pattern) => pattern.test(name)), false, `Unexpected package entry: ${name}`);
  }

  const zipWithManifest = await openZip(vsixPath);
  let manifestBuffer;
  await new Promise((resolve, reject) => {
    zipWithManifest.on('entry', async (entry) => {
      try {
        if (entry.fileName.toLowerCase() === 'extension/package.json') {
          manifestBuffer = await readEntry(zipWithManifest, entry);
          zipWithManifest.readEntry();
        } else {
          zipWithManifest.readEntry();
        }
      } catch (error) {
        reject(error);
      }
    });
    zipWithManifest.on('error', reject);
    zipWithManifest.on('end', resolve);
    zipWithManifest.readEntry();
  });
  assert.ok(manifestBuffer, 'Packaged manifest could not be read');
  const manifest = JSON.parse(manifestBuffer.toString('utf8'));
  assert.equal(manifest.license, 'UNLICENSED');
  assert.equal(manifest.main, './dist/extension.js');
  assert.equal(manifest.repository.url, 'https://github.com/ilgan/md_commits.git');
  assert.equal(manifest.icon, 'media/icon.png');

  const checksum = crypto.createHash('sha256').update(bytes).digest('hex');
  console.log(`Verified ${path.basename(vsixPath)}: ${names.length} entries, SHA-256 ${checksum}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
