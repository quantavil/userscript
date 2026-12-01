import { readFileSync } from 'node:fs';
import preact from '@preact/preset-vite';
import monkey from 'vite-plugin-monkey';
import type { Plugin } from 'vite-plus';
import { defineConfig } from 'vite-plus';

const pkg = JSON.parse(readFileSync('./package.json', 'utf-8'));

// jsPDF dynamically imports html2canvas/canvg/dompurify for unused .html()/SVG APIs; stub them out of the userscript bundle.
function stubUnusedJspdfPlugins(): Plugin {
  const unused = new Set(['html2canvas', 'canvg', 'dompurify']);
  const virtualId = '\0unused-jspdf-optional';
  return {
    name: 'stub-unused-jspdf-plugins',
    enforce: 'pre',
    resolveId(id) {
      if (unused.has(id)) return virtualId;
      return null;
    },
    load(id) {
      if (id === virtualId) return 'export default {};';
      return null;
    },
  };
}

export default defineConfig({
  plugins: [
    stubUnusedJspdfPlugins(),
    preact(),
    monkey({
      entry: 'src/main.tsx',
      userscript: {
        name: 'Better ODeX',
        namespace: 'https://github.com/quantavil/userscript/better-odex',
        version: pkg.version,
        description: pkg.description,
        author: pkg.author,
        license: pkg.license,
        match: ['*://*.odexglobal.com/*', '*://*.odex.co/*'],
        'run-at': 'document-idle',
        grant: ['none'],
      },
      build: {
        fileName: 'better-odex.user.js',
        systemjs: 'inline',
      },
    }),
  ],
  build: {
    minify: true,
    target: 'es2022',
    rollupOptions: {
      output: {
        codeSplitting: false,
      },
    },
  },
});
