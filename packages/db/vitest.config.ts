import { defineConfig } from "vitest/config"

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    // Each test creates a fresh PGlite database and replays all migrations; full parallel runs can exceed 30s
    testTimeout: 60000,
    hookTimeout: 60000,
  },
})
