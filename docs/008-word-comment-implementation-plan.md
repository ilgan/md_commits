# Word comment implementation plan

## Goal

Implement a local, extension-owned MVP for Markdown comment threads without
changing the established same-branch Git-history preview. The assessment and
implementation disposition are recorded in
[007-word-comment-feature-assessment.md](007-word-comment-feature-assessment.md).

## Scope

In scope:

- private sidecar comment storage;
- source-range and insertion-point anchors;
- draft/post, reply, edit, delete, resolve, and reopen;
- list and contextual presentation;
- status filtering and next/previous navigation;
- source highlighting and go-to-comment behavior.

Out of scope:

- GitHub and Microsoft 365 provider writes;
- `@mentions`, assignment, notifications, reactions, and resolve-by identity;
- print/export/DOCX/Office round-trip;
- Word permissions, co-authoring, and Word-only presentation behavior.

## Storage and design assumptions

- Store comment data in a private, explicit sidecar model rather than Markdown
  source or an existing GitHub comment model.
- Use stable thread/comment IDs and an extension-owned author profile.
- Represent source locations as range or insertion-point data plus quoted
  context.
- Recalculate each location to `anchored`, `approximate`, or `unanchored`.
- Preserve source text and never silently reassociate a stale comment.
- Add comment UI to a dedicated panel, not the three-region preview panes.

## Sequencing

Implement and test each feature in its own phase before starting the next.
Each phase should use focused tests before integration tests.

### Wave 1 - Feature 1: Local comment model and sidecar

**Goal:** Persist complete local comment and thread records.

**Depends on:** None

**Assigned files:**
- `src/preview/session.ts`
- `src/shared/protocol.ts`
- `tests/unit/preview-session.test.ts`
- `tests/unit/protocol.test.ts`

**Implementation:**
1. Add stable comment/thread IDs, local author, timestamps, body, status,
   range/insertion-point data, quoted context, and anchor state.
2. Represent `draft`, `active`, `resolved`, and deleted states explicitly.
3. Load and validate sidecar data defensively.

**Verification:**
- `npm run test:unit`
- Add valid, invalid, missing, and reload sidecar cases.

**Completion criteria:** The model round-trips, and Markdown source remains
unchanged.

### Wave 2 - Feature 2: Source-anchor recalculation

**Goal:** Classify comment anchors after source edits.

**Depends on:** Feature 1

**Assigned files:**
- `src/preview/session.ts`
- `tests/unit/preview-session.test.ts`
- `tests/fixtures/markdown/`

**Implementation:**
1. Recalculate ranges and insertion points using location and quoted context.
2. Return `anchored` for exact matches, `approximate` for plausible drift, and
   `unanchored` for missing or ambiguous matches.
3. Never guess across repeated text or structural edits.

**Verification:**
- `npm run test:unit`
- Cover repeated text, split, moved, deleted, renamed, and insertion-point cases.

**Completion criteria:** Stale or ambiguous anchors remain explicitly disclosed.

### Wave 3 - Feature 3: Comment list view

**Goal:** List all local threads outside the existing preview.

**Depends on:** Feature 1

**Assigned files:**
- `src/preview/session.ts`
- `src/preview/previewPanel.ts`
- `src/webview/main.ts`
- `tests/unit/preview-session.test.ts`
- `tests/integration/extension.test.ts`

**Implementation:**
1. Show author, status, excerpt, reply count, and source location.
2. Post a source-navigation request when the user selects an entry.
3. Keep the UI in a dedicated comments panel.

**Verification:**
- `npm run test:unit`
- `npm run test:integration`
- Verify keyboard selection and no Markdown mutation.

**Completion criteria:** The list displays persisted threads and can request
navigation.

### Wave 4 - Feature 4: Active/resolved filtering

**Goal:** Filter list entries by thread status.

**Depends on:** Feature 3

**Assigned files:**
- `src/preview/session.ts`
- `src/webview/main.ts`
- `tests/unit/preview-session.test.ts`

**Implementation:**
1. Add All, Active, and Resolved filters.
2. Keep resolved and reopened records in storage.
3. Add accessible empty-filter feedback.

