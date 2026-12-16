# Phased implementation plan: Markdown history preview

## Status and operating rules

**Implementation in progress; not release-ready.** This is the central implementation plan for the [project overview](001-project-overview.md) and [technical architecture](002-technical-architecture.md). It does not approve their unresolved product choices. The separate [local testing and publishing guide](004-local-testing-publishing.md) defines release checks and publication procedures.

The scaffold, component services and initial integrated extension now exist. Some proposed work and release decisions remain incomplete; see the log below for verified results and limitations. No phase is complete merely because files exist or code compiles.

### Progress protocol

The coordinating agent owns this document. For every subtask it records status (`not started`, `in progress`, `blocked`, or `verified`), owner, dependencies, evidence, blockers, and exact verification results in the log below. Include date, command and working directory, environment, exit code or observed outcome, test counts where available, and links or paths to sanitized evidence. State exactly what was **not** tested. Record failures as failures, including subsequent fixes and reruns. Never mark work verified until its acceptance checks have actually passed; do not infer remote, accessibility, platform, or release validation from a mock or a build.

Workers report results to the coordinator rather than editing this central plan concurrently. Allocate each worker exclusive file ownership, record dependencies and interface contracts before work begins, and integrate changes serially. Shared manifest, lockfile, build configuration, protocol, fixtures and this plan have one owner at a time; coordinate changes rather than overwriting another worker's edits. Run integration checks after each merge of parallel work. Do not start a subtask against an unstable interface without an agreed stub or contract.

### Decision gates and safety

The product requirements were revised on 2026-12-13. These decisions supersede
earlier preview UI guidance that showed GitHub comments, local commit controls,
Previous/Next revision controls, or any content below the Markdown:

1. The preview screen contains only a navigation bar, the rendered Markdown
   comparison, and a right-side commit-message column.
2. The right side is dedicated to commit messages.
3. GitHub comments, local commit controls, and all other below-Markdown sections
   are excluded from the preview screen.
4. Navigation uses a **Primary commit** dropdown and a **Secondary commit**
   dropdown.
5. Both dropdowns and the resulting comparison are limited to commits on the
   same current branch.

Earlier 2026-12-12 decisions about GitHub and local commits remain historical
repository work only; they do not authorize preview UI. No cross-branch or
repository-wide fallback is allowed.

1. Before relying on specific versions or a release boundary, choose and record supported VS Code and Node versions, Git version/platforms, desktop versus remote hosts, offline behavior and initial scope. Node used for development and CI must be compatible with the selected VS Code extension-host runtime. Validate the recommendations in the architecture rather than treating them as established support.
2. Before history navigation is finalized, decide same-current-branch
   ordering and behavior for merges, renames, missing blobs, roots and
   detached HEAD. Previous/next and go-back are not part of the revised UI.
3. Any comment integration retained outside the preview is a separate product
   decision. It must not add comment UI, requests, or comment data to this
   preview screen.
4. Any local Git commit UX retained outside the preview is a separate product
   decision. It must not add controls or content to this screen.
5. Before release, decide publishing target and publisher identity, metadata, licensing and privacy disclosures, and document validated environments and any excluded scope. A reduced release requires an explicit product decision, not a silently omitted requested feature.

Use temporary repositories, synthetic content, local test identities, local-only hooks and mocked remote services by default. Never use a real user's working tree, credentials or sensitive content as a fixture. No real external posts, pushes, marketplace publication or other external writes without explicit authorization for that operation and target. Remote-host support and real GitHub access require separately authorized validation on the selected platform.

## Proposed structure and command contract

Phase 1 creates the full structure below, including minimal meaningful stubs or fixture README files where later work has not started. Empty scaffolding is **not** evidence that later features work. It may add narrowly justified files as work progresses; update this tree and the guide when commands or paths change.

