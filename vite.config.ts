import react from "@vitejs/plugin-react";
import { visualizer } from "rollup-plugin-visualizer";
import { defineConfig } from "vite-plus";

const SIGNED_IN_SHARED_MODULES =
  /src[\\/](?:components[\\/]layout|contexts|lib[\\/]database)|lucide-react[\\/]dist[\\/]esm[\\/]icons/;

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
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            // Claim everything needed for the first paint, so the group below
            // cannot pull shared dependencies such as React out of it.
            { name: "initial", tags: ["$initial"], priority: 2 },
            // The layout shares many tiny modules with the pages. As separate
            // files they cost signed-in users an extra round trip.
            {
              name: "signed-in",
              test: SIGNED_IN_SHARED_MODULES,
              minShareCount: 2,
              priority: 1,
            },
          ],
        },
      },
    },
  },
  optimizeDeps: {
    include: ["lucide-react"],
  },
}));
