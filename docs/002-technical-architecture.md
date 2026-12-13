# Proposed technical stack and architecture

## Status and purpose

This is a **recommendation**, not evidence of implemented behavior. The
[project overview](001-project-overview.md) defines the revised product scope.
The architecture now targets a focused VS Code webview containing only
navigation, a same-branch rendered Markdown comparison, and a right-side
commit-message column. GitHub comment and local commit features are outside
that screen and must not be assumed to have preview UI.

The repository contains an in-progress extension as well as planning and
release documentation. Choices, supported environments, and the revised
preview workflow require implementation and validation.

## Recommended stack

| Area | Recommendation | Rationale and limits |
| --- | --- | --- |
| Extension | TypeScript, VS Code Extension API, Node.js extension host | Native commands, webviews, workspace and authentication APIs; use the Node runtime provided by a selected VS Code version. Start with desktop/local and remote extension hosts that provide Git; browser-only support is unresolved. |
| Preview | VS Code webview with `markdown-it` and a small TypeScript client | A controlled view can provide the three-region layout: navigation, rendered comparison, and commit messages. `markdown-it` exposes source-map ranges for block tokens. Verify parity with VS Code Markdown features and extensions; do not assume built-in preview plugins work in a custom webview. |
| History and commits | Installed Git CLI via Node `child_process.spawn`, with argument arrays and no shell | Git provides history, object access and commits without a custom Git implementation. Requires Git and a repository accessible to the extension host; remote workspaces execute against the host repository, not necessarily the user's local machine. |
| Comparisons | `diff` library for line diffs, plus `markdown-it` token maps | Line-oriented hunks retain primary/secondary coordinates and block mappings. Validate performance, Unicode, newline and mapping behavior; do not treat a textual match as proof of identity. |
| GitHub, if retained outside this preview | VS Code GitHub authentication provider and Octokit REST client | Not required by the revised preview. Any retained service must remain disconnected from this screen; request only permissions required by an explicitly selected future workflow. |
| Build and tests | npm, TypeScript, esbuild, ESLint, Node test runner and `@vscode/test-electron` | Small build and fast unit tests, with actual VS Code integration tests for host and webview behavior. Pin dependencies in a lockfile; select supported VS Code and Node versions before release. |
| Packaging | `@vscode/vsce` and a VS Code extension manifest | Produce and validate a VSIX; publication destination and publisher identity remain open. |

Use the VS Code API for editor integration rather than depending on another
extension's private API. A native Markdown preview needs validation for the
required integrated revision decorations; the custom webview is recommended
until that capability is demonstrated. A web extension, server backend,
database, and automatic remote synchronization are not assumed.

## Scope and boundaries

- **Local Git history** is read from the repository accessible to the extension host. A local Git commit creates a commit object in that repository; neither operation requires GitHub.
- **Preview UI exclusion:** GitHub comments, drafts, loading controls, local commit controls, and all content below the rendered Markdown are excluded from the preview screen. Existing or future services do not authorize corresponding preview UI.
- **Branch scope:** history options and comparison blobs must come from commits on the repository's same current branch. Repository-wide and other-branch history must not be presented as a fallback.
- **Publishing** the extension means distributing its VSIX to a chosen extension marketplace or other target. It is separate from posting GitHub comments and from committing changes. No Git push is automatic or implied.

## Components and proposed file tree

The following tree is **proposed, not implemented**. It is intentionally small; split files only when their responsibilities justify it. All tests are under `tests/`.

```text
package.json                         # extension contributions, scripts, dependencies
package-lock.json
tsconfig.json
esbuild.mjs
.vscodeignore                        # exclude source-only and development files from VSIX
src/
  extension.ts                       # activation, commands, disposal
  preview/
    previewPanel.ts                  # webview lifecycle and validated messages
    render.ts                        # Markdown rendering and source metadata
  git/
    gitService.ts                    # Git execution, history, blobs, explicit commit
    comparison.ts                    # line hunks, revision labels and mappings
  shared/
    protocol.ts                      # typed host/webview messages and view models
  webview/
    main.ts                          # interactions, navigation, accessible states
    preview.css                      # theme-aware preview and change styling
tests/
  unit/
    comparison.test.ts
    render.test.ts
    github-service.test.ts
  integration/
    extension.test.ts                # VS Code, temporary Git repositories and webview
  fixtures/
    markdown/                        # adversarial Markdown and diff examples
```