```text
package.json                         # contributions, scripts, dependencies, engines
package-lock.json                    # generated by npm, committed with manifest
tsconfig.json                        # extension and webview type checking
tsconfig.test.json                   # compile tests and imports to .test-build/
eslint.config.mjs
esbuild.mjs                          # extension and webview bundles
.vscodeignore
.gitignore
.vscode/
  launch.json                        # extension development host
  tasks.json                         # build/watch tasks
src/
  extension.ts
  preview/previewPanel.ts
  preview/render.ts
  preview/session.ts
  git/gitService.ts
  git/comparison.ts
  github/githubService.ts
  github/commitDiff.ts
  github/vscodeGitHub.ts
  shared/protocol.ts
  webview/main.ts
  webview/preview.css
tests/
  unit/comparison.test.ts
  unit/render.test.ts
  unit/github-service.test.ts
  unit/github-line-comments.test.ts
  unit/vscode-github.test.ts
  unit/preview-session.test.ts
  unit/protocol.test.ts
  unit/git-service.test.ts
  integration/index.ts               # exports run() for VS Code test runner
  integration/extension.test.ts
  fixtures/markdown/README.md
  fixtures/git/README.md             # synthetic repository recipes, not a live repo
  fixtures/github/README.md           # synthetic API responses, never credentials
scripts/
  test-unit.cjs
  test-integration.cjs
  verify-vsix.cjs
  smoke-install.cjs
.github/workflows/ci.yml
LICENSE
CHANGELOG.md
PRIVACY.md
THIRD_PARTY_NOTICES.md
media/icon.png
docs/005-release-readiness.md
```

Deliver required root `README.md`, license, changelog and privacy information as their contents and applicability are decided; they are release deliverables, not claims they already exist. Generated `dist/`, `.test-build/`, `node_modules/`, downloaded test editors, logs and VSIX files are not source fixtures.

Implement and document this npm script interface in the root `package.json`; use a lockfile and compatible, pinned dependency versions. The actual dependency versions and VS Code engine range are decisions, not assumed facts.

| Script | Required behavior |
| --- | --- |
| `npm run typecheck` | Type-check extension, webview and test sources without emitting production files. |
| `npm run lint` | Run ESLint on maintained source, tests and scripts. |
| `npm run build` | Bundle the Node-host extension to `dist/extension.js` and browser webview to `dist/webview.js`; copy `src/webview/preview.css` to `dist/preview.css`. Exclude `vscode` from the host bundle. |
| `npm run watch` | Rebuild those assets on changes for the development host. |
| `npm run compile:tests` | Compile tests and their TypeScript imports to `.test-build/`, preserving the `tests/` path. |
| `npm run test:unit` | Compile tests, then run `scripts/test-unit.cjs`; the runner discovers compiled unit tests and invokes the Node test runner with explicit paths, failing if none are found. |
| `npm run test:integration` | Build and compile tests, then run `scripts/test-integration.cjs` to launch a supported desktop VS Code via `@vscode/test-electron`; the harness loads `.test-build/tests/integration/index.js` and fails on zero tests or any failure. |
| `npm test` | Run unit and VS Code integration tests; propagate failures. |
| `npm run package` | Invoke locally installed `vsce package`; forward additional CLI arguments, e.g. `npm run package -- --out artifacts/markdown-history.vsix`. This script neither publishes nor substitutes for tests. |
| `npm run verify:package` | Inspect a VSIX archive, reject unexpected entries, and assert packaged release metadata. |
| `npm run test:package` | Build, package, and inspect a release candidate without publishing. |
| `npm run test:install` | Build, package, inspect, and install into isolated VS Code profile directories; verify ID/version and runtime assets. |
| `npm run audit:prod` | Audit the locked production dependency tree at high severity. |

Use npm, TypeScript, esbuild, ESLint, `@vscode/test-electron`, `@vscode/vsce`, Node test facilities, `markdown-it`, `diff`, and Octokit as proposed in the architecture, with appropriate types and test dependencies. Validate compatibility, module formats and licenses. Unit tests must not import the runtime-only `vscode` module without an injected adapter or mock. Test compilation and the integration entry point must be compatible with the selected VS Code host; the webview bundle targets a browser, not Node. Package scripts and manifest `main` must match the generated paths, and packaged CSS/JS must resolve from the installed extension.

