import path from "path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "."),
    },
  },
  test: {
    coverage: {
      provider: "v8",
      reporter: ["text", "json-summary", "lcov"],
      reportsDirectory: "coverage",
      include: ["lib/**/*.ts", "app/api/**/*.ts", "hooks/**/*.ts"],
      exclude: [
        "**/*.test.ts",
        "**/*.test.tsx",
        "types/**",
        "test/**",
        "**/*.d.ts",
      ],
    },
    projects: [
      {
        extends: true,
        test: {
          name: "node",
          environment: "node",
          include: ["**/*.test.ts"],
          exclude: ["**/*.hook.test.ts", "node_modules/**", ".next/**"],
        },
      },
      {
        extends: true,
        test: {
          name: "dom",
          environment: "happy-dom",
          include: ["**/*.test.tsx", "**/*.hook.test.ts"],
          exclude: ["node_modules/**", ".next/**"],
        },
      },
    ],
  },
});
