// Build the unpacked extension into dist/ (runtime files only, P8).
// Usage: node scripts/build.mjs [--zip] [--dev]
import { build } from 'esbuild';
import { rmSync, mkdirSync, cpSync, readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { zipSync } from 'fflate';
import { pptxPatches } from './pptx-patches.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const src = join(root, 'src');
const dist = join(root, 'dist');
const dev = process.argv.includes('--dev');

const manifest = JSON.parse(readFileSync(join(src, 'manifest.json'), 'utf8'));
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
if (manifest.version !== pkg.version) {
  console.error(`version mismatch: manifest ${manifest.version} vs package.json ${pkg.version}`);
  process.exit(1);
}

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });

const common = {
  bundle: true,
  minify: !dev,
  legalComments: 'eof',
  target: ['chrome116'],
  logLevel: 'warning',
  loader: { '.css': 'text' },
  define: { __DEV__: String(dev) },
};

export const entries = [
  { in: 'content/main.js', out: 'content.js', format: 'iife' },
  { in: 'background/sw.js', out: 'sw.js', format: 'esm' },
  { in: 'offscreen/offscreen.js', out: 'offscreen.js', format: 'esm' },
  // Loaded by the offscreen document for the first PowerPoint file only.
  { in: 'offscreen/slides.js', out: 'slides.js', format: 'esm', plugins: [pptxPatches], external: ['pdfjs-dist'] },
];

for (const e of entries) {
  await build({ ...common, entryPoints: [join(src, e.in)], outfile: join(dist, e.out), format: e.format, plugins: e.plugins, external: e.external });
}

for (const f of ['manifest.json', 'rules.json', 'popup.html', 'popup.js', 'offscreen/offscreen.html']) {
  cpSync(join(src, f), join(dist, f.split('/').pop()));
}
cpSync(join(root, 'icons'), join(dist, 'icons'), { recursive: true });
// pdf.js (Apache-2.0): loaded lazily by the offscreen document, only for text extraction.
mkdirSync(join(dist, 'pdfjs'));
const pdfjs = join(root, 'node_modules', 'pdfjs-dist');
for (const f of ['build/pdf.min.mjs', 'build/pdf.worker.min.mjs', 'LICENSE']) cpSync(join(pdfjs, f), join(dist, 'pdfjs', f.split('/').pop()));
cpSync(join(root, 'LICENSE'), join(dist, 'LICENSE'));
writeFileSync(join(dist, 'THIRD_PARTY_NOTICES.txt'), readFileSync(join(root, 'THIRD_PARTY_NOTICES.txt')));

function walk(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    return statSync(p).isDirectory() ? walk(p) : [p];
  });
}
const files = walk(dist);
let total = 0;
for (const f of files) total += statSync(f).size;
console.log(`dist/: ${files.length} files, ${(total / 1024).toFixed(0)} KB`);
for (const f of files) console.log(`  ${relative(dist, f).padEnd(32)} ${(statSync(f).size / 1024).toFixed(1).padStart(8)} KB`);

if (process.argv.includes('--zip')) {
  const tree = {};
  for (const f of files) tree[relative(dist, f).split('\\').join('/')] = readFileSync(f);
  const out = join(root, `pesumate-plus-${manifest.version}.zip`);
  writeFileSync(out, zipSync(tree, { level: 9 }));
  console.log(`package: ${relative(root, out)} ${(statSync(out).size / 1024).toFixed(0)} KB`);
}
