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

See the local testing and publishing guide in the source checkout's `docs`
directory for detailed checks, VSIX validation, release prerequisites, and
publication instructions. The extension has not yet been validated for
publication.
