const eslint = require('@eslint/js');
const tseslint = require('typescript-eslint');

module.exports = tseslint.config(
  {
    ignores: ['.generated/**', 'dist/**', 'dist-ops/**', 'drizzle/**', 'eslint.config.js', 'scripts/**'],
  },
  eslint.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: {
      globals: {
        console: 'readonly',
        process: 'readonly',
      },
      parserOptions: {
        project: './tsconfig.json',
        tsconfigRootDir: __dirname,
      },
    },
    rules: {
      '@typescript-eslint/consistent-type-imports': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },
  { files: ['gift/**/*.ts'], languageOptions: { parserOptions: { project: './gift/tsconfig.json' } } },
  {
    files: ['gift/**/*.js', 'gift/**/*.mjs'],
    languageOptions: {
      globals: Object.fromEntries(
        'document window URLSearchParams location sessionStorage navigator qrcodegen fetch setTimeout clearTimeout setInterval clearInterval requestAnimationFrame Image Option'
          .split(' ')
          .map((key) => [key, 'readonly']),
      ),
      parserOptions: { project: false },
    },
  },
);
