# Proposed technical stack and architecture

## Status and purpose

This is a **recommendation**, not an implementation or an approved product decision. The [project overview](001-project-overview.md) defines the requested behavior and unresolved scope. This document proposes a practical starting point for a publishable VS Code extension that renders Markdown alongside local Git history and relevant GitHub comments.

The repository currently contains documentation, not the extension described below. Choices, supported environments, and workflows require validation before implementation.

## Recommended stack

| Area | Recommendation | Rationale and limits |
| --- | --- | --- |
| Extension | TypeScript, VS Code Extension API, Node.js extension host | Native commands, webviews, workspace and authentication APIs; use the Node runtime provided by a selected VS Code version. Start with desktop/local and remote extension hosts that provide Git; browser-only support is unresolved. |
| Preview | VS Code webview with `markdown-it` and a small TypeScript client | A controlled view can combine rendered Markdown, comparison decorations and comments. `markdown-it` exposes source-map ranges for block tokens. Verify parity with VS Code Markdown features and extensions; do not assume built-in preview plugins work in a custom webview. |
| History and commits | Installed Git CLI via Node `child_process.spawn`, with argument arrays and no shell | Git provides history, object access and commits without a custom Git implementation. Requires Git and a repository accessible to the extension host; remote workspaces execute against the host repository, not necessarily the user's local machine. |
| Comparisons | `diff` library for line diffs, plus `markdown-it` token maps | Line-oriented hunks retain old/new coordinates for markup and comment placement. Validate performance, Unicode, newline and mapping behavior; do not treat a textual match as proof of identity. |
| GitHub | VS Code GitHub authentication provider and Octokit REST client | Reuse editor-managed sign-in and typed API access. Request only permissions required by the eventually selected comment operations; validate provider availability, repository access, rate limits and GitHub Enterprise support. |
| Build and tests | npm, TypeScript, esbuild, ESLint, Node test runner and `@vscode/test-electron` | Small build and fast unit tests, with actual VS Code integration tests for host and webview behavior. Pin dependencies in a lockfile; select supported VS Code and Node versions before release. |
| Packaging | `@vscode/vsce` and a VS Code extension manifest | Produce and validate a VSIX; publication destination and publisher identity remain open. |

Use the VS Code API for editor integration rather than depending on another extension's private API. A native Markdown preview alone is simpler but needs validation for the required integrated revision decorations and comment UI; the custom webview is recommended until that capability is demonstrated. A web extension, server backend, database, and automatic remote synchronization are not assumed.

## Scope and boundaries

- **Local Git history** is read from the repository accessible to the extension host. A local Git commit creates a commit object in that repository; neither operation requires GitHub.
- **GitHub comments** are remote resources. Commit comments and pull request review comments have different identifiers, permissions, anchors and API operations. Supported types, discovery and creation are open decisions; do not assume one covers the other.
- **User comments** need a chosen destination and lifecycle. A UI draft is not a posted GitHub comment; a successful post requires an explicit action and confirmed API response. Local persistence is not yet specified.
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
  github/
    githubService.ts                 # authentication and remote comment operations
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

`extension.ts` resolves the active Markdown document and repository, registers commands and owns service lifetimes. `previewPanel.ts` coordinates view state and asynchronous requests; the webview sends intents rather than invoking Git or GitHub directly. `gitService.ts` identifies revisions and retrieves immutable blobs; `comparison.ts` produces old/new line ranges. `githubService.ts` resolves a supported remote and normalizes comment metadata without losing original anchors. `render.ts` returns sanitized markup and source-range metadata. `protocol.ts` defines discriminated messages including request IDs and document/revision context so stale responses can be ignored.

## Proposed data flows

### Preview and source mapping

1. The user opens a Markdown file and invokes the preview. The host resolves the document URI and repository, then sends a view model for the selected working document or immutable revision. State must clearly identify which is shown; the treatment of unsaved edits in historical comparisons remains open.
2. Parse Markdown with source mapping enabled. Associate each renderable block with a revision, path and a one-based, inclusive source-line range; convert parser line offsets explicitly. Render safe HTML and send it with structured metadata to the webview. Links and local resources require controlled URI resolution.
3. Use those block ranges to place changes and comments. A block range is not necessarily a precise inline location: tables, nested lists, code fences, blank lines, HTML, and multi-line tokens need tests. If an exact location cannot be established, show an explicitly approximate or unanchored item rather than inventing a line.
4. Cancel or ignore outdated work when the document, revision or panel changes. Do not write rendered output or comparison markup back to the Markdown file.