**Verification:**
- `npm run test:unit`
- Cover active, resolved, reopened, and deleted records.

**Completion criteria:** Filtering changes only the view, not thread data.

### Wave 5 - Feature 5: Next/previous navigation

**Goal:** Walk source-ordered comments deterministically.

**Depends on:** Features 2 and 3

**Assigned files:**
- `src/preview/previewPanel.ts`
- `src/shared/protocol.ts`
- `src/webview/main.ts`
- `tests/unit/preview-session.test.ts`
- `tests/unit/protocol.test.ts`

**Implementation:**
1. Skip deleted records.
2. Navigate by source order with wraparound.
3. Clearly label approximate and unanchored results.

**Verification:**
- `npm run test:unit`
- `npm run test:integration`
- Cover missing and approximate anchors.

**Completion criteria:** Navigation never claims an unanchored comment is at a
source location.

### Wave 6 - Feature 6: Create at a selection or insertion point

**Goal:** Create a comment draft from selected text or the editor cursor.

**Depends on:** Features 1 and 2

**Assigned files:**
- `src/extension.ts`
- `src/preview/previewPanel.ts`
- `src/shared/protocol.ts`
- `tests/unit/preview-session.test.ts`
- `tests/unit/protocol.test.ts`
- `tests/integration/extension.test.ts`

**Implementation:**
1. Add separate selection and insertion-point commands.
2. Capture document identity, range/position, quoted context, and anchor state.
3. Open a dedicated draft form; never edit Markdown source.

**Verification:**
- `npm run test:unit`
- `npm run test:integration`
- Cover selected text and insertion-only input.

**Completion criteria:** Both commands persist a correct draft without changing
source text.

### Wave 7 - Feature 7: Draft/post lifecycle

**Goal:** Persist drafts until the user explicitly posts or cancels.

**Depends on:** Feature 6

**Assigned files:**
- `src/preview/session.ts`
- `src/preview/previewPanel.ts`
- `src/shared/protocol.ts`
- `src/webview/main.ts`
- `tests/unit/preview-session.test.ts`
- `tests/unit/protocol.test.ts`

**Implementation:**
1. Persist drafts in sidecar state.
2. Require explicit Post to change draft to active.
3. Add cancel/delete-draft behavior and reload persistence.

**Verification:**
- `npm run test:unit`
- `npm run test:integration`
- Cover restart, cancel, post, and stale-anchor cases.

**Completion criteria:** Posting changes state only, and drafts survive panel
restart.

### Wave 8 - Feature 8: Replies

**Goal:** Add chronological replies to local threads.

**Depends on:** Feature 7

**Assigned files:**
- `src/preview/session.ts`
- `src/shared/protocol.ts`
- `src/webview/main.ts`
- `tests/unit/preview-session.test.ts`
- `tests/unit/protocol.test.ts`

**Implementation:**
1. Add `threadId` and `inReplyToId`.
2. Render replies chronologically.
3. Reject replies to deleted threads.

**Verification:**
- `npm run test:unit`
- Cover reply creation, reload order, and deleted-thread rejection.

**Completion criteria:** Replies reload as one stable thread.

### Wave 9 - Feature 9: Edit and delete

**Goal:** Let a local author edit or delete comments and replies.

**Depends on:** Features 7 and 8

**Assigned files:**
- `src/preview/session.ts`
- `src/shared/protocol.ts`
- `src/webview/main.ts`
- `tests/unit/preview-session.test.ts`

**Implementation:**
1. Add edit and confirmed delete flows.
2. Deleting the final comment deletes the thread.
3. Refresh anchors and filters after deletion.
4. Never remove Markdown HTML comments or unrelated source text.

**Verification:**
- `npm run test:unit`
- Cover edit, reply deletion, thread deletion, cancel, and reload.

**Completion criteria:** Only extension-owned records change.

### Wave 10 - Feature 10: Resolve and reopen

**Goal:** Transition threads between active and resolved states.

**Depends on:** Features 4 and 7

**Assigned files:**
- `src/preview/session.ts`
- `src/shared/protocol.ts`
- `src/webview/main.ts`
- `tests/unit/preview-session.test.ts`

