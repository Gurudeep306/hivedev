// Bundles the Bridge into one file your Hive serves at /bridge/hive-bridge.mjs (no npm publishing needed).
import { build } from 'esbuild';
await build({
  entryPoints: ['src/cli.ts'], outfile: 'dist/hive-bridge.mjs', bundle: true, platform: 'node', target: 'node22', format: 'esm',
  banner: { js: "#!/usr/bin/env node\nimport { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  legalComments: 'eof', minify: false, sourcemap: false, logLevel: 'info',
});
