# Local testing and publishing guide

## Status and scope

This procedure supports the **in-progress extension**; it is not evidence that every release check has passed. Follow the [implementation plan](003-implementation-plan.md), [architecture](002-technical-architecture.md), and [overview](001-project-overview.md). Stop when a prerequisite or required decision is missing; record exact results and exclusions in the central plan.

Packaging, installing, posting a GitHub comment, creating a local Git commit, pushing and publishing are distinct operations. This guide does not authorize or perform publication. Use mock services and synthetic repositories by default; no real external posts, pushes or publication without explicit authorization for the particular target and action. Never put tokens, private content or personal repository data in fixtures, screenshots, logs or VSIX files.

## Prerequisites and environment

1. Select and record the supported OS, architecture, VS Code version/engine range, development Node/npm version and Git version. Verify Node used by tests and dependencies is compatible with the selected VS Code extension host. Install VS Code desktop and Git where the extension host runs; for a remote workspace that means the remote host. The extension's proposed Node/Git architecture does not establish browser-only support.
2. Start from a clean checkout at the intended revision. Verify dependencies, lockfile, scripts, tests and VS Code configurations exist as specified in the plan. Install using `npm ci` in the repository root. Do not treat a failed install or missing script as a successful test.
3. Desktop integration tests launched by `@vscode/test-electron` require a compatible graphical environment and may download a VS Code build. Linux headless CI needs a display server such as Xvfb; containers, SSH and remote hosts need the appropriate display and host dependencies. Record the downloaded/selected editor version and whether network access was needed. Run local desktop and remote-host checks separately when both are claimed; a local desktop pass does not validate remote execution.
4. Use temporary, disposable Git repositories outside real projects. Initialize a local-only identity, create synthetic commits and branches, and use local hooks only; do not configure a real remote or push. Use synthetic API responses and fake credentials with injected adapters. Verify fixture cleanup and avoid accidentally modifying the source checkout's Git index or working tree.
5. Record OS, editor, Git, Node/npm, commit and extension versions, commands, exit codes, test counts, observed results and sanitized evidence. Capture failures, reruns, skipped checks and reasons. A mock pass is not proof of actual GitHub permissions or marketplace compatibility.

## Local test sequence

Run these commands from the repository root, in order, after the corresponding plan packets are implemented:

```sh
npm ci
npm run typecheck
npm run lint
npm run build
npm run test:unit
npm run test:integration
```

Each must exit successfully; both test suites must report nonzero tests. `npm test` runs both suites and may be used as an additional aggregate check. If a check fails, fix the cause and rerun the affected checks plus the complete sequence before release. Verify CI runs the same baseline against the chosen matrix; a local run is not a CI run.

### Development-host troubleshooting

The F5 launch configuration uses VS Code's extension-host launcher to create a
development-host window, opens the `md_commits` workspace in that window, and
disables installed extensions while loading this extension. Do not add
`--new-window` to the extension-host arguments: the debug launcher already
creates the host window, and the duplicate window flag can prevent startup.
Restart the debug session after changing the
configuration. If testing requires another installed extension, temporarily
remove `--disable-extensions` from the launch arguments and restore it afterward.

Errors mentioning a Blackbox server and JSON parsing of empty responses or
`Method Not Allowed` were observed in the shared extension-host console; the
message identifies Blackbox, not this extension. The isolated launch prevents
installed extensions from adding those errors to the development host; it does
not fix Blackbox or errors in the main VS Code window. If they persist there,
inspect or disable the responsible extension separately. A Node `DEP0040`
punycode warning alone does not identify its source; use its stack trace before
attributing it to a particular extension.

### Detailed coverage

Use automated assertions where available and record manual results separately:

- **Preview and mapping:** open Markdown in the development host; verify rendered content, source/revision labels and source preservation. Exercise headings, lists, tables, code fences, multiline blocks, blank lines, Unicode, CRLF/LF and no final newline. Verify exact versus approximate/unanchored mappings and unavailable states.
- **History and same-branch comparisons:** in disposable repositories exercise
  initial and multiple commits, branches/merges, renames, deleted and untracked
  files, unusual filenames, duplicate/moved lines and missing blobs. Check that
  the primary and secondary dropdowns are populated from exactly the same
  current-branch commit set and that sibling or otherwise off-branch commits
  cannot be selected. Check both selection directions, green underlined
  primary-only content, red struck-through secondary-only content, unchanged
  text, accessible labels and unavailable/boundary states. Check complex
  Markdown's block-level fallback as described in [the comparison
  design](006-inline-comparison.md).
