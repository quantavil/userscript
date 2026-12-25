import { readFileSync } from "node:fs";
import { defineConfig, lazyPlugins } from "vite-plus";
import monkey from "vite-plugin-monkey";

const pkg = JSON.parse(readFileSync("./package.json", "utf-8"));
const DIST_URL =
  "https://raw.githubusercontent.com/quantavil/userscript/main/better-alternativeto/dist/better-alternativeto.user.js";

export default defineConfig({
  fmt: { ignorePatterns: ["dist/**", "**/*.md"] },
  lint: {
    ignorePatterns: ["dist/**"],
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: { "vite-plus/prefer-vite-plus-imports": "error" },
    options: { typeAware: true, typeCheck: true },
  },
  build: { outDir: "dist" },
  plugins: lazyPlugins(() => [
    monkey({
      entry: "src/main.ts",
      build: { fileName: "better-alternativeto.user.js" },
      userscript: {
        name: "Better AlternativeTo",
        namespace: "https://github.com/quantavil/userscript/",
        version: pkg.version,
        description: pkg.description,
        author: pkg.author,
        match: ["*://*.alternativeto.net/*"],
        grant: [],
        noframes: true,
        license: pkg.license,
        downloadURL: DIST_URL,
        updateURL: DIST_URL,
      },
    }),
  ]),
});
