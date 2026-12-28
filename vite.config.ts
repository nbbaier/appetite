import react from "@vitejs/plugin-react";
import { visualizer } from "rollup-plugin-visualizer";
import { defineConfig } from "vite-plus";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  run: {
    tasks: {
      "types:cached": {
        // tsrs reads its own build info. Force a fresh check on misses and
        // keep the inputs in sync with both referenced TypeScript projects.
        command: "tsrs -b --noEmit --force",
        cache: {
          input: [
            "src/**",
            "tsconfig*.json",
            "vite.config.ts",
            "package.json",
            "bun.lock",
          ],
          output: ["tsconfig.app.tsbuildinfo", "tsconfig.node.tsbuildinfo"],
        },
      },
    },
  },
  plugins: [
    react(),
    // Bundle analyzer - only in analyze mode
    mode === "analyze"
      ? visualizer({
          open: true,
          filename: "dist/stats.html",
          gzipSize: true,
          brotliSize: true,
        })
      : undefined,
  ].filter(Boolean),
  optimizeDeps: {
    include: ["lucide-react"],
  },
}));
