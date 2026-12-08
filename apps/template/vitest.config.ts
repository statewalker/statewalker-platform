import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    // The browser tests start a server and Chromium once per file.
    testTimeout: 30_000,
    hookTimeout: 60_000,
    env: {
      // The app @statewalker/app-shell.node builds and launches: this one.
      STATEWALKER_APP_ROOT: import.meta.dirname,
      // Chromium takes its language from the environment, and the app translates itself to it
      // (system.l10n): pin English.
      LANG: "en_US.UTF-8",
      LANGUAGE: "en",
      LC_ALL: "en_US.UTF-8",
    },
  },
});
