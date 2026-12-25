import { defineConfig, lazyPlugins } from "vite-plus";
import monkey from "vite-plugin-monkey";

export default defineConfig({
  fmt: { printWidth: 100, ignorePatterns: ["dist/**", "LICENSE"] },
  lint: {
    ignorePatterns: ["dist/**"],
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: { "vite-plus/prefer-vite-plus-imports": "error" },
    options: { typeAware: true, typeCheck: true },
  },
  plugins: lazyPlugins(() => [
    monkey({
      entry: "src/main.ts",
      userscript: {
        name: "Babepedia Advanced Filter & Badges",
        namespace: "quantavil/bpedia",
        version: "3.1.0",
        description:
          "Filter, sort and badge performers on Babepedia list pages without tripping the site's rate limit.",
        author: "quantavil",
        license: "GPL-3.0-or-later",
        match: ["https://www.babepedia.com/*", "https://babepedia.com/*"],
        grant: ["GM_setValue", "GM_getValue", "GM_deleteValue", "GM_listValues"],
        "run-at": "document-end",
      },
      build: {
        fileName: "bpedia-filter.user.js",
      },
    }),
  ]),
  build: {
    minify: false,
  },
});