## Revised preview implementation phases

This numbered plan governs the updated product requirements. Each phase depends
on the preceding phase unless stated otherwise and must produce automated or
recorded manual evidence.

1. **Resolve same-branch history.**
   - **Depends on:** Phase 1 scaffold and current Git service.
   - Resolve the repository, active Markdown path, current branch and immutable
     branch tip.
   - Build one bounded, ordered commit set for the file from that branch only.
   - Define detached-HEAD and missing-path behavior.
   - **Acceptance:** fixture tests prove that neither dropdown receives a
     commit from another branch and that repository-wide fallback is absent.

2. **Replace revision navigation with two dropdowns.**
   - **Depends on:** phase 1 and the revised host/webview protocol.
   - Remove previous/next, go-back and alternate revision-selection surfaces.
   - Add semantic **Primary commit** and **Secondary commit** dropdown fields
     backed by the same commit list.
   - Validate selection membership before comparison and ignore stale branch or
     revision responses.
   - **Acceptance:** keyboard and protocol tests confirm labels, values,
     defaults, boundary behavior, and exact selection propagation.

3. **Enforce same-branch comparison.**
   - **Depends on:** phases 1–2.
   - Retrieve immutable blobs for only the selected revisions and render the
     primary/secondary comparison.
   - Reject missing, mismatched, stale, detached-HEAD, or cross-branch context.
   - **Acceptance:** disposable-repository tests cover normal, merge, rename,
     root, missing-file and sibling-branch cases without changing the working
     tree.

4. **Apply the three-region preview layout.**
   - **Depends on:** phases 2–3.
   - Keep the navigation bar, one rendered Markdown area, and right-side commit
     messages as the only visible regions.
   - Remove GitHub comment UI, local commit controls, and every section below
     the Markdown from all loading, success, empty and error states.
   - Preserve an honest responsive commit-message column at narrow widths.
   - **Acceptance:** integration assertions inspect the rendered DOM and
     screenshots verify that excluded controls and sections are absent.

5. **Dedicate the right column to commit messages.**
   - **Depends on:** phases 1 and 4.
   - Associate primary and secondary identity with the corresponding messages.
   - Remove comments, annotations, posting actions, inferred change descriptions
     and unrelated data from the column.
   - **Acceptance:** message rendering is correct for both selection directions,
     long/multiline messages and Unicode; no comment or commit-control text or
     markup is present.

6. **Validate the complete focused workflow.**
   - **Depends on:** phases 1–5 and the [local guide](004-local-testing-publishing.md).
   - Run typecheck, lint, build, unit tests, extension-host tests and manual
     desktop checks.
   - Validate keyboard order, screen readers, themes, zoom, responsive layout,
     branch changes, stale requests, errors and absent excluded UI.
   - **Acceptance:** the preview satisfies every revised acceptance criterion;
     exact commands, versions, test counts, exclusions and blockers are recorded
     in the evidence log before release review.

7. **Remove commit-message connectors.**
   - **Depends on:** the reviewed three-region layout.
   - Keep the Markdown and commit-message pane visually independent.
   - Remove connector SVG, path calculation, change-side metadata and resize
     behavior from the preview.
   - **Acceptance:** generated host markup and webview bundles contain no
     connector layer or connector rendering code; responsive layout is unaffected.

8. **Simplify the commit-message pane.**
   - **Depends on:** phase 5.
   - Show only the commit author's name and the full commit message in the
     right pane. Remove commit IDs, dates, primary/secondary labels, headings,
     and other commit metadata from the pane while retaining them in dropdown
     options where selection requires distinction.
   - **Acceptance:** DOM and integration assertions contain author and message
     only; the pane contains no ID, date, subject labels or GitHub/comment data.

