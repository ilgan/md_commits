# Project overview: Markdown history preview

## Status and purpose

This document defines the revised Markdown History Preview product scope. The
requirements below are targets; they do not by themselves prove that the
current implementation is complete or validated.

The preview helps a user compare two commits of the same Markdown file, on the
current Git branch, in a focused VS Code screen.

## Implementation status and results

The revised preview implementation is complete for the automated scope as of
2026-12-13:

| Phase | Status | Implemented result | Evidence |
| --- | --- | --- | --- |
| 1. Same-branch history | Complete | History is resolved from the current branch tip; detached HEAD is rejected; another branch's commits are excluded. | Unit tests cover sibling branches, branch state, full messages, renames, and detached HEAD. |
| 2. Two dropdowns | Complete | The top navigation contains only **Primary commit** and **Secondary commit** selectors; the opposite commit is disabled in each selector. | Protocol, session, and packaged-host assertions pass. |
| 3. Same-branch enforcement | Complete | The preview captures the branch and HEAD snapshot and stops rendering if either changes; selected revisions must come from the loaded branch list. | Session test verifies stale branch invalidation. |
| 4. Focused three-region layout | Complete | The webview contains navigation, one Markdown comparison, and the right commit-message column. GitHub and local-commit sections are absent. | Integration bundle assertions reject the removed section IDs and controls. |
| 5. Commit-message column | Complete | Primary and secondary columns show full multiline commit messages, author, date, abbreviated ID, and current-HEAD indication. | Git fixture verifies multiline/Unicode messages; rendering tests and type checks pass. |
| 6. Complete validation | Automated complete; manual pending | Typecheck, lint, build, unit tests, and extension-host smoke tests pass. | 71 unit tests and 1 integration test passed on 2026-12-13. Desktop keyboard, screen reader, zoom, theme, and visual release checks remain. |
| 7. Connector removal | Complete | No lines connect Markdown changes to commit messages. The right pane remains independent. | Bundle and source assertions reject connector markup and rendering code. |
| 8. Minimal message pane | Complete | Each right-pane card contains only the author's name and full commit message. IDs, dates and metadata labels are absent. | Bundle assertions reject commit revision/date rendering in the webview card path. |
| 9. Granular-change validation | Automated complete; manual pending | Plain paragraphs use inline word/character-level diffs; small comma, contraction and number edits mark only the changed phrase. | 76 unit tests and 1 extension-host test pass, including contractions, punctuation, numbers, line preservation and block fallbacks; desktop visual review remains manual. |

Known limitations remain intentionally explicit: detached HEAD is unavailable,
the current branch must remain unchanged while the preview is open, and a
comment or GitHub workflow is not part of this preview screen.

**2026-12-13 follow-up:** Markdown soft line breaks are now preserved as visible
`<br>` breaks in both normal and compared paragraphs. Regression coverage checks
LF and CRLF examples containing tracked-word changes across three source lines.

The comparison is a direct diff only between the selected secondary and primary
commits. Replacements within a paragraph use one position-aware multiline diff:
unchanged lines remain neutral, and deleted text remains beside its original
location instead of moving to the top. Whole blocks are marked only when the
selected pair has no safely mergeable plain-text counterpart.

## Preview screen

The preview screen contains only these three areas:

1. A navigation bar.
2. One rendered Markdown comparison.
3. A right-side column dedicated to commit messages.

No GitHub comments, local commit controls, or any other content below the
Markdown may appear on this screen. The right column is not a general comments
or annotation area.

Changed text is marked inline at its location. There are no visual lines
connecting Markdown changes to the right column. The right pane contains only
the author's name and full commit message.

## Intended user flow

1. The user opens a Markdown file in a Git repository and opens Markdown
   History Preview.
2. The extension resolves the current branch and lists eligible commits for the
   file from that branch only.
3. The navigation bar presents two dropdown fields: **Primary commit** and
   **Secondary commit**.
4. The user selects the two commits and compares their rendered Markdown in the
   main view.
5. The user reads the selected commits' messages in the dedicated right-side
   column.

The revision pair is limited to commits reachable on the same current branch.
The extension must not offer, silently select, or compare commits from another
branch.

## Requirements and constraints

- Render the comparison without modifying the source file.
- Populate both commit dropdowns from the same current-branch commit set.
- Clearly identify the primary and secondary selections with the commit ID and
  enough metadata to distinguish them.
- Keep comparison rendering and commit-message content separate.
- Distinguish version-only content without relying on color alone; retain
  strikethrough for deleted/secondary-only content where applicable.
- Treat unavailable blobs, missing files, detached HEAD, history failures, and
  branch ambiguities as explicit states; do not fabricate an empty comparison.
- Preserve accessible keyboard navigation, names, focus, and status messages
  for the two dropdowns and the comparison.
- Keep GitHub comment loading/posting and local commit actions outside the
  preview screen. They must not be rendered as navigation, columns, or sections
  below the Markdown.
- Do not automatically fetch or display remote content as part of this focused
  preview workflow.

The current-branch policy replaces the earlier product proposal for general
cross-branch traversal. Rename handling, first-parent versus all-reachable
ordering, merge handling, and detached-HEAD behavior require implementation
validation, but none may weaken the same-current-branch constraint.

## Non-goals for the preview screen

- GitHub comment threads, drafts, loading controls, or posting controls.
- Local staging, commit-message entry, commit confirmation, or commit buttons.
- A secondary panel, footer, line-change list, or any other section below the
  Markdown comparison.
- Cross-branch or all-repository comparison.
- Automatic push, publication, or remote writes.

## Decisions

1. The screen layout is limited to a navigation bar, rendered comparison, and
   right-side commit-message column.
2. The right-side column is dedicated to commit messages.
3. Navigation uses exactly two commit-selection dropdowns: one primary and one
   secondary.
4. Both selections are restricted to commits on the same current branch.
5. GitHub comments, local commit controls, and below-Markdown sections are
   excluded from the preview screen.
6. There are no connector lines between changed content and commit messages.
7. Commit-message cards contain only the author's name and full message.

## Open questions and validation

- What exact Git traversal supplies the current branch's bounded, ordered commit
  list while following supported file renames?
- How should detached HEAD be handled: disable comparison with an explanation,
  or use a narrowly defined equivalent policy?
- How are commits presented when the Markdown path did not exist at one
  revision, including additions, deletions, and renames?
- What defaults should the two dropdowns use when branch history is too short?

## Acceptance criteria

- Opening the preview displays only the navigation bar, Markdown comparison,
  and right-side commit-message column.
- No GitHub comment UI, local commit UI, or content below the comparison is
  present at any width or state, including loading, empty, and error states.
- The navigation bar contains a **Primary commit** dropdown and a **Secondary
  commit** dropdown and no revision-selection controls elsewhere.
- Every selectable commit in either dropdown belongs to the same current branch.
- A commit from another branch cannot be selected or compared.
- The comparison uses the selected primary and secondary revisions and does not
  modify the Markdown source.
- The right-side column displays commit messages for the selected pair and no
  GitHub comments or unrelated content.
- The right-side card contains only the committing author's name and the full
  commit message; commit IDs, dates and metadata labels are absent.
- Unchanged sentence content remains neutral; only changed phrases and
  characters are colored or struck through at their original position.
- Keyboard, focus, accessible labels, responsive layout, and non-color version
  distinctions are validated.
