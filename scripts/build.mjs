import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
fs.rmSync(dist, { recursive: true, force: true });
fs.mkdirSync(dist, { recursive: true });

await build({
  entryPoints: [path.join(root, 'client/main.js')],
  bundle: true, minify: true, format: 'iife', target: 'es2020',
  outfile: path.join(dist, 'main.js'), legalComments: 'none',
});
for (const f of ['index.html', 'style.css']) fs.copyFileSync(path.join(root, 'client', f), path.join(dist, f));
console.log('built ->', dist);
