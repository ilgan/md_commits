# Changelog

All notable changes to Markdown History Preview will be documented in this
file. Release dates and published versions are added only for an approved
release.

## Unreleased

### Added

- Markdown preview with source-preserving rendering and adjacent Git-history
  comparison.
- GitHub.com commit and pull-request review comment reading.
- Explicitly confirmed GitHub.com commit comments, including supported
  file-line anchors.
- Explicitly confirmed local commits of already-staged changes without push.
- Marketplace packaging, VSIX inspection, isolated-install smoke checks and CI
  workflows.

### Security

- Workspace trust limits Git and GitHub operations.
- Tokens remain in the extension host and GitHub requests are restricted to
  `api.github.com`.
- No telemetry is implemented.
