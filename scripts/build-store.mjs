import { spawnSync } from 'node:child_process';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

const root = fileURLToPath(new URL('../', import.meta.url));
const wxt = join(root, 'node_modules/wxt/bin/wxt.mjs');
const build = spawnSync(process.execPath, [wxt, 'build'], {
  cwd: root,
  env: { ...process.env, XSTASH_STORE: '1' },
  stdio: 'inherit',
});
if (build.status !== 0) process.exit(build.status ?? 1);

const outputDir = join(root, '.output/chrome-mv3');
const manifest = JSON.parse(await readFile(join(outputDir, 'manifest.json'), 'utf8'));
if (manifest.key) throw new Error('Store manifest must not contain the local development key.');

const zip = new JSZip();
async function addDirectory(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) await addDirectory(path);
    else zip.file(relative(outputDir, path), await readFile(path));
  }
}
await addDirectory(outputDir);

const releaseDir = join(root, 'release');
await mkdir(releaseDir, { recursive: true });
const filename = `postkeep-${manifest.version}-chrome-web-store.zip`;
await writeFile(join(releaseDir, filename), await zip.generateAsync({
  type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: { level: 9 },
}));
console.log(`Created release/${filename}`);