`extension.ts` resolves the active Markdown document and repository, registers
commands and owns service lifetimes. `previewPanel.ts` coordinates view state and
asynchronous requests; the webview sends intents rather than invoking Git
directly. `gitService.ts` resolves the current branch, supplies one commit set
for both dropdowns and retrieves immutable blobs; `comparison.ts` produces
primary/secondary line ranges. `render.ts` returns sanitized markup and
source-range metadata. `protocol.ts` defines discriminated messages including
request IDs and document/branch/revision context so stale or cross-branch
responses can be ignored.

## Proposed data flows

### Preview and source mapping

1. The user opens a Markdown file and invokes the preview. The host resolves the document URI and repository, then sends a view model for the selected working document or immutable revision. State must clearly identify which is shown; the treatment of unsaved edits in historical comparisons remains open.
2. Parse Markdown with source mapping enabled. Associate each renderable block with a revision, path and a one-based, inclusive source-line range; convert parser line offsets explicitly. Render safe HTML and send it with structured metadata to the webview. Links and local resources require controlled URI resolution.
3. Use those block ranges to place primary/secondary changes. A block range is
   not necessarily a precise inline location: tables, nested lists, code
   fences, blank lines, HTML, and multi-line tokens need tests. If an exact
   location cannot be established, use the documented block-level fallback
   rather than inventing a line.
4. Cancel or ignore outdated work when the document, revision or panel changes. Do not write rendered output or comparison markup back to the Markdown file.

### Same-branch history and two-dropdown navigation

1. Discover the repository root, repository-relative path, current branch, and
   an immutable branch-tip revision. Fetch a bounded file-history set from that
   branch only, including commit ID, author, date and subject. An untracked
   file, initial commit, detached HEAD, or unavailable path is an explicit
   state.
2. Populate the primary and secondary dropdowns from that exact same commit
   set. Never append commits from another branch or repository-wide `--all`
   history.
3. Resolve each selected entry to an immutable commit/path and retrieve both
   blobs. Do not substitute the working tree when a blob is missing.
4. Validate branch identity and revision membership again when a comparison
   request is handled; ignore stale responses after branch or selection changes.
5. Test additions, deletions, renames, merges and history roots. If the pair
   cannot be resolved under the current-branch policy, show an unavailable
   comparison rather than a fabricated file.

### Comparison, deletions and line mapping

1. Diff the old and new source text into line hunks with old and new coordinates, preserving revision and path on each side. Normalization of line endings, missing final newlines and encoding needs explicit tests. Additions are anchored to the new revision; deletions retain old revision coordinates. Do not map deleted lines to a current line as if they still existed.
2. Render both revision contexts with clearly labeled old/new versions. Recommend an old/new block presentation where removed content is rendered from the old source and visibly struck through, while additions are labeled and styled from the new source. This avoids inserting diff syntax into Markdown, which can break parsing or cross element boundaries. If an accessible inline rendering cannot be built for a Markdown construct, show a labeled source-text deletion rather than misleading formatted content.
3. Link a source line or range to a rendered block only when the token map
   supports it. When edits, moves, repeated text or renames make correspondence
   ambiguous, retain explicit revision context and use the approximate
   block-level fallback.
4. Use labels, patterns or icons as well as color, and strikethrough for deletion; expose equivalent text to assistive technology. Exact visual layout and treatment of unchanged content are open.

### Commit-message column

1. Associate each selected commit with its author, date, abbreviated ID and full
   commit subject/body as the UI policy permits.
2. Send only the selected pair's commit-message model to the webview.
3. Render the right column as a dedicated commit-message region. Do not mix it
   with GitHub comments, inferred line annotations, or local commit controls.

GitHub and local-commit services retained elsewhere in the repository are not
called by the preview layout unless a separate, future product requirement
explicitly introduces them.

## Error handling and security

