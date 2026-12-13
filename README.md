# Markdown History Preview

Review a Markdown document beside its local Git history and optional GitHub.com
comments in a VS Code desktop preview.

> **Pre-release:** version `0.0.1` is a preview build. It is not approved for
> marketplace publication. The intended license permits unrestricted
> non-commercial use but requires a paid license for commercial integration or
> use. Enforceable commercial terms, owner/payment entity, publisher identity,
> support contact, final privacy policy, and GitHub Enterprise support remain
> release blockers. See [the release-readiness
> checklist](docs/005-release-readiness.md).

## Features

- Renders Markdown without modifying the source document.
- Shows bounded, newest-first first-parent Git history and follows renames when
  Git can detect them.
- Compares two selected revisions in one Markdown view, marking primary-only
  text green and secondary-only text red with strikethrough.
- Reads GitHub.com commit comments and associated pull-request review comments
  after explicit authorization.
- Posts GitHub.com commit-wide or supported new-side file/line comments only
  after destination, body, and context are confirmed.
- Commits only already-staged local changes after a separate confirmation.
  The extension never pushes.

## Safety and privacy

Git and GitHub operations are disabled in untrusted workspaces. Public
repository access is least-privilege; private access requests GitHub's broad
`repo` scope. Tokens remain in the extension host and are not sent to the
webview or stored by this extension. The extension implements no telemetry.

See [Privacy and data handling](PRIVACY.md), [the commercial-use license
intent](LICENSE), and [third-party notices](THIRD_PARTY_NOTICES.md).

## Use

Open a Markdown document and run **Markdown History Preview: Open Preview**
from the Command Palette. Select a primary history entry and a secondary
revision, then compare them or return to the working-tree preview. The primary
defaults to the current commit; the secondary defaults to the latest earlier
file-history entry. GitHub actions use
the selected repository and commit and require explicit VS Code authentication.

Simple text edits, including in lists, are marked inline; complex Markdown changes
are shown as separately marked blocks. See [the comparison design](docs/006-inline-comparison.md).
The header identifies the selected commits and provides previous/next controls;
the comment column shows commit messages and loaded GitHub comments, with
block placement only for verifiable primary-side locations.

GitHub comment drafts are not persisted. File/line comments are limited to
unambiguous new-side lines in supported GitHub commit diffs. Unchanged, binary,
merge, unsupported, or incomplete diffs cannot be anchored.

Local commits refuse unsaved buffers, configured hooks, in-progress Git work,
empty messages, and changed index state. Unsigned commit behavior is not the
same as a hook-enabled workflow; the current implementation does not validate
every Git signing/platform configuration.

## Requirements and supported scope

- VS Code desktop `1.150.0` or a compatible later 1.x build (engine:
  `^1.150.0`).
- Git available to the extension host.
- A local Markdown file; Git history requires a repository.
- Optional GitHub.com access through VS Code authentication.

GitHub Enterprise, VS Code web, browser-based environments, and remote extension
hosts are **not release-supported or advertised**. Accessibility has not been
validated with a screen reader. Cross-platform testing is configured in CI but
does not constitute completed evidence until that workflow has run.

## Screenshots

No screenshots are included yet because there is no approved marketplace
listing or final UI capture process. The release checklist requires synthetic
fixtures, no credentials, and review of actual approved captures before adding
them. There are intentionally no fabricated product screenshots.

## Development

```sh
npm ci
npm run typecheck
npm run lint
npm run build
npm test
npm run audit:prod
npm run test:install
```

`npm test` includes desktop VS Code integration tests and may download an editor.
Use `VSCODE_EXECUTABLE_PATH` to select an existing executable. On Linux
headless hosts, use an X display server such as `xvfb-run`.

`npm run test:package` creates and inspects a VSIX without publishing.
`npm run test:install` installs that candidate into isolated VS Code data and
extension directories and checks its ID and packaged runtime assets. These
commands do not publish, push, or use real credentials.

See [Local testing and publishing](docs/004-local-testing-publishing.md) for
manual checks and the explicit authorization required before publication.

## Release status and known limits

- The marketplace target is assumed to be Visual Studio Marketplace only for
  packaging checks; no target or publisher authorization has been approved.
- `LICENSE` records the owner’s intent: non-commercial use is unrestricted,
  while commercial use or integration into a commercial product requires a
  paid license. It remains a legal placeholder, not an enforceable grant; the
  package remains `UNLICENSED`.
- GitHub Enterprise is a required release scope decision but is not
  implemented; this is a publication blocker, not a hidden limitation.
- Real GitHub.com compatibility, publisher onboarding, commercial terms,
  payment/support processes, accessibility, and remote-host behavior are not
  claimed or validated.

## Changelog

See [CHANGELOG.md](CHANGELOG.md).
