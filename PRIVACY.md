# Privacy and data handling

This document describes the implemented pre-release extension. It is not a
legal privacy policy and requires owner approval before publication.

## Data processed

The extension reads the active Markdown document, local Git history and blobs,
the local Git index for a confirmed commit, repository remotes, and—after
explicit sign-in—GitHub comment data for a selected repository and revision.
It sends comment bodies to GitHub only after the user confirms the destination
and body.

## Credentials and network access

GitHub credentials are obtained through VS Code authentication. Tokens are kept
in the extension host, are not sent to the webview, and are not written to logs
or extension storage. Network operations target `api.github.com` only. Redirects
are rejected. Git operations are local and invoke Git with argument arrays.

GitHub.com receives repository identifiers, revision identifiers, requested
comment paths and comment bodies as necessary for an explicitly requested
operation. GitHub's own terms and privacy practices apply to those requests.

## Local storage and telemetry

The extension does not implement telemetry, analytics, crash reporting, remote
logging, or persistent settings for document or comment content. Unsaved comment
drafts exist only in the webview's current memory and are lost when the panel is
closed. VS Code authentication owns credential persistence.

## User control and limitations

Git and GitHub operations are disabled in untrusted workspaces. Public
repository reads request least privilege; private repository access and writes
request the broader `repo` or `public_repo` scope as described in the UI. A
confirmed local commit never pushes. A confirmed comment never creates a local
commit.

GitHub Enterprise is not implemented. Before any Enterprise release, its host,
authentication provider, endpoints, trust rules and privacy treatment require
implementation and validation.

## Release blocker

The owner must provide an approved privacy policy, support/privacy contact and
responsible legal entity that apply to the chosen commercial distribution
model. Do not publish this placeholder as a substitute for those decisions.
