import { diffArrays, diffWordsWithSpace } from 'diff';
import MarkdownIt, { type Token } from 'markdown-it';
import { createUnmappedMarkdownRenderer, renderUnmappedTokens } from './render';

interface MarkdownBlock {
  source: string;
  startLine: number;
  endLine: number;
}

const parser = new MarkdownIt({ html: false, breaks: true });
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
  return `<div class="comparison-row"${range}>${html}</div>`;
}

function marked(kind: 'primary' | 'secondary', text: string): string {
  const label = kind === 'primary' ? 'Primary only: ' : 'Secondary only, removed: ';
  const tag = kind === 'primary' ? 'ins' : 'del';
  return `<${tag} class="comparison-${kind}"><span class="screen-reader-only">${label}</span>${escapeWithBreaks(text)}</${tag}>`;
}

function escapeWithBreaks(value: string): string {
  return escape(value).replace(/\r\n|\r|\n/g, '<br>\n');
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
  const oldInline = plainInline(oldTokens);
  const newInline = plainInline(newTokens);
  if (oldInline && newInline && oldInline.tag === newInline.tag) {
    if (oldInline.content === newInline.content) return undefined;
    const changes = diffWordsWithSpace(oldInline.content, newInline.content, {
      timeout: 1000,
      maxEditLength: 10_000,
    });
    if (!changes) throw new ComparisonRenderError('Inline comparison exceeded the computation limit.');
    newInline.token.type = 'html_inline';
    newInline.token.content = inlineChangeMarkup(changes);
    return renderUnmappedTokens(newTokens);
  }
  if (oldTokens.length !== newTokens.length) return undefined;
  const textPairs: Array<{ old: Token; current: Token }> = [];
  const plainInlinePairs: Array<{ old: Token; current: Token }> = [];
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
      if (old.children?.every((child) => ['text', 'softbreak', 'hardbreak'].includes(child.type)) &&
          current.children?.every((child) => ['text', 'softbreak', 'hardbreak'].includes(child.type))) {
        plainInlinePairs.push({ old, current });
        continue;
      }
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
  if (plainInlinePairs.length > 0) {
    for (const { old, current } of plainInlinePairs) {
      const changes = diffWordsWithSpace(old.content, current.content, {
        timeout: 1000,
        maxEditLength: 10_000,
      });
      if (!changes) throw new ComparisonRenderError('Inline comparison exceeded the computation limit.');
      current.type = 'html_inline';
      current.content = inlineChangeMarkup(changes);
    }
    return renderUnmappedTokens(newTokens);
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
    current.content = inlineChangeMarkup(changes);
  }

  function plainInline(tokens: Token[]): { tag: string; token: Token; content: string } | undefined {
    if (tokens.length !== 3 || tokens[0].nesting !== 1 || tokens[2].nesting !== -1 ||
        tokens[1].type !== 'inline' ||
        !tokens[1].children?.every((child) =>
          ['text', 'softbreak', 'hardbreak'].includes(child.type))) {
      return undefined;
    }
    return {
      tag: tokens[0].tag,
      token: tokens[1],
      content: tokens[1].content,
    };
  }

  function inlineChangeMarkup(changes: ReturnType<typeof diffWordsWithSpace>): string {
    for (let index = 1; index < (changes?.length ?? 0) - 2; index++) {
      const previous = changes?.[index - 1];
      const added = changes?.[index];
      const separator = changes?.[index + 1];
      const removed = changes?.[index + 2];
      if (!added?.added || !/^['’]\p{L}+$/u.test(added.value) ||
          previous?.added || previous?.removed ||
          separator?.added || separator?.removed || !/^\s+$/.test(separator?.value ?? '') ||
          !removed?.removed) {
        continue;
      }
      const wordMatch = previous.value.match(/([^\s]+)(\s*)$/);
      if (!wordMatch) continue;
      const trailing = removed.value.match(/\s+$/)?.[0] ?? '';
      const oldWords = removed.value.slice(0, removed.value.length - trailing.length);
      return [
        ...(changes?.slice(0, index - 1) ?? []).map(renderChange),
        escapeWithBreaks(previous.value.slice(0, -wordMatch[0].length)),
        marked('secondary', `${wordMatch[1]}${wordMatch[2]}${separator.value}${oldWords}`),
        marked('primary', `${wordMatch[1]}${added.value}`),
        escapeWithBreaks(trailing),
        ...(changes?.slice(index + 3) ?? []).map(renderChange),
      ].join('');
    }
    return refinedChangeMarkup(changes ?? []);
  }

  function renderChange(change: { added?: boolean; removed?: boolean; value: string }): string {
    return change.removed
      ? marked('secondary', change.value)
      : change.added ? marked('primary', change.value) : escapeWithBreaks(change.value);
  }

  function refinedChangeMarkup(
    changes: Array<{ added?: boolean; removed?: boolean; value: string }>,
  ): string {
    const parts: string[] = [];
    for (let index = 0; index < changes.length; index++) {
      const first = changes[index];
      const second = changes[index + 1];
      if (!second || (!first.removed && !first.added) ||
          (first.removed && !second.added) || (first.added && !second.removed)) {
        parts.push(renderChange(first));
        continue;
      }
      const oldValue = first.removed ? first.value : second.value;
      const newValue = first.added ? first.value : second.value;
      if (/[\s\n\r]/.test(oldValue) || /[\s\n\r]/.test(newValue)) {
        parts.push(marked('secondary', oldValue), marked('primary', newValue));
        index++;
        continue;
      }
      let prefix = 0;
      while (prefix < oldValue.length && prefix < newValue.length &&
          oldValue[prefix] === newValue[prefix]) prefix++;
      let suffix = 0;
      while (suffix < oldValue.length - prefix && suffix < newValue.length - prefix &&
          oldValue[oldValue.length - 1 - suffix] === newValue[newValue.length - 1 - suffix]) {
        suffix++;
      }
      const oldMiddle = oldValue.slice(prefix, oldValue.length - suffix);
      const newMiddle = newValue.slice(prefix, newValue.length - suffix);
      if (prefix > 0 && Math.max(oldMiddle.length, newMiddle.length) <= 2) {
        parts.push(
          escapeWithBreaks(oldValue.slice(0, prefix)),
          marked('secondary', oldMiddle),
          marked('primary', newMiddle),
          escapeWithBreaks(oldValue.slice(oldValue.length - suffix)),
        );
      } else {
        parts.push(marked('secondary', oldValue), marked('primary', newValue));
      }
      index++;
    }
    return parts.join('');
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