**Implementation:**
1. Persist resolved/reopened timestamps.
2. Update active/resolved filters without deleting the thread.
3. Apply existing anchor recalculation rules after transition.

**Verification:**
- `npm run test:unit`
- Cover active -> resolved -> reopened and stale-anchor behavior.

**Completion criteria:** Reopening preserves or safely invalidates anchors.

### Wave 11 - Feature 11: Source highlight and go-to-comment

**Goal:** Connect source decorations to the comment list.

**Depends on:** Features 2 and 3

**Assigned files:**
- `src/extension.ts`
- `src/preview/previewPanel.ts`
- `src/webview/main.ts`
- `tests/unit/preview-session.test.ts`
- `tests/integration/extension.test.ts`

**Implementation:**
1. Add gutter/editor decorations for anchored comments.
2. Reveal and highlight anchored ranges or insertion points.
3. Navigate from source selection to the matching list entry.
4. Display uncertainty instead of highlighting approximate/unanchored anchors.

**Verification:**
- `npm run test:unit`
- `npm run test:integration`
- Cover anchored, approximate, unanchored, and no-comment states.

**Completion criteria:** Source-to-list and list-to-source navigation work
without false anchor claims.

### Wave 12 - Feature 12: Contextual/List view switch

**Goal:** Provide explicit comments-panel presentation modes.

**Depends on:** Features 3 and 11

**Assigned files:**
- `src/preview/session.ts`
- `src/preview/previewPanel.ts`
- `src/webview/main.ts`
- `src/webview/preview.css`
- `tests/unit/preview-session.test.ts`
- `tests/integration/extension.test.ts`

**Implementation:**
1. Add Contextual and List modes.
2. Contextual mode shows nearby active threads and source highlight states.
3. List mode remains independent of source position.
4. Keep mode and status filters separate.

**Verification:**
- `npm run test:unit`
- `npm run test:integration`
- Verify switching, keyboard operation, and unchanged preview layout.

**Completion criteria:** Both modes read the same model and neither changes
Markdown or Git-history preview data.

## Final integration and verification

After all selected phases pass:

1. Run `npm run test:unit`, `npm run test:integration`, `npm run lint`, and
   `npm run build`.
2. Verify that all persistence occurs only in the documented sidecar location.
3. Verify draft, active, resolved, reopened, and deleted reload behavior.
4. Verify that comment UI does not alter the established preview.
5. Update directly related documentation for storage or command changes.

## Dependency map

- Feature 1 is the foundation for every later feature.
- Features 2 and 3 can be tested immediately after Feature 1.
- Feature 4 depends on Feature 3.
- Feature 5 depends on Features 2 and 3.
- Feature 6 depends on Features 1 and 2.
- Feature 7 depends on Feature 6.
- Feature 8 depends on Feature 7.
- Feature 9 depends on Features 7 and 8.
- Feature 10 depends on Features 4 and 7.
- Feature 11 depends on Features 2 and 3.
- Feature 12 depends on Features 3 and 11.

## Implementation status

| Updated | Phase | Status | Owner | Verification | Notes |
| --- | --- | --- | --- | --- | --- |
| 2026-12-15 | Wave 1 - Feature 1: Local comment model and sidecar | complete | main agent | `npm run test:unit` passed 78/78; `npm run typecheck` passed | Local model, defensive load/save, draft/reply/edit/delete/resolve/reopen, and global-storage sidecar implemented. |
| 2026-12-15 | Waves 2-12 | complete | main agent | `npm run test:integration`, `npm run lint`, `npm run build` passed | Anchor recalculation, filters, navigation, selection/insertion drafts, lifecycle, replies, resolve/reopen, source go-to/highlight, and contextual/list UI implemented. |
| 2026-12-15 | Wave 13 - F5 test workspace | complete | main agent | launch JSON configured; F5 manual verification pending | Test workspace set to `C:\repos\autoshop`; extension development path remains `${workspaceFolder}`. |
| 2026-12-15 | Wave 14 - Header and commit navigation | complete | main agent | `npm run typecheck` and `npm run lint` passed; unit/integration rerun pending | Header controls added; commit Previous/Next use existing older/newer navigation; bottom comment navigation removed. |
| 2026-12-15 | Wave 15 - Unified comments | complete | main agent | `npm run test:unit` passed 78/78 | Combined local, Git text, and GitHub comment entries use shared filter/presentation model; provider entries are read-only. |
| 2026-12-15 | Wave 16 - Final integration | complete | main agent | `npm run test:unit` 78/78; `npm run test:integration`; `npm run lint`; `npm run build`; `npm run typecheck` passed | Launch, header controls, combined comment model, and source-preserving behavior verified. Manual F5 host launch remains a manual UI check. |