9. **Validate granular inline changes and simplified messages.**
   - **Depends on:** phases 7–8 and the local testing guide.
   - Test contractions, punctuation, character, word and line changes; preserve
     unchanged surrounding sentences. Test multiline messages, Unicode names,
     responsive stacking, themes and keyboard/screen-reader behavior.
   - **Acceptance:** only changed spans are marked at their exact position, the
     rest of the paragraph is neutral, and connector markup is absent.

## Historical/general work packets

The following packets preserve prior implementation and release planning. They
do not override the revised preview phases above. Any packet involving a
comment or local-commit UI is excluded from the target preview screen unless a
new requirement explicitly restores it.

Each packet is independently assignable once its stated dependencies and interfaces are ready. Each phase delivers a runnable, testable increment; use the commands above plus the specific checks listed. Record exact outcomes in the progress log.

### Phase 1 — Full scaffold and executable baseline

**Depends on:** initial environment/toolchain decision gate. **Deliverables:** every proposed path above, dependency lock, VS Code development-host launch, test runners, fixture policy and CI baseline.

- **1.1 Structure and manifest:** Create the entire tree first. Add valid minimal files, a manifest with a deliberately selected extension ID, engines, activation/contribution placeholders and `main: ./dist/extension.js`, and ignore generated artifacts. Fixture directories contain instructions or synthetic samples, not private repositories. **Accept:** all listed paths exist; untouched features are clearly labeled unfinished; no generated or secret data is tracked.
- **1.2 Toolchain:** Define the script contract, dependencies and lockfile, TypeScript configurations, esbuild targets, CSS copy, lint rules and local VS Code launch/tasks. From a clean checkout run `npm ci`, `npm run typecheck`, `npm run lint`, and `npm run build`. **Accept:** each exits zero; `dist/extension.js`, `dist/webview.js`, and `dist/preview.css` exist; launching the extension development host loads the baseline without errors. Do not add a package script that publishes.
- **1.3 Tests and CI:** Add one meaningful baseline unit test and one VS Code extension-host smoke test, runners with failure and zero-test detection, and CI using the selected platform and versions. CI performs `npm ci`, typecheck, lint, build and `npm test`; configure a display server where desktop VS Code needs one. **Accept:** both suites execute and report nonzero test counts locally and in CI; intentionally failing a test makes the corresponding runner and CI fail, then restore and rerun successfully. CI configuration alone is not evidence that CI ran.

### Phase 2 — Preview, protocol and safety foundation

**Depends on:** Phase 1. **Deliverables:** a usable labeled Markdown preview, validated message boundary and safe rendering.

- **2.1 Lifecycle:** Register a command, resolve the active Markdown document, open/dispose a panel and report no-document or unsupported-file states. **Accept:** extension-host tests open and close the preview without modifying source; command contributions and disposal work.
- **2.2 Renderer and mapping:** Render representative Markdown with explicit revision/path and one-based inclusive block ranges; treat ambiguous inline mapping as approximate or unanchored. **Accept:** unit fixtures cover multiline blocks, nested lists, tables, fences, blank lines, Unicode and line endings; observed ranges are asserted and source remains unchanged.
- **2.3 Webview boundary:** Implement typed and runtime-validated messages with request/document/revision context, stale-result handling, restrictive CSP, local resource roots and escaped/sanitized content. Disable raw HTML by default; validate link schemes and require user action for external links. **Accept:** malicious Markdown/metadata, forged messages, resource/link attempts and stale replies cannot execute, cross contexts or alter files; tests exercise rejection and user-visible failure states.
- **2.4 UI baseline:** Supply keyboard-operable controls, semantic labels/status, theme-aware styling and understandable loading/empty/error states. **Accept:** keyboard and high-contrast checks are recorded; integration smoke test confirms bundled assets load in the development host.

### Phase 3 — Local Git history and comparisons

