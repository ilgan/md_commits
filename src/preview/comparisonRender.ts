import { diffArrays, diffWordsWithSpace } from 'diff';
import MarkdownIt, { type Token } from 'markdown-it';
import { createUnmappedMarkdownRenderer, renderUnmappedTokens } from './render';

interface MarkdownBlock {
  source: string;
  startLine: number;
  endLine: number;
}

const parser = new MarkdownIt({ html: false });
const escape = parser.utils.escapeHtml;
const maxInlineLength = 20_000;

export class ComparisonRenderError extends Error {}

function blocks(source: string): MarkdownBlock[] {
  const lines = source.match(/[^\r\n]*(?:\r\n|\r|\n)|[^\r\n]+$/g) ?? [];
  const tokens = parser.parse(source, {});
  const result: MarkdownBlock[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const token = tokens[i];
    if (token.level !== 0 || !token.map || token.nesting === -1) continue;
    let end = token.map[1];
    while (end > token.map[0] && lines[end - 1]?.trim() === '') end--;
    result.push({
      source: lines.slice(token.map[0], token.map[1]).join(''),
      startLine: token.map[0] + 1,
      endLine: end,
    });
  }
  return result;
}

function comparisonRow(html: string, primary?: MarkdownBlock): string {
  const range = primary
    ? ` data-primary-start="${primary.startLine}" data-primary-end="${primary.endLine}"`
    : '';
  return `<div class="comparison-row"${range}><div class="comparison-row-content">${html}</div><aside class="comparison-row-notes" aria-label="Comments for this block"></aside></div>`;
}

function marked(kind: 'primary' | 'secondary', text: string): string {
  const label = kind === 'primary' ? 'Primary only: ' : 'Secondary only, removed: ';
  const tag = kind === 'primary' ? 'ins' : 'del';
  return `<${tag} class="comparison-${kind}"><span class="screen-reader-only">${label}</span>${escape(text)}</${tag}>`;
}

function changedBlock(
  block: MarkdownBlock,
  kind: 'primary' | 'secondary',
  render: (source: string) => string,
): string {
  const label = kind === 'primary' ? 'Primary only' : 'Secondary only, removed';
  return `<div class="comparison-block comparison-${kind}"><span class="screen-reader-only">${label}: </span>${render(block.source)}</div>`;
}

function renderStructuredPair(secondary: string, primary: string): string | undefined {
  if (secondary.length + primary.length > maxInlineLength) return undefined;
  const oldTokens = parser.parse(secondary, {});
  const newTokens = parser.parse(primary, {});
  if (oldTokens.length !== newTokens.length) return undefined;
  const textPairs: Array<{ old: Token; current: Token }> = [];
  for (let index = 0; index < oldTokens.length; index++) {
    const old = oldTokens[index];
    const current = newTokens[index];
    if (old.type !== current.type || old.tag !== current.tag ||
        old.nesting !== current.nesting || old.markup !== current.markup ||
        old.info !== current.info || old.hidden !== current.hidden ||
        JSON.stringify(old.attrs) !== JSON.stringify(current.attrs)) return undefined;
    if (old.type !== 'inline') {
      if (old.content !== current.content) return undefined;
      continue;
    }
    if (!old.children || !current.children || old.children.length !== current.children.length) {
      return undefined;
    }
    for (let childIndex = 0; childIndex < old.children.length; childIndex++) {
      const oldChild = old.children[childIndex];
      const newChild = current.children[childIndex];
      if (oldChild.type !== newChild.type ||
          !['text', 'softbreak', 'hardbreak'].includes(oldChild.type)) return undefined;
      if (oldChild.type === 'text') textPairs.push({ old: oldChild, current: newChild });
    }
  }
  if (!textPairs.some(({ old, current }) => old.content !== current.content)) return undefined;
  for (const { old, current } of textPairs) {
    if (old.content === current.content) continue;
    const changes = diffWordsWithSpace(old.content, current.content, {
      timeout: 1000,
      maxEditLength: 10_000,
    });
    if (!changes) throw new ComparisonRenderError('Inline comparison exceeded the computation limit.');
    current.type = 'html_inline';
    current.content = changes.map((change) => change.removed
      ? marked('secondary', change.value)
      : change.added ? marked('primary', change.value) : escape(change.value)).join('');
  }
  return renderUnmappedTokens(newTokens);
}

function pairedBlocks(
  secondary: MarkdownBlock,
  primary: MarkdownBlock,
  renderSecondary: (source: string) => string,
  renderPrimary: (source: string) => string,
): string {
  const structured = renderStructuredPair(secondary.source, primary.source);
  if (structured !== undefined) return structured;
  return changedBlock(secondary, 'secondary', renderSecondary) +
    changedBlock(primary, 'primary', renderPrimary);
}

/** Render an unanchored, safe comparison; source coordinates are not inferred. */
export function renderComparison(secondaryText: string, primaryText: string): string {
  const secondary = blocks(secondaryText);
  const primary = blocks(primaryText);
  const renderSecondary = createUnmappedMarkdownRenderer(secondaryText);
  const renderPrimary = createUnmappedMarkdownRenderer(primaryText);
  const secondaryHtml = new Map(secondary.map((block) => [block, renderSecondary(block.source)]));
  const primaryHtml = new Map(primary.map((block) => [block, renderPrimary(block.source)]));
  const changes = diffArrays(secondary, primary, {
    comparator: (a, b) => a.source === b.source && secondaryHtml.get(a) === primaryHtml.get(b),
    timeout: 1000,
    maxEditLength: 10_000,
  });
  if (!changes) throw new ComparisonRenderError('Markdown comparison exceeded the computation limit.');

  const parts: string[] = [];
  for (let i = 0; i < changes.length; i++) {
    const change = changes[i];
    if (!change.added && !change.removed) {
      // diffArrays supplies unchanged items from the primary array.
      parts.push(...change.value.map((block) => comparisonRow(renderPrimary(block.source), block)));
      continue;
    }
    const removed = change.removed ? change.value : [];
    const next = changes[i + 1];
    const added = change.added ? change.value : next?.added ? next.value : [];
    if (change.removed && next?.added) i++;
    const count = Math.max(removed.length, added.length);
    for (let index = 0; index < count; index++) {
      const oldBlock = removed[index];
      const newBlock = added[index];
      const content = oldBlock && newBlock
        ? pairedBlocks(oldBlock, newBlock, renderSecondary, renderPrimary)
        : oldBlock ? changedBlock(oldBlock, 'secondary', renderSecondary)
          : changedBlock(newBlock, 'primary', renderPrimary);
      parts.push(comparisonRow(content, newBlock));
    }
  }
  const html = parts.join('');
  if (html.length > 5_000_000) throw new ComparisonRenderError('Rendered comparison exceeds the size limit.');
  return html;
}