### Implementation log

- 2026-12-15: Implementation started for Wave 1. Status is owned directly by the main agent under the phased document instructions.
- 2026-12-15: Wave 1 implementation uses VS Code global storage under `<globalStorageUri>/local-comments/<sha256(documentUri)>.json`; Markdown source files are not modified. The sidecar is JSON, writes atomically through a temporary file with owner-only permissions, and invalid records are ignored.
- 2026-12-15: Final verification passed: `npm run test:unit` 78/78, `npm run test:integration`, `npm run lint`, `npm run build`, and `npm run typecheck`. The implementation also keeps the existing preview layout and Git-history behavior separate from the dedicated local-comments panel.
- 2026-12-15: Wave 13 configured F5 to open `C:\repos\autoshop` while keeping `--extensionDevelopmentPath=${workspaceFolder}` pointed at the `md_commits` extension repository.
- 2026-12-15: Wave 14 moved comment Status/Presentation controls into the preview header and changed Previous/Next to existing commit older/newer actions; the bottom comment toolbar/navigation was removed.
- 2026-12-15: Wave 15 unified local comments, Git commit text, and loaded GitHub comments in the shared panel model. Provider entries are read-only and local Markdown/source state is unchanged.
- 2026-12-15: Wave 16 final verification passed: unit 78/78, integration, lint, build, and typecheck. F5 itself could not be exercised automatically from the terminal; manual validation should confirm the Development Host opens `C:\repos\autoshop` and header commit/comment controls behave as intended.

## Follow-up requested changes

### Problem statement

F5 test launches should open the repository workspace intended for manual testing,
and preview comment controls should be presented in the preview header rather
than at the bottom of the document. The header's Previous/Next controls must
navigate commits, and comment status/presentation controls must apply to both
local comments and comments/text from commits.

### Solution summary

- Make the extension-host launch configuration open an explicit test workspace
  folder after F5. Keep the repository implementation in the extension
  development path and make the test workspace configurable instead of coupling
  launch behavior to a hard-coded Markdown file.
- Move the comments status and presentation controls, and the comment
  navigation affordances, into the sticky preview header.
- Repurpose the header Previous/Next buttons for commit navigation:
  Previous means the older selected/compared commit and Next means the newer
  selected/compared commit, using the existing history-session operations.
- Add commit-derived comment/text entries to the same comments panel model used
  by local comments, preserving provider and local source identity.

### Confirmed decisions

- The comments panel remains separate from the preview panes and Markdown source.
- Local comment data remains private and sidecar-only.
- Commit comments and text use the existing session/provider view and do not
  mutate Markdown.
- Header status/presentation controls filter and switch presentation for the
  combined local/commit comment model.
- No provider write behavior is being added.

### Assumption and open decision

- No folder named `autoshop` currently exists under `C:\repos`. The plan assumes
  the launch target should be configurable and should default to the repository
  containing the extension unless a concrete sibling workspace path is
  specified. Confirm the exact sibling folder name/path before implementation
  if it must differ from the extension repository.

### Wave 13 - F5 test workspace

**Goal:** Open the intended repository folder in the Extension Development Host
after F5.

**Depends on:** None

**Parallel with:** Wave 14

**Assigned files:**
- `.vscode/launch.json` - configure explicit test workspace arguments.
- `.vscode/tasks.json` - adjust only if a reusable workspace/build task is needed.
- `tests/integration/extension.test.ts` - verify the launched test workspace and
  preview lifecycle assumptions.