- **Focused preview layout:** verify the only visible regions are the navigation
  bar, rendered Markdown comparison, and right-side commit-message column.
  Verify the navigation contains a **Primary commit** dropdown and a
  **Secondary commit** dropdown, with no Previous/Next or go-back controls.
  Inspect loading, success, empty and error states and responsive layouts:
  GitHub comments, comment controls, local staging/commit controls, and all
  other sections below the Markdown must be absent. The right column must
  display only the committing author's name and full message associated with the
  selected pair; commit IDs, dates and metadata labels must be absent there.
- **Granular changes:** verify contractions, punctuation, single-character and
  word edits mark only the changed spans. The deleted phrase is red and struck
  through and the replacement is green directly at the same sentence position.
  Unchanged surrounding text remains neutral. Verify no connector line or SVG
  connector layer is present.
- **Git and errors:** test missing Git, non-repository files, timeouts, canceled work, bounded large results, unavailable resources and Git errors. Verify Git is invoked without a shell and the preview never changes source. For the commit workflow, test staging policy, unrelated edits, unsaved buffers, changed index, detached HEAD, empty message, local failing hook and signing failure as applicable. Assert confirmed commits and their contents by ID; cancellation/failure preserves edits and causes no push.
- **Comments and preview exclusion:** if underlying comment services remain in
  the repository, assert that preview host messages, generated HTML, controls,
  and state do not expose comments or comment actions. Historical service tests
  may remain mocked, but they do not satisfy the UI exclusion. No external
  comment request is required by the preview workflow.
- **File-line posting:** verify that provider-diff resolution, confirmation and posting use the same selected repository, revision, path and line. Unsupported, ambiguous or unavailable positions must fail without posting; tests must not substitute a source line number for a GitHub diff position.
- **Security and lifecycle:** test malicious Markdown, filenames, metadata, comments, forged messages, blocked schemes/resources, CSP, secret redaction, stale replies, panel disposal and workspace trust behavior. Confirm tokens stay in the extension host/provider and do not appear in the webview, logs, fixture data or package. Check large files and histories and cancellation without misreporting failure as empty data.
- **Accessibility and UI:** navigate with keyboard only, inspect focus and announcements with a screen reader, and check light, dark, high-contrast and zoom. Confirm understandable loading, partial, unavailable and error states; versions must be distinguishable without color alone, and deleted content must have an accessible textual indication as well as strikethrough.
- **Development-host end to end:** use `.vscode/launch.json` to run the extension
  development host. The launch configuration explicitly opens the `md_commits`
  workspace in the new testing window, so ignored Markdown files from unrelated
  repositories are not used. Exercise preview, current-branch selection in both
  dropdowns, both comparison directions, commit messages, responsive layout and
  errors. Switch branches in a synthetic repository and verify options and
  displayed comparison refresh without crossing branches. Confirm GitHub
  comments, local commit controls and below-Markdown sections never appear.

If actual GitHub compatibility is a release requirement, first obtain explicit authorization specifying a dedicated test repository, host, account, comment type and permitted operations. Confirm selected provider availability and least-required read/write permissions. Validate real reads separately from any authorized post; use synthetic content, identify and clean up only resources explicitly authorized for cleanup, and record results without tokens. Review-comment tests need a real PR context. Do not assume GitHub Enterprise support from a GitHub.com test.

## Package and validate the VSIX

Complete the local sequence above **before packaging**. Resolve failures and obtain required release decisions before proceeding.

1. Review `package.json` contributions, command IDs, engine range, `main`, version, publisher, repository metadata and required icon/license/README/privacy disclosures for the chosen target. Verify all metadata and links reflect actual supported behavior; check dependency licenses and secrets.
2. Review `.vscodeignore` and bundled outputs. The VSIX must contain the extension manifest, `dist/extension.js`, `dist/webview.js`, `dist/preview.css`, and applicable runtime and legal assets; exclude tests, fixture data, development-only files, credentials and unrelated artifacts. Validate the actual package listing rather than assuming ignore rules work.
3. Create a local output directory if needed, then from the repository root run:

   ```sh
   npm run package -- --out artifacts/markdown-history.vsix
   ```

   The non-publishing automation wraps these steps:

   ```sh
   npm run test:package
   npm run test:install
   ```

   `test:package` builds and inspects required and forbidden archive entries.
   `test:install` additionally installs into isolated VS Code data and extension
   directories, verifies the ID/version and runtime files, and removes only
   those disposable directories.

   This invokes the locally installed `vsce package`; it does not publish. Inspect the VSIX as a ZIP with an archive listing tool, and check the actual manifest and expected assets. Record the file name, extension version and a cryptographic checksum using a tool available on the host. Packaging must not be used as a substitute for tests.
