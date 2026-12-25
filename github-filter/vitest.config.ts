import { defineConfig } from "vite-plus";

// Deliberately separate from vite.config.ts so vite-plugin-monkey does not run
// during tests. happy-dom provides the DOM for the scanner, storage and app tests.
export default defineConfig({
  test: { include: ["src/**/*.test.{ts,tsx}"], environment: "happy-dom" },
});
