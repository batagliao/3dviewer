// @ts-nocheck — separate vitest config (excluded from svelte-check via tsconfig)
import { defineConfig } from "vitest/config";
import { svelte } from "@sveltejs/vite-plugin-svelte";

export default defineConfig({
  // jsdom needs no Vite CSS preprocessing for component styles.
  plugins: [svelte({ hot: false, configFile: false })],
  resolve: { conditions: ["browser"] },
  test: { environment: "jsdom", include: ["src/**/*.{test,spec}.ts"] }
});
