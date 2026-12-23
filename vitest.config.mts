import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "tests/{db,functions,class-data}/**/*.test.ts"],
    // Starting PostgreSQL inside a test takes a few seconds.
    hookTimeout: 60_000,
    testTimeout: 30_000,
  },
});