4. In a **separate clean VS Code user-data directory and extensions directory**,
   install the VSIX using the VS Code CLI for the selected desktop editor.
   Substitute absolute disposable paths appropriate to the host:

   ```sh
   code --user-data-dir "<temporary-user-data>" --extensions-dir "<temporary-extensions>" --install-extension "<absolute-path-to-vsix>"
   ```

   Start that same editor with the same two directory flags and open a
   disposable fixture repository. Verify the installed extension ID/version,
   activation, command contributions, webview JS/CSS, three-region layout, two
   dropdowns, same-current-branch options, commit-message column and errors.
   Verify excluded comment/commit UI is absent. Check extension-host logs for
   errors without saving secrets. Confirm the test actually uses the installed
   VSIX, not the development host or an existing extension installation.
5. Repeat for every claimed supported VS Code/OS combination; validate remote hosts separately if claimed, including where the extension and Git execute. Record results and limitations. Remove only the isolated test directories after confirming their paths; retain the exact VSIX and checksum for a potential release.

## Marketplace prerequisites and release decision

The distribution target and publisher are **not yet selected**. Before any publication, confirm current target-specific requirements using that target's official documentation; different marketplaces can have different identities, terms, credentials and commands. For the Visual Studio Marketplace, establish an authorized publisher and a suitably scoped publishing credential using the current official procedure. Never commit or log it. Confirm the publisher/extension identity, unique version, verified engine range, listing text, icon, license, privacy disclosures, repository links, ownership, third-party notices and target terms. Confirm any required telemetry or data-handling disclosures match actual behavior.

The configured CI workflow validates pushes and pull requests on Windows,
macOS, and Linux. The separate release-candidate workflow runs only for a
manual dispatch or a `v*` tag, repeats the Ubuntu checks, and retains the
verified VSIX and checksum as a GitHub Actions artifact. It intentionally does
not deploy or publish because no approved marketplace publisher or credential
is configured.

The release owner reviews the central plan for completed decision gates, reproducible local and CI results, authorized real-provider checks where required, clean-install evidence, unresolved defects, supported-platform limits and the exact VSIX checksum. Document a go/no-go decision and who may authorize publication. A successful package or marketplace login is not permission to publish.

Use [the release-readiness checklist](005-release-readiness.md) as the concrete
gate. At this revision the owner must resolve the proprietary commercial
license/payment entity, privacy/support contact, publisher and marketplace,
supported desktop matrix, and GitHub Enterprise implementation. If Enterprise
remains required, release is blocked because the implementation and packaging
claims currently cover github.com only.

## Explicit publication steps — only after authorization

1. Obtain explicit authorization naming the marketplace, publisher, extension ID, version and exact reviewed VSIX/checksum. Confirm the publisher account and release permissions; do not reuse an unapproved target or artifact.
2. Recheck the checksum, version, listing metadata and official target-specific publication instructions. Ensure local tests, CI and clean installation have passed for this exact release candidate. If the artifact or source changes, rebuild and rerun the applicable checks and obtain renewed approval.
3. For an authorized **Visual Studio Marketplace** release, authenticate to the approved publisher using the current official `vsce` guidance and a securely supplied, appropriately scoped credential; then, from the repository root, publish the reviewed package with the locally installed tool:

   ```sh
   npx --no-install vsce publish --packagePath artifacts/markdown-history.vsix
   ```

   Confirm the CLI's current package-publish syntax and publisher identity before running it. Do not put credentials in the command line, repository, screenshots or logs. For any other target, use its separately verified official procedure instead; this command must not be assumed to publish there.
4. Verify the resulting listing, version and installation from the authorized target, and record timestamp, artifact checksum, target and observed result without secrets. Do not report success on a failed or uncertain response; inspect target state before any retry to avoid duplicate or unintended releases.
5. If a release is faulty, follow the target's current unpublish/remediation policy and the owner's approved rollback plan. Any unpublish, replacement release, external post or push requires its own authorization.
