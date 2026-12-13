import { readFileSync } from 'node:fs';
import { defineConfig, lazyPlugins } from 'vite-plus';
import monkey from 'vite-plugin-monkey';

const pkg = JSON.parse(readFileSync('./package.json', 'utf-8')) as {
  version: string;
  description: string;
  license: string;
};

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
      build: { fileName: 'better-rule34.user.js' },
      userscript: {
        name: 'Better Rule34Video',
        namespace: 'https://github.com/quantavil/userscript/',
        version: pkg.version,
        description: pkg.description,
        match: [
          '*://*.rule34video.com/*',
          '*://rule34video.com/*',
          '*://*.rule35video.com/*',
          '*://rule35video.com/*',
        ],
        license: pkg.license,
        'run-at': 'document-end',
      },
    }),
  ]),
});