### History, previous/next and go-back

1. Discover the repository root for the document and its repository-relative path. Fetch file history with Git and include commit ID, author, date and subject; paginate or otherwise bound large results. Handle an untracked file, initial commit and an unavailable path explicitly.
2. A selected history entry resolves to an immutable commit and file path at that revision. Retrieve both blobs for a comparison; do not use the working tree as a substitute if a blob is missing.
3. Recommended starting model: previous and next mean adjacent entries in a **displayed, explicitly ordered file-history list**, not necessarily Git parents or chronological neighbors on all branches. Go-back selects the preceding entry in that same list. Label both revisions and disable unavailable directions with an explanation. The precise ordering, traversal across merges/branches, rename following and whether go-back changes the comparison pair remain product decisions.
4. Test history across additions, deletions, renames, merges and roots. If a pair cannot be resolved under the chosen policy, show an unavailable comparison, not a fabricated empty file or success.

### Comparison, deletions and line mapping

1. Diff the old and new source text into line hunks with old and new coordinates, preserving revision and path on each side. Normalization of line endings, missing final newlines and encoding needs explicit tests. Additions are anchored to the new revision; deletions retain old revision coordinates. Do not map deleted lines to a current line as if they still existed.
2. Render both revision contexts with clearly labeled old/new versions. Recommend an old/new block presentation where removed content is rendered from the old source and visibly struck through, while additions are labeled and styled from the new source. This avoids inserting diff syntax into Markdown, which can break parsing or cross element boundaries. If an accessible inline rendering cannot be built for a Markdown construct, show a labeled source-text deletion rather than misleading formatted content.
3. Link a source line or range to a rendered block only when the token map supports it; preserve original comment anchors separately. When edits, moves, repeated text or renames make correspondence ambiguous, show the original revision and an unanchored/approximate state. The diff is a presentation aid, not authoritative comment relocation.
4. Use labels, patterns or icons as well as color, and strikethrough for deletion; expose equivalent text to assistive technology. Exact visual layout and treatment of unchanged content are open.

### GitHub comments and authentication

1. On a user request to load comments, resolve the configured remote to a supported GitHub host, owner and repository. No remote, an unsupported host, and an ambiguous remote are distinct states; let the user choose where necessary. Never send local content or credentials to an unverified endpoint.
2. Obtain a VS Code GitHub authentication session with the least permissions required by the selected operation. Avoid prompting for sign-in until needed. Keep tokens in the extension host, not the webview, repository, logs or settings; rely on VS Code's authentication provider for session management. Validate actual permissions for public/private repositories, read versus write and supported GitHub hosts before shipping.
3. Once supported comment types and context discovery are chosen, request the appropriate commit-comment and/or pull-request review-comment endpoints, following pagination. Review comments need a pull request context; a commit ID alone must not be treated as sufficient. Retain the API's original commit, path, line/side or diff anchor, author, timestamp and comment ID where provided.
4. Attach a comment to a revision and block only when its original anchor and the current comparison mapping justify it. Outdated, missing, ambiguous or non-line comments remain visible with their context and an honest unanchored label. A fetch failure or incomplete pagination is not an empty comment list.
5. If remote comment creation is selected, present destination, context and body before an explicit post. Use the corresponding API for that comment type and show success only after a response; surface permission, stale-anchor and validation failures. Do not retry a potentially completed post automatically after an uncertain network failure, since that could duplicate it.

### User comments and Git commits

1. The user writes a comment in context; until the destination and persistence policy are decided, treat it as an unsent draft and label it accordingly. Do not claim that a draft is saved across reloads or visible on GitHub.
2. Separately, a commit button opens a confirmation showing repository, branch or detached-HEAD state, selected/staged changes, unsaved editor state and proposed commit message. Recommend using the existing Git index as the initial candidate set, without silently staging other files. The final choice of scope, staging UX and save policy is open.
3. After explicit confirmation and a nonempty message, recheck repository state and run Git commit without a shell. Respect Git hooks and signing; surface failures and leave edits intact. Refresh history after success and report the resulting commit ID. A failed hook or changed index must not be reported as success; avoid overwriting the user's index or working tree.
4. Committing does **not** post a GitHub comment, push the branch, publish the extension, or imply any of those actions succeeded. Remote comment posting and any future push require separate explicit actions.

## Error handling and security