**Depends on:** Phase 2 and the same-branch history decision gate.
**Deliverables:** current-branch file history, a selected primary/secondary
comparison, and the two dropdowns with honest unavailable states.

- **3.1 Git adapter and fixtures:** Use Git via `spawn` argument arrays without a shell in a verified repository, bound output and handle cancellation. Generate disposable repos with local identity, commits, branches, rename/delete, merge, unusual filenames and missing Git/error cases. **Accept:** tests verify safe arguments, no shell interpretation, cleanup, no network and distinct missing/not-repository/unavailable errors.
- **3.2 History and blob reads:** Implement bounded history retrieval, author/commit metadata and immutable revision/path blob reads according to the agreed ordering/rename policy. **Accept:** fixture tests exercise initial commit, untracked/deleted paths, merge/rename and missing blobs; unavailable content is not represented as a successful empty blob.
- **3.3 Diff and source association:** Produce old/new line hunks and retain side, revision and coordinates; render old deletions with strikethrough and non-color labels, with accessible fallback for complex Markdown. **Accept:** unit tests cover insert/delete/replace, duplicates, moved text, Unicode, newline variants and absent final newline; deleted lines are not falsely anchored to current lines.
- **3.4 Navigation:** Use only the two commit dropdowns from the revised plan.
  Previous/next and go-back controls are removed. **Accept:** integration tests
  assert the same-branch option set, labels, selection changes, stale-request
  handling and missing-data feedback; no operation changes the working tree.

### Phase 4 — GitHub comment services outside the preview screen

**Revised constraint:** No comment read, draft, or display UI may appear in the
preview. Any service-level work is outside the current preview screen unless a
later product decision approves another surface.

- **4.1 Provider and discovery:** Implement the selected remote/context resolution and authentication adapter behind injectable interfaces. Request only permissions required for the chosen operation; do not prompt until needed or expose tokens to webviews/logs. **Accept:** mock tests distinguish missing/ambiguous/unsupported remote, canceled sign-in and denied access; no data is sent to an unverified endpoint.
- **4.2 Fetch and anchors:** Implement only the selected types and their required context, pagination, normalized metadata and original anchors. **Accept:** mocks cover multiple pages, partial results, offline/rate-limit/permission failures, outdated/non-line and ambiguous anchors; incomplete retrieval is not shown as empty or complete.
- **4.3 Preview exclusion:** Remove or do not connect comment display and draft
  components to the preview. **Accept:** comment data cannot appear in the
  webview DOM or protocol view model for any preview state.

### Phase 5 — Explicit write actions outside the preview screen

**Revised constraint:** Comment and local commit controls are not part of the
preview screen. The following historical service requirements do not add
preview controls.

- **5.1 Remote comment action:** If remote posting is selected, show destination, context and body and require explicit action; otherwise implement only the agreed comment behavior and record the product decision. **Accept:** mocked success requires a confirmed API response; permission, stale-anchor and uncertain network outcomes are visible; uncertain outcomes are not automatically retried. Test that drafting and committing do not post.
- **5.2 Local Git commit:** Implement the decided selection/staging and unsaved-buffer policy with a confirmation identifying repository, branch or detached HEAD, selected/staged changes and message. Recheck state before execution; do not silently stage, discard edits or push. **Accept:** disposable-repo tests assert the resulting commit ID and included changes, preserve unrelated edits, and cover empty message, changed index, unsaved buffers, hook/signing and Git failures. Report success only after Git confirms it; refresh history.
- **5.3 Separation of effects:** Exercise canceled confirmation, failure and success paths across both actions. **Accept:** local commits do not post, push or publish; comment actions do not create Git commits; no external write occurs in default tests.

### Phase 6 — Integrated validation and release candidate

**Depends on:** Phases 1–5, explicit scope decisions and [local guide](004-local-testing-publishing.md). **Deliverables:** reproducible evidence, release metadata and an installable VSIX.

