# Inline revision comparison

## What changed

The comparison now displays one Markdown view instead of two revision panes and
a separate line-change list. Text found only in the primary revision is green
and underlined; text found only in the secondary revision is red and struck
through. Text shared by both revisions is unmarked. The marks describe the
selected sides, not chronological additions and deletions: swapping the primary
and secondary revisions swaps their meanings.

## How to use it

1. Open a Markdown file in a trusted Git repository and run **Markdown History
   Preview: Open Preview**.
2. The primary defaults to the current branch's HEAD commit at the time history
   is loaded. The secondary defaults to the next displayed file-history entry.
   The header identifies both selections, their authors, dates, subjects and
   abbreviated IDs, and marks the loaded HEAD. The working-tree preview is
   separate; selected commits are not a claim that it is already being compared.
3. Use **Previous** and **Next** at the top to navigate the secondary while
   keeping the primary, or select a secondary from the dropdown. Choose a new
   primary by expanding Git history. Select **Compare selected revisions** to
   show the selected pair.
4. Use **Preview selected revision** or **Return to working tree** to leave
   comparison mode. GitHub actions still target the primary revision.

History remains bounded to 100 entries and follows first-parent file history,
with rename detection subject to Git's heuristics. HEAD is included even when
that commit did not change the file; the remaining entries are file-history
commits, not necessarily every commit on the branch. A missing file at either
selected revision produces an error instead of a comparison.

## Rendering and limits

- Text-only paragraphs, headings and structurally unchanged lists use word-level
  inline marks. Complex Markdown, including formatting, changed list structures,
  tables and code blocks, is
  rendered as separate marked secondary and primary blocks rather than
  guessing how to merge their structure. Reference links are resolved using
  their own revision.
- The view is a rendered Markdown comparison, not a raw-source diff.
  Whitespace-only changes between blocks and unused reference definitions may
  not be visible. No exact text selection is inferred for the mixed view; posting
  line comments still requires explicit provider-diff resolution.
- The right-hand column shows the selected commit subjects as commit-level
  messages, not as descriptions of individual changes. After GitHub comments
  are loaded, a comment appears next to a comparison block only when its
  primary-side commit, path and complete line range match exactly one block.
  This is a block-level indication, not an exact selection within the rendered
  text. Replies, unmatched, outdated, secondary-side and unanchored comments
  remain in the column without a claimed location. GitHub access still requires
  the existing explicit read workflow.
- Red and green marks also have strikethrough or underline, labels for screen
  readers, and forced-colors support. Screen-reader and theme validation remain
  manual release checks.
- Existing comparison size and computation limits still apply. The source files
  are not modified; working-tree content remains a separate preview.

For local checks, compare revisions with additions, removals, replacements,
renames, multiline text, links, lists and code, and repeat with the primary
older than the secondary. Check keyboard navigation and light, dark and
high-contrast themes. See [local testing](004-local-testing-publishing.md).
