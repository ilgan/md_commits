import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { renderMarkdown } from '../../src/preview/render';

const fixturePath = path.join(
  process.cwd(),
  'tests',
  'fixtures',
  'markdown',
  'render-cases.md',
);

test('maps Markdown blocks to one-based inclusive source lines', async () => {
  const source = await readFile(fixturePath, 'utf8');
  const context = {
    documentUri: 'file:///workspace/guide.md',
    path: 'guide.md',
    revision: 'working-tree',
  };
  const rendered = renderMarkdown(source, context);

  const heading = rendered.blocks.find((block) => block.tokenType === 'heading_open');
  const paragraph = rendered.blocks.find(
    (block) => block.tokenType === 'paragraph_open',
  );
  const listItem = rendered.blocks.find(
    (block) => block.tokenType === 'list_item_open',
  );
  const list = rendered.blocks.find(
    (block) => block.tokenType === 'bullet_list_open',
  );
  const table = rendered.blocks.find((block) => block.tokenType === 'table_open');
  const fence = rendered.blocks.find((block) => block.tokenType === 'fence');

  assert.deepEqual(
    [heading?.startLine, heading?.endLine],
    [1, 1],
  );
  assert.deepEqual(
    [paragraph?.startLine, paragraph?.endLine],
    [3, 4],
  );
  assert.deepEqual([list?.startLine, list?.endLine], [6, 9]);
  assert.deepEqual([table?.startLine, table?.endLine], [11, 13]);
  assert.deepEqual([fence?.startLine, fence?.endLine], [15, 17]);
  assert.equal(listItem?.approximate, true);
  assert.ok(rendered.blocks.every((block) => block.path === context.path));
  assert.ok(
    rendered.blocks.every((block) => block.revision === context.revision),
  );
  assert.ok(
    rendered.blocks.every(
      (block) =>
        Number.isInteger(block.startLine) &&
        Number.isInteger(block.endLine) &&
        block.startLine > 0 &&
        block.endLine >= block.startLine,
    ),
  );
  assert.match(rendered.html, /data-source-start="15" data-source-end="17"/);
});

test('preserves parser source ranges with CRLF and Unicode', () => {
  const source = '# Ω\n\nFirst line\nsecond line 🧭\n\n```txt\ncafé\n```'.replace(
    /\n/g,
    '\r\n',
  );
  const rendered = renderMarkdown(source, {
    documentUri: 'file:///workspace/unicode.md',
    path: 'unicode.md',
    revision: 'abc123',
  });
  const paragraph = rendered.blocks.find(
    (block) => block.tokenType === 'paragraph_open',
  );
  const fence = rendered.blocks.find((block) => block.tokenType === 'fence');

  assert.deepEqual([paragraph?.startLine, paragraph?.endLine], [3, 4]);
  assert.deepEqual([fence?.startLine, fence?.endLine], [6, 8]);
  assert.match(rendered.html, /Ω/);
  assert.match(rendered.html, /café/);
});

test('renders untrusted Markdown without raw HTML or remote image loads', async () => {
  const source = await readFile(fixturePath, 'utf8');
  const rendered = renderMarkdown(source, {
    documentUri: 'file:///workspace/guide.md',
    path: 'guide.md',
    revision: 'working-tree',
  });

  assert.doesNotMatch(rendered.html, /<script[\s>]/i);
  assert.doesNotMatch(rendered.html, /<img[\s>]/i);
  assert.match(rendered.html, /&lt;script&gt;/);
  assert.match(
    rendered.html,
    /data-external-url="https:\/\/example\.com\/path\?q=1&amp;x=2"/,
  );
  assert.doesNotMatch(rendered.html, /href="javascript:/i);
  assert.doesNotMatch(rendered.html, /data-external-url="javascript:/i);
  assert.match(rendered.html, /preview-image-placeholder/);
  assert.doesNotMatch(rendered.html, /src="https:\/\/example\.com\/image\.png"/);
});

test('keeps source content unchanged while rendering', () => {
  const source = '# Untouched\r\n\r\nText';
  const before = source;

  renderMarkdown(source, {
    documentUri: 'file:///workspace/unchanged.md',
    path: 'unchanged.md',
    revision: 'working-tree',
  });

  assert.equal(source, before);
});
