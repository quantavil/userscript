import { readFileSync } from 'node:fs';
import { defineConfig, lazyPlugins } from 'vite-plus';
import monkey from 'vite-plugin-monkey';

const pkg = JSON.parse(readFileSync('./package.json', 'utf-8')) as {
  version: string;
  description: string;
  license: string;
};

const DIST_URL =
  'https://raw.githubusercontent.com/quantavil/userscript/main/universal-preview/dist/universal-preview.user.js';

export default defineConfig({
  fmt: {
    ignorePatterns: ['dist/**'],
    semi: true,
    singleQuote: true,
  },
  lint: {
    ignorePatterns: ['dist/**'],
    jsPlugins: [{ name: 'vite-plus', specifier: 'vite-plus/oxlint-plugin' }],
    rules: { 'vite-plus/prefer-vite-plus-imports': 'error' },
    options: { typeAware: true, typeCheck: true },
  },
  build: { outDir: 'dist' },
  plugins: lazyPlugins(() => [
    monkey({
      entry: 'src/main.ts',
      build: { fileName: 'universal-preview.user.js' },
      userscript: {
        name: 'Universal Preview',
        namespace: 'https://github.com/quantavil/userscript/',
        version: pkg.version,
        description: pkg.description,
        homepageURL: 'https://github.com/quantavil/userscript/tree/main/universal-preview',
        supportURL: 'https://github.com/quantavil/userscript/issues',
        downloadURL: DIST_URL,
        updateURL: DIST_URL,
        match: ['*://*/*'],
        grant: [
          'GM_getValue',
          'GM_setValue',
          'GM_addValueChangeListener',
          'GM_registerMenuCommand',
          'GM_setClipboard',
        ],
        license: pkg.license,
        noframes: true,
        'run-at': 'document-end',
      },
    }),
  ]),
});
