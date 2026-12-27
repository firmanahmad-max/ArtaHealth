import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

/** Unit test untuk `lib/` (Dexie berjalan di atas fake-indexeddb). E2E tetap milik Playwright. */
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } },
  test: { include: ["lib/**/*.test.ts"] },
});