- **6.1 Regression and host coverage:** Run all scripts from a clean checkout, then integration/UI/security and supported-platform matrix. Check workspace trust, cancellation/disposal, large histories/files, inaccessible resources and remote host behavior where claimed. **Accept:** exact versions, test counts, results and exclusions are recorded; untested hosts are not advertised as supported.
- **6.2 Accessibility and end-to-end:** Test keyboard, focus, screen-reader
  announcements, zoom and themes, plus preview → primary dropdown → secondary
  dropdown → same-branch comparison → commit messages. **Accept:** observed
  results and assistive technology/environment are recorded; no color-only
  meaning; GitHub comments, local commit controls and below-Markdown sections
  remain absent.
- **6.3 Packaging and clean install:** Complete required manifest/README/license/changelog/privacy disclosures, audit dependency licenses and VSIX contents; run the local guide's complete test and packaging sequence, install into isolated VS Code profiles and verify assets/activation. **Accept:** evidence identifies the exact VSIX, version and supported editor/platform; local tests pass before packaging and publication; no unexpected secrets, test fixtures or development artifacts are included.
- **6.4 Release gate:** Review decision gates, open defects, CI, authorized real-provider validation if needed, marketplace prerequisites and rollback plan. **Accept:** owner explicitly records go/no-go and unresolved risks. Publication remains a separate authorized operation; producing a VSIX is not publication.

Marketplace release work is tracked concretely in [the release-readiness
checklist](005-release-readiness.md). The desired rule is unrestricted
personal, educational, research, and other non-commercial use, while commercial
use—including integration into a paid or business-oriented product—requires
payment and a separate license. This intent requires owner and qualified legal
review. The repository therefore retains `UNLICENSED` plus a clearly labeled
intent-and-placeholder document rather than inventing enforceable legal terms.
GitHub Enterprise is a blocked
scope requirement: current implementation intentionally remains github.com
only and must not be advertised as Enterprise-compatible until implemented and
validated.

## Progress and evidence log

The first entry records the original state; later entries supersede it. CI, real-provider validation and publication have not been performed.

