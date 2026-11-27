// Bundles the game server (and its `ws` dependency) into one file: dist/server/index.js.
import { build } from 'esbuild';
await build({
  entryPoints: ['src/server/index.ts'],
  outfile: 'dist/server/index.js',
  bundle: true, platform: 'node', format: 'esm', target: 'node20', sourcemap: true,
  external: ['bufferutil', 'utf-8-validate'],
  alias: { '@shared': './src/shared' },
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
});
console.log('built dist/server/index.js');
