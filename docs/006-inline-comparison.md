# Same-branch inline revision comparison

## Purpose

The preview compares the rendered Markdown for two selected commits in one
view. The target screen contains only a navigation bar, the comparison, and a
right-side commit-message column.

This document supersedes prior UI guidance that placed GitHub comments, comment
drafts, local commit controls, Previous/Next navigation, or additional sections
below the Markdown in the preview.

## Navigation and selection

1. Open a Markdown file in a trusted Git repository and run **Markdown History
   Preview: Open Preview**.
2. Resolve the repository's current branch.
3. Populate both the **Primary commit** and **Secondary commit** dropdowns from
   the same bounded history for that branch.
4. Select one primary and one secondary commit and render the comparison.
5. Read only the selected commit messages in the right-side column.

There is no cross-branch selector in this workflow. Dropdown options, defaults,
and comparison requests must all be constrained to commits on the same current
branch. If current-branch history cannot be determined safely, show an explicit
unavailable state rather than fall back to repository-wide history.

The selected values, not an implicit Previous/Next model, define the pair. The
exact branch-history ordering and defaults remain implementation details to be
validated; rename and merge behavior must preserve the current-branch
constraint.

## Screen layout

- **Navigation bar:** only revision-selection and required loading/status
  controls; includes the primary and secondary dropdown fields.
- **Markdown area:** one rendered comparison using the selected pair.
- **Right column:** selected commit messages only.

GitHub comments, local staging/commit controls, comment drafts, line-change
lists, footers, and every other section below the Markdown are removed from the
preview screen. At narrow widths, the screen may responsively arrange the
commit-message column, but it must remain a commit-message column and no hidden
section may reintroduce excluded content.

## Rendering

- Text found only in the primary revision is identified with a primary label
  and accessible visual treatment.
- Text found only in the secondary revision is identified with a secondary
  label and, for the existing presentation, red strikethrough.
- Shared text is unmarked.
- The marks describe the selected sides, not chronological addition/deletion
  semantics. Swapping the dropdown values swaps the meanings.
- Complex Markdown uses an honest block-level fallback rather than guessing how
  to merge structures. The result remains a rendered comparison, not raw diff
  output.

A missing file at either selected commit, unavailable blob, unsupported
comparison, or unsafe branch state produces an explicit error state.

## Right-side commit-message column

The column shows the selected primary and secondary commit messages with enough
commit identity to associate each message with its dropdown selection. It must
not contain:

- GitHub comments or comment actions.
- Local commit-message entry or commit controls.
- Descriptions inferred for individual line changes.
- Arbitrary annotation or below-Markdown content.

## Constraints

- Source files are not modified.
- Comparison is limited to the same current branch.
- No remote comment fetch, display, post, or local Git commit workflow belongs in
  this preview screen.
- Existing comparison size and rendering limits still apply.
- Accessibility validation is required for labels, dropdowns, keyboard order,
  screen readers, themes, and non-color version distinctions.

## Acceptance criteria

- Only the three approved screen regions are visible.
- Both commit selections are dropdown fields in the navigation bar.
- Both dropdowns contain only commits from the same current branch.
- No cross-branch comparison can be initiated.
- The rendered view reflects the selected pair.
- The right side contains only the corresponding commit messages.
- GitHub comment and local commit UI is absent in loading, success, empty, error,
  and responsive states.
- No additional content appears below the Markdown comparison.
