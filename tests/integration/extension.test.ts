import assert from 'node:assert/strict';
import { access, readFile } from 'node:fs/promises';
import path from 'node:path';
import * as vscode from 'vscode';
import { suite, test } from 'mocha';

async function waitForPreviewTab(): Promise<vscode.Tab | undefined> {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const previewTab = vscode.window.tabGroups.all
      .flatMap((group) => group.tabs)
      .find(
        (tab) =>
          tab.input instanceof vscode.TabInputWebview &&
          tab.label.startsWith('Markdown Preview: '),
      );
    if (previewTab) {
      return previewTab;
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return undefined;
}

suite('extension preview lifecycle', () => {
  test(
    'handles no active document and opens a non-mutating Markdown preview',
    async function () {
      this.timeout(15_000);

      const extension = vscode.extensions.getExtension(
        'mdcommits.markdown-history-preview',
      );
      assert.ok(extension);

      await extension.activate();
      assert.equal(extension.isActive, true);
      assert.equal(
        extension.packageJSON.capabilities?.untrustedWorkspaces?.supported,
        'limited',
      );

      const commands = await vscode.commands.getCommands(true);
      assert.ok(commands.includes('mdCommits.openPreview'));

      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
      await vscode.commands.executeCommand('mdCommits.openPreview');
      assert.equal(vscode.window.activeTextEditor, undefined);

      const assets = path.join(extension.extensionPath, 'dist');
      await access(path.join(assets, 'webview.js'));
      await access(path.join(assets, 'preview.css'));
      const bundledHost = await readFile(
        path.join(assets, 'extension.js'),
        'utf8',
      );
      const bundledWebview = await readFile(
        path.join(assets, 'webview.js'),
        'utf8',
      );
      assert.match(bundledHost, /id="primary-select"/);
      assert.match(bundledHost, /id="secondary-select"/);
      assert.match(bundledHost, /id="commit-messages"/);
      assert.match(bundledHost, /id="comments-panel"/);
      assert.match(bundledHost, /id="comments-filter"/);
      assert.match(bundledHost, /id="comments-mode"/);
      assert.match(bundledHost, /id="commit-previous"/);
      assert.match(bundledHost, /id="commit-next"/);
      assert.doesNotMatch(bundledHost, /id="comments-previous"/);
      assert.doesNotMatch(bundledHost, /id="comments-next"/);
      assert.doesNotMatch(bundledHost, /commit-connector-layer/);
      assert.doesNotMatch(bundledHost, /id="github-heading"/);
      assert.doesNotMatch(bundledHost, /id="commit-heading"/);
      assert.doesNotMatch(bundledWebview, /load-comments-button/);
      assert.doesNotMatch(bundledWebview, /prepare-commit-button/);
      assert.doesNotMatch(bundledWebview, /commit-connector/);
      assert.doesNotMatch(bundledWebview, /entry\?\.authoredAt/);
      assert.doesNotMatch(bundledWebview, /entry\?\.revision/);

      const sourcePath = path.join(
        extension.extensionPath,
        'tests',
        'fixtures',
        'markdown',
        'render-cases.md',
      );
      const source = await readFile(sourcePath, 'utf8');
      const document = await vscode.workspace.openTextDocument(
        vscode.Uri.file(sourcePath),
      );
      await vscode.window.showTextDocument(document);
      await vscode.commands.executeCommand('mdCommits.openPreview');

      const previewTab = await waitForPreviewTab();
      const tabDetails = vscode.window.tabGroups.all
        .flatMap((group) => group.tabs)
        .map((tab) => ({
          label: tab.label,
          inputType: tab.input?.constructor.name,
          viewType:
            tab.input instanceof vscode.TabInputWebview
              ? tab.input.viewType
              : undefined,
        }));
      assert.ok(previewTab, JSON.stringify(tabDetails));
      assert.equal(document.getText(), source);

      const editor = await vscode.window.showTextDocument(document);
      const liveText = `${source}\nLive preview update check.\n`;
      try {
        assert.equal(
          await editor.edit((builder) =>
            builder.replace(
              new vscode.Range(
                document.positionAt(0),
                document.positionAt(document.getText().length),
              ),
              liveText,
            ),
          ),
          true,
        );
        assert.ok(document.getText().includes('Live preview update check.'));
        await new Promise((resolve) => setTimeout(resolve, 150));
        assert.ok(await waitForPreviewTab());
      } finally {
        if (document.getText() !== source) {
          await editor.edit((builder) =>
            builder.replace(
              new vscode.Range(
                document.positionAt(0),
                document.positionAt(document.getText().length),
              ),
              source,
            ),
          );
          await document.save();
        }
      }

      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
      assert.equal(
        vscode.window.tabGroups.all
          .flatMap((group) => group.tabs)
          .some(
            (tab) =>
              tab.input instanceof vscode.TabInputWebview &&
              tab.label.startsWith('Markdown Preview: '),
          ),
        false,
      );
      assert.equal(document.getText(), source);
    },
  );
});