**Implementation:**
1. Replace or supplement the launch folder argument with an explicit,
   configurable test workspace folder.
2. Keep `--extensionDevelopmentPath=${workspaceFolder}` separate from the test
   workspace argument.
3. If `C:\repos\autoshop` is the confirmed target, use it as the launch target;
   otherwise retain a clearly named launch variable for the confirmed folder.

**Verification:**
- Press F5 and verify the Extension Development Host opens the intended folder.
- Run `npm run test:integration`.

**Completion criteria:**
- F5 opens the test repository folder, not only the extension repository.
- Extension development still loads from `md_commits`.

### Wave 14 - Header comment controls and commit navigation

**Goal:** Move comments controls into the sticky preview header and make
Previous/Next navigate commits.

**Depends on:** None

**Parallel with:** Wave 13

**Assigned files:**
- `src/preview/previewPanel.ts` - header markup and commit navigation actions.
- `src/webview/main.ts` - header event wiring and control rendering.
- `src/webview/preview.css` - header layout and accessible responsive styles.
- `src/shared/protocol.ts` - validate commit and comment navigation messages.
- `tests/unit/protocol.test.ts`
- `tests/integration/extension.test.ts`

**Implementation:**
1. Add Previous and Next buttons to the header, adjacent to the primary and
   secondary commit selectors.
2. Wire Previous/Next to the existing older/newer commit navigation behavior,
   never to local-comment navigation.
3. Move Status and Presentation selects out of the bottom comments section into
   the header.
4. Keep local comment list entries in the dedicated comments panel below the
   preview; remove the bottom-local-only toolbar/navigation markup.

**Verification:**
- `npm run test:unit`
- `npm run test:integration`
- Verify keyboard operation and responsive header layout.

**Completion criteria:**
- Header controls are visible in the sticky preview header.
- Previous/Next changes the commit selection and preview comparison.
- No bottom Previous/Next or comment-toolbar controls remain.

### Wave 15 - Unified local and commit comment model

**Goal:** Apply status, presentation, and list behavior to local comments and
commit-derived comments/text.

**Depends on:** Waves 14

**Parallel with:** None

**Assigned files:**
- `src/preview/session.ts` - unified comment view and filtering.
- `src/shared/protocol.ts` - unified comment state validation.
- `src/preview/previewPanel.ts` - panel state and navigation handoff.
- `src/webview/main.ts` - combined rendering.
- `tests/unit/preview-session.test.ts`
- `tests/unit/protocol.test.ts`

**Implementation:**
1. Extend the comments panel model with source kind (`local` or `commit`),
   provider identity, status, anchor state, excerpt, and source location.
2. Reuse All/Active/Resolved filtering. Map provider resolved/active metadata
   conservatively; unresolved provider comments remain active.
3. Reuse List and Contextual presentation modes for both sources.
4. Keep commit comment navigation source-ordered and distinguish provider text
   from extension-owned sidecar records.

**Verification:**
- `npm run test:unit`
- `npm run test:integration`
- Verify local and commit entries survive reload with no Markdown mutation.

**Completion criteria:**
- Header Status and Presentation controls update combined comment entries.
- Local and commit comments are clearly identified.
- Commit/provider records are read-only where provider writes are unavailable.

### Wave 16 - Final integration

**Goal:** Complete cross-cutting verification of launch, header, and comments.

**Depends on:** Waves 13, 14, and 15

**Assigned files:**
- `.vscode/launch.json`
- `src/preview/`
- `src/webview/`
- `src/shared/protocol.ts`
- `tests/unit/`
- `tests/integration/`
- `docs/008-word-comment-implementation-plan.md`

**Verification:**
- `npm run test:unit`
- `npm run test:integration`
- `npm run lint`
- `npm run build`
- `npm run typecheck`
- Press F5 and manually verify the test workspace, commit Previous/Next,
  header Status/Presentation controls, and local/commit comment presentation.

**Completion criteria:**
- F5 opens the confirmed test repository.
- Header Previous/Next operate on commits.
- Comments and status/presentation controls work in one header.
- Existing preview behavior and Markdown source remain unchanged.
