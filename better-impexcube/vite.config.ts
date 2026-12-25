import monkey from "vite-plugin-monkey";
import { defineConfig } from "vite-plus";

export default defineConfig({
  plugins: [
    monkey({
      entry: "src/main.ts",
      userscript: {
        name: "Better ImpexCube",
        namespace: "https://github.com/quantavil/userscript",
        description:
          "Modern dark UI for ImpexCube export filing: one-box job search, searchable dropdowns, forgiving date entry, RITC-matched DBK schemes, one-click invoice and product switching, and typed confirmation before deleting a job.",
        match: ["*://impexcube.in/*", "*://*.impexcube.in/*"],
        license: "GPL-3.0-or-later",
        "run-at": "document-start",
        grant: ["GM_xmlhttpRequest", "unsafeWindow"],
        connect: ["impexcube.in"],
      },
    }),
  ],
  build: { minify: false },
});