- Distinguish loading, empty, partial, unavailable, canceled and failed states. Report missing Git, non-repository files, unavailable blobs, history boundaries, authentication cancellation, authorization failures, offline requests, API rate limits and unsupported remotes with actionable messages. Preserve any usable local preview if remote comments fail.
- Validate all webview messages against the expected schema, current panel/document and allowed operation. Treat Markdown, filenames, commit metadata, GitHub comments and webview messages as untrusted. Never pass them through a shell; use Git argument arrays, a verified repository working directory and safe path/revision handling. Handle paths starting with `-` and unusual filenames safely.
- Disable raw Markdown HTML by default in the proposed renderer, sanitize any generated HTML, escape metadata and comment text, and apply a restrictive webview content security policy with local resources only and no inline scripts. Restrict resource roots; validate URL schemes and require an explicit action before opening external links. Review any future raw HTML, images or remote resources for privacy and script injection.
- Limit data returned to the webview; redact credentials and sensitive content from errors and logs. Do not execute Markdown or GitHub-provided commands. Respect workspace trust and avoid running Git or accessing a repository in untrusted contexts until the applicable VS Code trust policy is defined and tested.
- Bound subprocess output and rendering work, cancel obsolete requests, dispose panels and processes, and distinguish timeouts from empty results. Confirm behavior for binary/large files, symlinks, submodules and remote extension hosts.

## Accessibility

Use semantic dropdowns and regions with keyboard navigation, visible focus,
accessible names and status/error announcements. Preserve readable heading and
code-block structure. Apply VS Code theme variables and verify contrast,
high-contrast themes and zoom. Version labels and deletion text must
communicate meaning without color or strikethrough alone; test with screen
readers and keyboard-only use. Verify responsive placement does not remove or
repurpose the commit-message column.

## Testing and release validation

- **Unit:** source ranges and parser edge cases; insertion/deletion/replacement hunks, duplicate lines, Unicode and line endings; anchor ambiguity; sanitized Markdown and message validation; mocked GitHub pagination, authentication, permissions, failures and uncertain post outcomes.
- **Integration:** run in VS Code against disposable Git repositories with initial commits, staged/unstaged and unsaved changes, renames, deletions, merges, history boundaries, hooks and failures. Check no accidental staging, lost edits, push or comment post; verify actual commit IDs and refresh behavior. Mock GitHub by default; separately validate selected real GitHub comment types and permissions in a dedicated test repository when authorized.
- **UI and security:** keyboard and screen-reader flows, theme contrast, deletion semantics, malicious Markdown/comment payloads, blocked links/resources, forged messages, large histories, cancellations and stale asynchronous responses.
- **Package:** build the extension, run tests, create and install a VSIX in a clean supported VS Code instance, and verify activation, webview assets and Git/auth behavior. Review manifest contributions, engine range, license, privacy disclosures, dependency licenses and VSIX contents. Select and validate the publishing target, publisher identity and its requirements before publishing; do not publish as part of testing without authorization.

## Decisions and follow-up

Before implementation or release, resolve:

1. Initial release boundary, supported VS Code versions, desktop/remote/web hosts, Git versions, GitHub.com versus Enterprise, and offline behavior.
2. Current-branch traversal and display ordering across merges, renames, deleted
   files, roots, and bounded history; define detached-HEAD behavior without
   permitting another-branch comparison.
3. Whether any GitHub or local-commit capability remains reachable outside this
   preview screen; no corresponding preview UI is approved.
4. Preview feature parity, exact layout, mapping precision and accessible fallback for complex Markdown; validate the proposed renderer and diff libraries with representative fixtures.
5. Commit scope, staging, unsaved buffers, concurrent index changes, hooks and signing; whether any separate push feature is desired.
6. Marketplace or other publication target, required metadata and privacy policy. Verify authentication, security and performance assumptions with prototypes rather than treating this proposal as evidence of support.

## Acceptance criteria

Subject to those decisions, an implementation of this proposal should:

- Render only the navigation bar, same-branch Markdown comparison, and
  right-side commit-message column.
- Offer exactly two revision dropdowns, both drawn from the same current-branch
  commit set, and reject cross-branch selections.
- Label both revisions, strike through secondary-only deletion content and avoid
  color-only distinctions.
- Preserve original revision and line context; identify ambiguous or
  unavailable mappings rather than asserting exact placement.
- Never show GitHub comments, local commit controls, or sections below the
  comparison in the preview.
- Pass the relevant mapping, Git, GitHub, security, accessibility and VSIX installation checks described above for the chosen supported environments.
