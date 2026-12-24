import fs from 'node:fs';
import ts from 'typescript';
const target = 'dist/gift-build/gift/public';
fs.cpSync('gift/public', target, { recursive: true });
const qr = fs
  .readFileSync('../../src/vendor/qrcodegen.ts', 'utf8')
  .replaceAll('export namespace qrcodegen', 'namespace qrcodegen');
fs.writeFileSync(
  target + '/qr.js',
  ts.transpileModule(qr, { compilerOptions: { target: ts.ScriptTarget.ES2019, module: ts.ModuleKind.None } })
    .outputText,
);
