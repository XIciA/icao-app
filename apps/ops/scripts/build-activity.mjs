import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';
await build({
  entryPoints:[fileURLToPath(new URL('../src/activity-frame.ts',import.meta.url))],
  outfile:fileURLToPath(new URL('../../../public/app-guide/activity-frame.js',import.meta.url)),
  bundle:true,platform:'browser',target:'es2020',minify:true,legalComments:'inline',
});
