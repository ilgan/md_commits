import { copyFile, mkdir } from 'node:fs/promises';
import { watch as watchFile } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const root = path.dirname(fileURLToPath(import.meta.url));
const watch = process.argv.includes('--watch');

async function build() {
  await mkdir(path.join(root, 'dist'), { recursive: true });

  await Promise.all([
    esbuild.build({
      entryPoints: [path.join(root, 'src', 'extension.ts')],
      outfile: path.join(root, 'dist', 'extension.js'),
      bundle: true,
      platform: 'node',
      target: 'node18',
      format: 'cjs',
      external: ['vscode'],
      sourcemap: true,
    }),
    esbuild.build({
      entryPoints: [path.join(root, 'src', 'webview', 'main.ts')],
      outfile: path.join(root, 'dist', 'webview.js'),
      bundle: true,
      platform: 'browser',
      target: 'es2022',
      format: 'iife',
      sourcemap: true,
    }),
    copyFile(
      path.join(root, 'src', 'webview', 'preview.css'),
      path.join(root, 'dist', 'preview.css'),
    ),
  ]);
}

if (watch) {
  await build();
  const context = await esbuild.context({
    entryPoints: [path.join(root, 'src', 'extension.ts')],
    outfile: path.join(root, 'dist', 'extension.js'),
    bundle: true,
    platform: 'node',
    target: 'node18',
    format: 'cjs',
    external: ['vscode'],
    sourcemap: true,
  });
  await context.watch();
  const webviewContext = await esbuild.context({
    entryPoints: [path.join(root, 'src', 'webview', 'main.ts')],
    outfile: path.join(root, 'dist', 'webview.js'),
    bundle: true,
    platform: 'browser',
    target: 'es2022',
    format: 'iife',
    sourcemap: true,
  });
  await webviewContext.watch();
  watchFile(path.join(root, 'src', 'webview', 'preview.css'), () => {
    copyFile(
      path.join(root, 'src', 'webview', 'preview.css'),
      path.join(root, 'dist', 'preview.css'),
    ).catch((error) => console.error(error));
  });
  console.log('watch ready');
} else {
  await build();
}