| Date | Packet / owner | Status | Dependencies | Exact verification and evidence | Blockers / next action |
| --- | --- | --- | --- | --- | --- |
| — | 1.1–6.4 / unassigned | not started | See each packet | None run | Resolve applicable decisions and assign ownership before work. |
| 2026-12-12 | 1.1–1.3 / phase-one agent | in progress | Initial toolchain selection | Verification pending | Creating scaffold and local test infrastructure; CI execution and later phases not yet verified. |
| 2026-12-13 | Revised phases 1–6 / implementation agent | automated complete; manual pending | Revised current-branch preview requirements | `npm run lint`, `npm run typecheck`, `npm run build`, 71 unit tests and 1 VS Code extension-host integration test passed. Added sibling-branch, detached-HEAD, stale-branch, two-dropdown, full-message and excluded-DOM/package assertions. | Manual keyboard, screen-reader, visual/theme, zoom and final desktop evidence remain before release review. |
| 2026-12-13 | Revised phases 7–9 / implementation agent | automated complete; manual pending | Connector removal and granular inline marking | Removed connector SVG/path code and added a plain-paragraph fast diff for contractions, punctuation and character edits. `npm test` passed 76 unit tests and 1 extension-host test. The message pane remains author/message-only. | Final manual visual, zoom, theme and screen-reader evidence remains. |
| 2026-12-12 | Product decisions / user | verified | None | User selected both GitHub comment types for reading, commit comments for posting, staged-only commits, and adjacent file history with rename following. | Resolve remaining environment and detailed behavior decisions during implementation. |
| 2026-12-12 | 1.1–1.3 / phase-one agent | in progress | Toolchain selection | Agent reports Windows Node v25.8.2, npm 11.11.1, Git 2.41.0; `npm ci`, typecheck, lint, build and `npm test` passed (2 unit passes, 4 TODO, 1 VS Code smoke). Failure/zero-test checks exited 1; temporary VSIX packaged successfully. | CI not run; verify reported results independently before marking phase verified. VS Code engine ^1.150.0 and publisher ID are provisional. |
| 2026-12-12 | 2.1–2.4 / preview agent; 3.1–3.3 / Git agent; 4.1–4.2 / GitHub agent | in progress | Phase 1 scaffold; approved product decisions | No component verification yet. | Independent components assigned exclusive files; integration and later decision gates remain outstanding. |
| 2026-12-12 | 4.1–4.2 / GitHub agent | in progress | Comment-type selection | Agent reports 9 mocked service tests and ESLint passed; no real external access. | VS Code authentication, Octokit adapter, PR discovery and UI integration still needed; github.com only. |
| 2026-12-12 | 4.1–4.2 / GitHub agent | in progress | Comment-type selection | Agent reports 17 mocked GitHub tests, typecheck, lint and bundled adapter smoke passed; no real network access. | Authentication and adapter implemented; UI integration and authorized real-provider validation pending; github.com only. |
| 2026-12-12 | 3.1–3.3, 5.2 / Git agent | in progress | File-history and staged-commit decisions | Agent reports 13 focused tests, test compilation and lint passed. | UI integration pending. History is first-parent with heuristic rename detection; configured hooks are refused, signing success and non-cooperating concurrent changes remain unverified. |
| 2026-12-12 | 2.1–2.4 / preview agent | in progress | Phase 1 scaffold | Agent reports 38 unit tests, 1 VS Code integration test, typecheck, lint and build passed. | Independent verification pending; keyboard, screen-reader, theme/contrast and browser-level checks not performed. |
| 2026-12-12 | 3.4, 4.3, 5.1–5.3 / preview agent | in progress | Component services | Agent reports integrated flows, typecheck, lint, build, 45 unit tests and 1 VS Code integration test passed. | Bidirectional comparison, live preview, workspace trust and precise file/line comment creation need further work. No real GitHub access or interactive accessibility validation. |
| 2026-12-12 | 2–5 / preview agent | in progress | Component services | Agent reports both comparison directions, live preview, workspace trust, public/private authorization selection, typecheck, lint, build, 48 unit tests and 1 VS Code integration test passed. | Commit comments are currently commit-wide, not file/line anchored. Real GitHub, interactive accessibility and end-to-end webview actions remain unverified. |
| 2026-12-12 | Local verification / coordinator | in progress | Integrated prototype | In `C:\repos\md_commits` on Windows, Node v25.8.2, npm 11.11.1, Git 2.41.0 and VS Code 1.150.0: `npm run typecheck && npm run lint && npm test` exited 0; 48 unit tests and 1 VS Code integration test passed. The VS Code test log also contained editor MCP policy-context warnings. | The integration test checks preview lifecycle, not interactive end-to-end actions. Node 22 CI, other platforms, accessibility, real GitHub and CI remain unverified. |
| 2026-12-12 | VSIX check / coordinator | in progress | Local verification | Initial `npm run package -- --out markdown-history-preview-dev.vsix` failed due to relative README links; after correcting the README, the same command exited 0 with missing repository and license warnings. VS Code 1.150.0 installed it in isolated session directories, and `code --list-extensions --show-versions` listed `mdcommits.markdown-history-preview@0.0.1`. SHA-256: `CC99CB94A2D71F112275EA96F76EF25527DCC54D5810DF7A19400211AC3FBD6D`. | Installed activation and webview behavior were not checked; artifact is not release-approved. Publisher ID, repository metadata and license remain unresolved. Rebuild and revalidate after source changes. |
| 2026-12-12 | File/line comment creation / GitHub agent | in progress | GitHub commit-diff position semantics | Research and mocked implementation requested. | Do not represent a source line as a GitHub diff position without an unambiguous provider-based mapping. No live posting authorized. |
| 2026-12-12 | File/line comment creation / GitHub and preview agents | in progress | GitHub commit-diff position semantics | GitHub agent reports 27 mocked backend tests, typecheck and lint passed for provider-diff resolution and confirmed posting. | UI integration pending. New-side diff lines only; unsupported diff shapes fail explicitly. No live provider validation or writes. |
| 2026-12-12 | File/line comment creation / preview agent | in progress | GitHub commit-diff position semantics | Agent reports UI integration and tests for cancellation, stale selection, unsupported diffs and uncertain writes. | Only unambiguous new-side lines in supported commit diffs are accepted; no live provider validation or writes. |
| 2026-12-12 | Integrated verification / coordinator | in progress | Phases 1–5 | In `C:\repos\md_commits` on Windows, Node v25.8.2, npm 11.11.1, Git 2.41.0 and VS Code 1.150.0: `npm run typecheck && npm run lint && npm test` exited 0; 61 unit tests and 1 VS Code integration test passed. `npm run package -- --out markdown-history-preview-current.vsix` exited 0; isolated VS Code installation and extension listing succeeded. VSIX SHA-256: `8ECAEB0A5121CF3F1C2A1AAFA03875973F58CE4BDEB7C3270A0F732E5026BE5A`. | Packaging warns that repository metadata and a license are missing. Installed webview interaction, real GitHub, CI, Node 22, additional platforms and accessibility remain unverified. No release or remote write authorized. |
| 2026-12-12 | 6.3 marketplace infrastructure / readiness agent | in progress | Integrated prototype | On Windows, Node 25.8.2/npm 11.11.1/Git 2.41.0/VS Code 1.150.0 in `C:\repos\md_commits`: typecheck, lint, build, `npm test` (61 unit and 1 integration test), and `npm run audit:prod` exited 0. `npm run test:package` inspected 12 VSIX entries and `node scripts/smoke-install.cjs` installed and listed `mdcommits.markdown-history-preview@0.0.1` in an isolated profile. The release-candidate checksum varied between builds; the install-tested candidate reported SHA-256 `3007284950030ea7842f9498477a09f6114566f4ee0e19a1ae05888871d3a462`. | CI has not run. Installed webview interaction, real GitHub.com, accessibility, and additional platforms remain untested. Publication is blocked by the absent approved proprietary license/payment entity, support/privacy owner, publisher/target approval, and unimplemented GitHub Enterprise scope. |
| 2026-12-13 | 6.3 release re-verification / coordinator | in progress | Marketplace infrastructure | `npm run typecheck`, lint, build, `npm test`, `npm run audit:prod`, and `npm run test:install` exited 0. Results: 61 unit tests, 1 integration test, 0 production vulnerabilities, 12-entry VSIX, isolated install listing succeeded. Current artifact SHA-256: `18ba24423350e65e0b432ad0d0473f0d462c46c234f69f820c0c5f27545f6038`. `git diff --check` passed. | CI still has not run. Current artifact is for local/release-candidate testing only; manual installed-webview interaction, accessibility, live GitHub.com/Enterprise, other platforms, approved proprietary terms and marketplace ownership remain open. |
| 2026-12-13 | CI/CD build pipeline / coordinator | in progress | Marketplace infrastructure | A clean `npm ci` followed by typecheck, lint, build, `npm test`, production audit and `npm run test:install` exited 0 on Windows: 61 unit tests, 1 integration test, 0 production vulnerabilities, and an isolated VSIX install passed. Candidate SHA-256: `e1ec287143511c20c1f6ba7819e6e9aae5f66382084a91eeb666669664ef1216`. Added a manual/tag release-candidate workflow that checks tags, rebuilds, records a checksum and uploads the VSIX without publishing. `git diff --check` passed. | Actual GitHub Actions runs, hosted macOS/Linux execution and release artifact upload have not run. Marketplace deployment remains intentionally disabled pending publisher credentials and release approval. |

Append an entry for each meaningful state change; preserve failed results and subsequent reruns. When a packet is blocked, identify the decision or dependency and do not mark the dependent phase verified.
