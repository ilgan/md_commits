import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { renderMarkdown } from '../../src/preview/render';
import { renderComparison } from '../../src/preview/comparisonRender';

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
  assert.match(rendered.html, /First line<br>\nsecond line 🧭/);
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

test('compares plain paragraphs inline and leaves shared text unmarked', () => {
  const html = renderComparison('The old word stays.\n', 'The new word stays.\n');
  assert.match(html, /data-primary-start="1" data-primary-end="1"/);
  assert.match(html, /<p>\s*The /);
  assert.match(html, /<del class="comparison-secondary">.*old<\/del>/);
  assert.match(html, /<ins class="comparison-primary">.*new<\/ins>/);
  assert.match(html, /word stays\.<\/p>/);
});

test('preserves single newlines between lines in rendered comparisons', () => {
  for (const newline of ['\n', '\r\n']) {
    const html = renderComparison(
      `README${newline}new line${newline}third line${newline}`,
      `README${newline}new line${newline}third line changed${newline}`,
    );
    assert.match(html, /README<br>\nnew line<br>\nthird line/);
    assert.match(html, /third line<ins class="comparison-primary"><span class="screen-reader-only">Primary only: <\/span> changed<\/ins>/);
  }
});

test('keeps unchanged lines neutral and renders middle deletions in place', () => {
  const html = renderComparison(
    'top\nkeep before\ndeleted middle\nkeep after\nbottom\n',
    'top\nkeep before\nkeep after\nbottom\n',
  );
  assert.match(html, /top<br>\nkeep before<br>\n/);
  assert.match(html, /<del class="comparison-secondary"><span class="screen-reader-only">Secondary only, removed: <\/span>deleted middle<br>\n<\/del>keep after<br>\n/);
  assert.doesNotMatch(html, /<ins class="comparison-primary">[^<]*(?:top|keep before|keep after|bottom)/);
  assert.ok(html.indexOf('keep before') < html.indexOf('deleted middle'));
  assert.ok(html.indexOf('deleted middle') < html.indexOf('keep after'));
});

test('marks only the selected secondary-to-primary differences', () => {
  const html = renderComparison(
    'readme\nnew line\nthird line\n',
    'README\nnew line\nthird line changed\n',
  );
  assert.match(html, /comparison-secondary/);
  assert.match(html, /comparison-primary/);
  assert.match(html, /new line<br>/);
  assert.doesNotMatch(html, /<ins class="comparison-primary">[^<]*README<br>\nnew line/);
  assert.match(html, /<ins class="comparison-primary"><span class="screen-reader-only">Primary only: <\/span> changed<\/ins>/);
});

test('marks contraction and punctuation changes at their exact position', () => {
  for (const [secondary, primary, removed, added] of [
    ['it is how it is', "it's how it is", 'it is', "it's"],
    ['It is exactly, how it is.', 'It is exactly how it is.', ',', ''],
    ['The value is 10.', 'The value is 11.', '0', '1'],
  ] as const) {
    const html = renderComparison(`${secondary}\n`, `${primary}\n`);
    const deletion = removed
      ? `<del class="comparison-secondary"><span class="screen-reader-only">Secondary only, removed: </span>${removed}</del>`
      : '';
    const insertion = added
      ? `<ins class="comparison-primary"><span class="screen-reader-only">Primary only: </span>${added}</ins>`
      : '';
    assert.equal((html.match(/comparison-block/g) ?? []).length, 0);
    if (deletion && removed !== 'it is' && removed !== '0') assert.ok(html.includes(deletion), html);
    if (insertion && added !== "it's") assert.ok(html.includes(insertion), html);
    if (removed === 'it is') {
      assert.ok(html.includes('<del class="comparison-secondary"><span class="screen-reader-only">Secondary only, removed: </span>it is</del>'), html);
      assert.ok(html.includes('<ins class="comparison-primary"><span class="screen-reader-only">Primary only: </span>it\'s</ins>'), html);
    }
    if (removed === '0') {
      assert.match(html, /is 1<del class="comparison-secondary">.*0<\/del><ins class="comparison-primary">.*1<\/ins>\./);
    }
    assert.ok(html.indexOf(deletion) <= html.indexOf(insertion) || !deletion || !insertion, html);
  }
});

