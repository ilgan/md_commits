import type { CommentView } from '../preview/session';

export interface AnnotationRange {
  startLine: number;
  endLine: number;
}

export function findCommentBlock(
  comment: CommentView,
  revision: string,
  path: string,
  ranges: readonly AnnotationRange[],
): number | undefined {
  if (comment.anchorState !== 'anchored' || comment.inReplyToId !== null ||
      comment.commitId?.toLowerCase() !== revision.toLowerCase() ||
      comment.path !== path || comment.side !== 'RIGHT' || comment.line === null ||
      (comment.startLine !== null && comment.startSide !== 'RIGHT')) {
    return undefined;
  }
  const start = comment.startLine ?? comment.line;
  if (start > comment.line) return undefined;
  const matches = ranges
    .map((range, index) => ({ range, index }))
    .filter(({ range }) => start >= range.startLine && comment.line! <= range.endLine);
  return matches.length === 1 ? matches[0].index : undefined;
}
