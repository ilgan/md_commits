# Project overview: Markdown history preview

## Status and purpose

This document describes the requested product scope, not implemented or validated functionality. The goal is a publishable VS Code extension that combines a rendered Markdown preview with Git history and GitHub comments, so users can understand and discuss changes in context.

## Scope

The extension should:

- Render a preview of a Markdown file in VS Code.
- Read relevant GitHub commits and comments and present them with line-level context.
- Show previous changes and their authors, and let users navigate file history with a go-back button.
- Compare a selected commit with its previous or next commit, distinguishing versions by color and displaying deleted text with strikethrough.
- Let users add comments and commit changes to Git using a button.
- Be packaged for publication as a VS Code extension.

The initial release boundary, supported GitHub comment types, and specific publishing target are not yet decided.

## Intended user flow

1. A user opens a Markdown file in a Git repository and opens its rendered preview.
2. The user inspects available history, including changes, authors, and relevant GitHub comments in line-level context.
3. The user selects a commit and compares it with its previous or next commit. The comparison uses color to identify versions and strikethrough for deleted text.
4. The user uses a go-back button to move to an earlier commit and inspect its changes.
5. The user adds a comment in context or uses a button to commit changes to Git. The interface communicates success or failure.

The exact interface, navigation model, and comment and commit workflows remain to be designed.

## Requirements and constraints

- Preserve the association between displayed changes or comments and their relevant source lines and revisions. Where an association cannot be determined, do not imply a precise match.
- Identify authors and commits clearly enough for a user to understand the history being viewed.
- Make the two compared versions distinguishable without relying on color alone; retain strikethrough for deleted text.
- Do not silently discard local edits or create a commit without the user's action. Clearly report failures and any required user input.
- Handle unavailable history or comments, missing access, and network or Git errors with understandable feedback; do not present missing data as an empty history.
- Respect VS Code extension publishing requirements and applicable GitHub authentication and permissions; the mechanisms and supported environments need validation.

## Open questions and validation

- Which GitHub comment types and repository contexts are in scope? How are comments created, authenticated, and linked to lines and revisions?
- How should rendered Markdown map to source lines, including deleted or moved text and comments whose original lines no longer exist?
- What defines the previous and next commit for a file, especially across branches, merges, and renames? What happens at either end of history?
- How should go-back update the comparison and preview state when moving to an earlier commit?
- How are the compared versions labeled and rendered, including additions, deletions, and accessibility beyond color?
- Which changes does the commit button include, and how are staging, commit messages, unsaved edits, and Git failures handled? Is pushing to a remote in scope?
- What are the supported VS Code versions, GitHub environments, permissions, and publication destination? How should offline or non-GitHub repositories behave?

## Acceptance criteria

These are target outcomes for the requested scope, subject to resolving the open questions:

- A user can open a rendered Markdown preview and inspect available commits, changes, authors, and relevant GitHub comments with line-level context.
- A user can select a commit, compare it with an available previous or next commit, and use go-back to move to an earlier commit. Version distinctions are not color-only, and deleted text is struck through.
- A user can add a comment and initiate a Git commit through the interface, with clear success or failure feedback.
- Unavailable data, inaccessible resources, ambiguous line associations, and history boundaries are communicated without implying successful retrieval or an exact match.
- The extension can be packaged for the chosen VS Code publication target after its requirements are established.
