# Markdown History Preview

A VS Code extension under development for reviewing Markdown alongside Git
history and GitHub comments. The source checkout's `docs` directory contains
the project overview, implementation plan, progress, and known limitations.

## Local development

Install Node.js and Git, then run these commands from the repository root:

```sh
npm ci
npm run typecheck
npm run lint
npm run build
npm test
```

Integration tests launch a desktop VS Code instance and may download it. A
graphical environment is required; Linux headless environments need a display
server such as Xvfb. Use the VS Code extension development host to try the
extension. Open a Markdown document and run **Markdown History Preview: Open
Preview** from the Command Palette.

The preview shows local Git history and compares adjacent displayed revisions.
History is limited to 100 first-parent entries, and Git may not detect every
rename. Workspace trust is required for Git and GitHub operations.

GitHub access is optional and requires explicit sign-in. Private-repository
access requests the broad `repo` scope. File-line comments are limited to
unambiguous new-side lines in supported GitHub commit diffs; other comments
can be posted at the commit level. No comment is posted automatically.

The commit action requires confirmation and includes only already-staged
changes. It does not push. Configured Git hooks and unsaved buffers currently
prevent committing through the extension.

See the local testing and publishing guide in the source checkout's `docs`
directory for detailed checks, VSIX validation, release prerequisites, and
publication instructions. The extension has not yet been validated for
publication.
