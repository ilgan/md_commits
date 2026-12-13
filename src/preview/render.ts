import MarkdownIt, { type Token } from 'markdown-it';

export interface RenderContext {
  documentUri: string;
  path: string;
  revision: string;
}

export interface SourceBlock {
  blockId: string;
  path: string;
  revision: string;
  startLine: number;
  endLine: number;
  tokenType: string;
  approximate: boolean;
}

export interface RenderedMarkdown {
  html: string;
  blocks: SourceBlock[];
}

const markdown = new MarkdownIt({
  html: false,
  linkify: false,
  breaks: false,
  typographer: false,
});

const externallyOpenableProtocols = new Set(['http:', 'https:', 'mailto:']);

export function getExternalUrl(value: string): string | undefined {
  if (value.length === 0 || value.length > 2048) {
    return undefined;
  }

  try {
    const url = new URL(value);
    if (!externallyOpenableProtocols.has(url.protocol)) {
      return undefined;
    }

    if (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      (url.username.length > 0 || url.password.length > 0)
    ) {
      return undefined;
    }
    return url.href;
  } catch {
    return undefined;
  }
}

markdown.validateLink = (value: string): boolean => {
  if (getExternalUrl(value)) {
    return true;
  }

  // Keep relative links parseable; the preview client deliberately does not navigate them.
  return !/^[a-z][a-z\d+.-]*:/i.test(value) && !value.startsWith('//');
};

markdown.renderer.rules.link_open = (tokens, index, options, env, renderer) => {
  const token = tokens[index];
  const externalUrl = getExternalUrl(String(token.attrGet('href') ?? ''));
  token.attrSet('href', '#');
  if (externalUrl) {
    token.attrSet('data-external-url', externalUrl);
    token.attrSet('aria-haspopup', 'dialog');
  } else {
    token.attrSet('data-preview-link', 'unavailable');
  }
  return renderer.renderToken(tokens, index, options);
};

markdown.renderer.rules.image = (tokens, index) => {
  const alt = tokens[index].content;
  const escapedAlt = markdown.utils.escapeHtml(alt);
  return `<span class="preview-image-placeholder" role="img" aria-label="${escapedAlt}">${escapedAlt || 'Image omitted'}</span>`;
};

function isMappedBlock(token: Token): boolean {
  return (
    token.map !== null &&
    token.map !== undefined &&
    token.map[1] > token.map[0] &&
    (token.nesting === 1 ||
      token.type === 'fence' ||
      token.type === 'code_block' ||
      token.type === 'html_block' ||
      token.type === 'hr')
  );
}

function addSourceAttributes(
  token: Token,
  block: SourceBlock,
): void {
  token.attrSet('data-block-id', block.blockId);
  token.attrSet('data-source-start', String(block.startLine));
  token.attrSet('data-source-end', String(block.endLine));
}

export function renderMarkdown(
  source: string,
  context: RenderContext,
): RenderedMarkdown {
  const tokens = markdown.parse(source, {});
  const blocks: SourceBlock[] = [];
  const lines = source.split(/\r\n|\n|\r/);

  for (const token of tokens) {
    if (!isMappedBlock(token)) {
      continue;
    }

    const map = token.map;
    if (!map) {
      continue;
    }
    let endOffset = map[1];
    while (endOffset > map[0] && lines[endOffset - 1]?.trim() === '') {
      endOffset -= 1;
    }
    if (endOffset <= map[0]) {
      continue;
    }
    const block: SourceBlock = {
      blockId: `block-${blocks.length + 1}`,
      path: context.path,
      revision: context.revision,
      startLine: map[0] + 1,
      endLine: endOffset,
      tokenType: token.type,
      approximate: token.type === 'list_item_open' || token.type === 'table_open',
    };
    addSourceAttributes(token, block);
    blocks.push(block);
  }

  return {
    html: markdown.renderer.render(tokens, markdown.options, {}),
    blocks,
  };
}

export function createUnmappedMarkdownRenderer(document: string): (source: string) => string {
  const environment: Record<string, unknown> = {};
  markdown.parse(document, environment);
  return (source) => markdown.render(source, environment);
}

export function renderUnmappedTokens(tokens: Token[]): string {
  return markdown.renderer.render(tokens, markdown.options, {});
}
