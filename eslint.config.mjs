import js from "@eslint/js";
import nextPlugin from "@next/eslint-plugin-next";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

/**
 * ESLint satu pintu untuk seluruh monorepo (flat config). `pnpm lint` di root memeriksa
 * semuanya sekali jalan; `pnpm lint` di dalam paket memakai konfigurasi yang sama.
 * Gaya penulisan sengaja tidak diatur di sini — hanya kesalahan nyata.
 */
export default tseslint.config(
  {
    ignores: [
      "**/node_modules/", "**/.next/", "**/dist/", "**/coverage/", "**/storybook-static/",
      "**/playwright-report/", "**/test-results/",
      "**/public/sw*.js", "**/public/swe-worker*.js", // keluaran Serwist
      "**/next-env.d.ts",                             // dibuat Next
      "docs/",                                        // prototipe, bukan kode aplikasi
      ".claude/",                                     // worktree & konfigurasi lokal
    ],
  },
  { linterOptions: { reportUnusedDisableDirectives: "error" } },

  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      // awalan _ = sengaja tidak dipakai
      "@typescript-eslint/no-unused-vars": ["error", {
        argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_",
      }],
      // `n.has(k) ? n.delete(k) : n.add(k)` boleh; ternary tanpa efek samping tetap ditolak
      "@typescript-eslint/no-unused-expressions": ["error", { allowTernary: true }],
    },
  },

  // React: aplikasi web + design system
  {
    files: ["apps/web/**/*.{ts,tsx}", "packages/design-system/**/*.{ts,tsx}"],
    plugins: { "react-hooks": reactHooks },
    rules: { "react-hooks/rules-of-hooks": "error", "react-hooks/exhaustive-deps": "error" },
  },

  // Aturan khusus Next.js. Plugin memakai v15 walau aplikasi Next 14: v14 rusak di ESLint 9.
  {
    files: ["apps/web/**/*.{ts,tsx}"],
    plugins: { "@next/next": nextPlugin },
    settings: { next: { rootDir: "apps/web/" } },
    rules: { ...nextPlugin.configs.recommended.rules, ...nextPlugin.configs["core-web-vitals"].rules },
  },

  // Skrip & berkas konfigurasi yang berjalan di Node
  { files: ["**/*.{js,mjs,cjs}"], languageOptions: { globals: globals.node } },
  { files: ["**/*.cjs"], rules: { "@typescript-eslint/no-require-imports": "off" } },
);
