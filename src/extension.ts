import path from 'node:path';
import * as vscode from 'vscode';
import { GitService, GitServiceError } from './git/gitService';
import { createVSCodeGitHubService } from './github/vscodeGitHub';
import { PreviewPanel } from './preview/previewPanel';
import { PreviewSessionController } from './preview/session';

let previewPanel: PreviewPanel | undefined;

function isMarkdownDocument(document: vscode.TextDocument): boolean {
  return (
    document.languageId === 'markdown' ||
    /\.(?:md|markdown|mdown|mkd)$/i.test(document.uri.path)
  );
}

function gitUnavailableMessage(error: unknown): string {
  if (error instanceof GitServiceError) {
    if (error.code === 'missing-git') {
      return 'Git is not installed or could not be started.';
    }
    if (error.code === 'not-repository') {
      return 'This Markdown file is not inside a Git working tree.';
    }
  }
  return 'Git history is unavailable for this document.';
}

async function createPreviewSession(
  document: vscode.TextDocument,
): Promise<PreviewSessionController> {
  const workingPath = vscode.workspace.asRelativePath(document.uri, false);
  const isWorkspaceTrusted = () => vscode.workspace.isTrusted;
  if (!isWorkspaceTrusted()) {
    return new PreviewSessionController({
      documentUri: document.uri.toString(),
      workingPath,
      workingText: document.getText(),
      isWorkspaceTrusted,
      gitUnavailableMessage:
        'Trust this workspace, then reopen the preview to use Git history, GitHub access, or commits.',
    });
  }
  if (document.uri.scheme !== 'file') {
    return new PreviewSessionController({
      documentUri: document.uri.toString(),
      workingPath,
      workingText: document.getText(),
      isWorkspaceTrusted,
      gitUnavailableMessage: 'Git history is unavailable for this unsaved document.',
    });
  }

  try {
    const git = await GitService.open(path.dirname(document.uri.fsPath));
    const filePath = path.relative(git.root, document.uri.fsPath);
    if (
      !filePath ||
      path.isAbsolute(filePath) ||
      filePath === '..' ||
      filePath.startsWith(`..${path.sep}`)
    ) {
      return new PreviewSessionController({
        documentUri: document.uri.toString(),
        workingPath,
        workingText: document.getText(),
        isWorkspaceTrusted,
        gitUnavailableMessage: 'The Markdown file is outside the discovered Git repository.',
      });
    }
    return new PreviewSessionController({
      documentUri: document.uri.toString(),
      workingPath,
      workingText: document.getText(),
      git,
      filePath: filePath.split(path.sep).join('/'),
      isWorkspaceTrusted,
      githubFactory: async (access) => {
        const { service, authentication } = await createVSCodeGitHubService({
          listRemotes: () => git.listRemoteUrls(),
        }, access);
        return { service, authentication };
      },
    });
  } catch (error) {
    return new PreviewSessionController({
      documentUri: document.uri.toString(),
      workingPath,
      workingText: document.getText(),
      isWorkspaceTrusted,
      gitUnavailableMessage: gitUnavailableMessage(error),
    });
  }
}

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.commands.registerCommand('mdCommits.openPreview', async () => {
      const document = vscode.window.activeTextEditor?.document;
      if (!document) {
        void vscode.window.showWarningMessage(
          'Open a Markdown document before opening its preview.',
        );
        return;
      }
      if (!isMarkdownDocument(document)) {
        void vscode.window.showWarningMessage(
          'The preview is available only for Markdown documents.',
        );
        return;
      }

      try {
        const session = await createPreviewSession(document);
        const previousPanel = previewPanel;
        previewPanel = PreviewPanel.open(context, document, session, previewPanel);
        if (previewPanel !== previousPanel) {
          context.subscriptions.push(previewPanel);
        }
      } catch {
        void vscode.window.showErrorMessage('The Markdown preview could not be opened.');
      }
    }),
  );
}

export function deactivate(): void {
  previewPanel?.dispose();
  previewPanel = undefined;
}
