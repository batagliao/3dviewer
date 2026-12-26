import { defineConfig, mergeConfig } from "vite";
import app from "../../vite.config";

export default mergeConfig(app, defineConfig({
  build: {
    rollupOptions: {
      input: {
        app: "index.html",
        benchmark: "tools/benchmark/index.html",
      },
    },
  },
}));