test('marks a trailing period as the only change in a wrapped paragraph', () => {
  const secondary = [
    'This repository contains a modern, responsive website for Quiet Muffler & Brake, an automotive',
    'service shop. The repository describes its listed services, contact details, directions, and sharing tools.',
    '',
  ].join('\n');
  const primary = secondary.replace('tools.', 'tools');
  const html = renderComparison(secondary, primary);

  assert.equal((html.match(/comparison-block/g) ?? []).length, 0);
  assert.equal((html.match(/comparison-secondary/g) ?? []).length, 1);
  assert.equal((html.match(/comparison-primary/g) ?? []).length, 0);
  assert.match(html, /sharing tools<del class="comparison-secondary">.*\.<\/del>/);
  assert.match(html, /an automotive<br>\nservice shop/);
});

test('does not mark unchanged blocks', () => {
  const html = renderComparison('one\n\nsame\n', 'two\n\nsame\n');
  assert.equal((html.match(/class="comparison-row"/g) ?? []).length, 2);
  assert.match(html, /<p>same<\/p>/);
});

test('compares text inline inside unchanged list structure', () => {
  const html = renderComparison('- Tell me what you owned.\n', '- Tell me what you changed.\n');
  assert.match(html, /<li>Tell me what you /);
  assert.match(html, /<del class="comparison-secondary">.*owned<\/del>/);
  assert.match(html, /<ins class="comparison-primary">.*changed<\/ins>/);
  assert.match(html, /\.<\/li>/);
});

test('escapes untrusted text in inline comparisons', () => {
  const html = renderComparison('old <script>alert(1)</script>\n', 'new <script>alert(1)</script>\n');
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
});

test('renders rich Markdown changes as labeled blocks without trusting HTML', () => {
  const html = renderComparison(
    '- **old** <script>alert(1)</script>\n',
    '- **new** [link](https://example.com)\n',
  );
  assert.match(html, /comparison-secondary/);
  assert.match(html, /comparison-primary/);
  assert.match(html, /<strong>old<\/strong>/);
  assert.match(html, /<strong>new<\/strong>/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
  assert.doesNotMatch(html, /data-source-start/);
});

test('shows inserted and deleted blocks and preserves unchanged Markdown', () => {
  const html = renderComparison('# Heading\n\nremoved\n', '# Heading\n\nadded\n\n- item\n');
  assert.match(html, /<h1>Heading<\/h1>/);
  assert.match(html, /comparison-secondary/);
  assert.match(html, /comparison-primary/);
  assert.match(html, /<li>item<\/li>/);
});

test('resolves reference links using each complete revision', () => {
  const html = renderComparison(
    '[link][target]\n\n[target]: https://old.example\n',
    '[link][target]\n\n[target]: https://new.example\n',
  );
  assert.match(html, /data-external-url="https:\/\/old\.example\/"/);
  assert.match(html, /data-external-url="https:\/\/new\.example\/"/);
  assert.match(html, /comparison-secondary/);
  assert.match(html, /comparison-primary/);
});

test('marks primary block ranges after insertions and leaves secondary-only blocks unanchored', () => {
  const html = renderComparison('old only\n\nshared\n', 'new one\n\nnew two\n\nshared\n');
  const rows = [...html.matchAll(/<div class="comparison-row"([^>]*)>/g)].map((match) => match[1]);
  assert.equal(rows.length, 3);
  assert.match(rows[0], /data-primary-start="1" data-primary-end="1"/);
  assert.match(rows[1], /data-primary-start="3" data-primary-end="3"/);
  assert.match(rows[2], /data-primary-start="5" data-primary-end="5"/);
  const deleted = renderComparison('gone\n\nkept\n', 'kept\n');
  assert.match(deleted, /<div class="comparison-row"><div class="comparison-block comparison-secondary"/);
  assert.match(deleted, /data-primary-start="1" data-primary-end="1"/);
});
