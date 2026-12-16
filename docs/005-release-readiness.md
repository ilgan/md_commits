# Marketplace release-readiness checklist

**Release status: BLOCKED.** This checklist documents work that is safe to
automate locally and decisions that require owner or legal approval. It does
not authorize publication, pushing, external writes, or use of credentials.

## Implemented repository checks

- [x] Repository metadata, issue links, homepage, keywords, icon, preview flag,
  category, and gallery banner are present.
- [x] Root README states implemented behavior, requirements, supported scope,
  limitations, and absence of screenshots honestly.
- [x] `CHANGELOG.md`, `PRIVACY.md`, and `THIRD_PARTY_NOTICES.md` are packaged.
- [x] The intended licensing model is documented: unrestricted personal,
  educational, research, and other non-commercial use, with a paid license
  required for commercial use or integration into a commercial product.
  `package.json` remains `UNLICENSED` and `LICENSE` remains a non-enforceable
  placeholder until legal approval.
- [x] `.vscodeignore` excludes source, development files, maps, fixtures,
  downloaded editors, and accidental package artifacts.
- [x] `npm run audit:prod` checks production dependencies at high severity.
- [x] `npm run test:package` builds, packages, and verifies required/forbidden
  VSIX entries and packaged metadata.
- [x] `npm run test:install` performs isolated VSIX installation and verifies
  the extension ID, version, and runtime assets.
- [x] GitHub Actions uses a desktop OS matrix, Node 22, tests, package
  inspection, and production dependency audit.
- [x] The release-candidate workflow rebuilds and retests on a tag or manual
  dispatch, records the VSIX checksum, and uploads the candidate as a GitHub
  Actions artifact. It deliberately has no publication credentials or publish
  step.
- [x] Unit and extension-host integration suites remain automated.
- [x] No publishing script, token, real GitHub fixture, external post, or push
  is part of the release workflow.

## Required execution for each release candidate

From a clean checkout:

1. Record the commit, Node/npm, Git, VS Code, OS, and architecture.
2. Run `npm ci`, typecheck, lint, build, unit tests, integration tests, and
   production audit.
3. Run `npm run test:install`.
4. Review the generated VSIX file list, manifest, icon, checksum, source changes,
   changelog, privacy disclosure, and third-party notices.
5. Inspect the isolated installation logs for activation errors.
6. Repeat clean installation for every desktop platform/version that will be
   advertised.
7. Perform a manual synthetic-fixture workflow: preview, current-branch commit
   selection in both dropdowns, both comparison directions, same-branch branch
   switching, commit-message column, responsive layout, and the absence of
   GitHub comments, local commit controls, and below-Markdown sections.
8. Obtain separately authorized real GitHub.com compatibility evidence if the
   release requires live provider validation. Never use default test fixtures
   for real writes.
9. Record results and exclusions in `docs/003-implementation-plan.md`.
10. Obtain owner go/no-go approval for the exact VSIX and SHA-256 checksum.

## Non-automated product quality checks

- [ ] Keyboard-only operation, focus order, status announcements, screen-reader
  behavior, zoom, light/dark/high-contrast themes.
- [ ] The preview contains only navigation, rendered comparison, and the
  right-side commit-message column.
- [ ] Navigation has one primary and one secondary commit dropdown; no
  Previous/Next or go-back control is present.
- [ ] No connector line appears between Markdown and commit messages. Small
  punctuation, contraction, character and word edits mark only changed spans
  at their exact position; unchanged content stays neutral.
- [ ] Each right-pane card contains only the committing author's name and full
  message, with no commit ID, date or metadata labels.
- [ ] Both dropdowns and comparisons are restricted to commits on the same
  current branch, including after branch changes.
- [ ] GitHub comments, local commit controls, and all other below-Markdown
  content are absent in every UI state and responsive width.
- [ ] Large history/file cancellation and failure UX.
- [ ] Manual desktop clean-install activation and webview interaction on every
  claimed OS and VS Code version.
- [ ] Approved, synthetic-only marketplace screenshots with useful alt text.
- [ ] Authorized GitHub.com read and separately authorized write smoke checks.
- [ ] Remote-extension-host behavior only if it becomes an advertised scope.

## Approved-owner/legal blockers

These are deliberately not inferred:

- [ ] Rights holder/legal entity and an owner-approved commercial-use license
  reviewed by qualified counsel. The owner-approved intent places no
  restrictions on non-commercial use while requiring a paid license for
  commercial use, including integration, distribution, or use in a commercial
  product or service. Complete terms must define commercial use, permitted
  non-commercial derivatives/distribution, and exceptions.
- [ ] Payment entity, price, entitlement model, enforcement process, warranty,
  liability, termination, governing law, and consumer/refund terms.
- [ ] Approved privacy policy and support/privacy contact.
- [ ] Publisher account, verified marketplace target, ownership, listing
  category, support process, and publication credentials.
- [ ] A separately approved deployment job after the legal, publisher, privacy,
  support, and payment blockers are resolved. The current pipeline stops at a
  retained release-candidate artifact and cannot publish.
- [ ] Support and maintenance commitment for the published extension.
- [ ] Exact supported VS Code desktop OS/version matrix.
- [ ] GitHub Enterprise implementation and validation, if Enterprise remains in
  release scope outside the preview screen. Current GitHub code accepts
  `github.com` only, so no package, README, or listing may claim Enterprise
  support.
- [ ] Real-provider/platform/accessibility evidence for all claims.

Until every applicable blocker is resolved, the release decision is **no-go**.