- Distinguish loading, empty, partial, unavailable, canceled and failed states. Report missing Git, non-repository files, unavailable blobs, history boundaries, authentication cancellation, authorization failures, offline requests, API rate limits and unsupported remotes with actionable messages. Preserve any usable local preview if remote comments fail.
- Validate all webview messages against the expected schema, current panel/document and allowed operation. Treat Markdown, filenames, commit metadata, GitHub comments and webview messages as untrusted. Never pass them through a shell; use Git argument arrays, a verified repository working directory and safe path/revision handling. Handle paths starting with `-` and unusual filenames safely.
- Disable raw Markdown HTML by default in the proposed renderer, sanitize any generated HTML, escape metadata and comment text, and apply a restrictive webview content security policy with local resources only and no inline scripts. Restrict resource roots; validate URL schemes and require an explicit action before opening external links. Review any future raw HTML, images or remote resources for privacy and script injection.
- Limit data returned to the webview; redact credentials and sensitive content from errors and logs. Do not execute Markdown or GitHub-provided commands. Respect workspace trust and avoid running Git or accessing a repository in untrusted contexts until the applicable VS Code trust policy is defined and tested.
- Bound subprocess output and rendering work, cancel obsolete requests, dispose panels and processes, and distinguish timeouts from empty results. Confirm behavior for binary/large files, symlinks, submodules and remote extension hosts.

## Accessibility

Use semantic controls with keyboard navigation, visible focus, accessible names and status/error announcements. Preserve readable heading and code-block structure. Apply VS Code theme variables and verify contrast, high-contrast themes and zoom. Version labels and deletion text must communicate meaning without color or strikethrough alone; test with screen readers and keyboard-only use. Final placement and navigation of comment threads need usability validation.

## Testing and release validation

- **Unit:** source ranges and parser edge cases; insertion/deletion/replacement hunks, duplicate lines, Unicode and line endings; anchor ambiguity; sanitized Markdown and message validation; mocked GitHub pagination, authentication, permissions, failures and uncertain post outcomes.
- **Integration:** run in VS Code against disposable Git repositories with initial commits, staged/unstaged and unsaved changes, renames, deletions, merges, history boundaries, hooks and failures. Check no accidental staging, lost edits, push or comment post; verify actual commit IDs and refresh behavior. Mock GitHub by default; separately validate selected real GitHub comment types and permissions in a dedicated test repository when authorized.
- **UI and security:** keyboard and screen-reader flows, theme contrast, deletion semantics, malicious Markdown/comment payloads, blocked links/resources, forged messages, large histories, cancellations and stale asynchronous responses.
- **Package:** build the extension, run tests, create and install a VSIX in a clean supported VS Code instance, and verify activation, webview assets and Git/auth behavior. Review manifest contributions, engine range, license, privacy disclosures, dependency licenses and VSIX contents. Select and validate the publishing target, publisher identity and its requirements before publishing; do not publish as part of testing without authorization.

## Decisions and follow-up

Before implementation or release, resolve:

1. Initial release boundary, supported VS Code versions, desktop/remote/web hosts, Git versions, GitHub.com versus Enterprise, and offline behavior.
2. History ordering and previous/next/go-back semantics across branches, merges, renames, deleted files and history endpoints.
3. Supported GitHub comment types, remote and pull request selection, reading and posting permissions, original/outdated anchor handling, draft persistence and comment UI.
4. Preview feature parity, exact layout, mapping precision and accessible fallback for complex Markdown; validate the proposed renderer and diff libraries with representative fixtures.
5. Commit scope, staging, unsaved buffers, concurrent index changes, hooks and signing; whether any separate push feature is desired.
6. Marketplace or other publication target, required metadata and privacy policy. Verify authentication, security and performance assumptions with prototypes rather than treating this proposal as evidence of support.

## Acceptance criteria

Subject to those decisions, an implementation of this proposal should:

- Render a labeled Markdown preview and show available Git history, authors and relevant supported GitHub comments without confusing unavailable data with empty results.
- Compare selected adjacent history entries and navigate back under the adopted policy, label both revisions, strike through deletions and avoid color-only distinctions.
- Preserve original revision and line context for changes and comments; identify ambiguous or unavailable mappings rather than asserting exact placement.
- Allow an explicit user comment action and a separate explicit Git commit action, reporting each result accurately without automatic posting or pushing.
- Pass the relevant mapping, Git, GitHub, security, accessibility and VSIX installation checks described above for the chosen supported environments.
