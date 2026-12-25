import fs from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

/**
 * `public/assets/raw/` is a git-ignored cache of source photos used only by
 * scripts/build-local-assets.mjs. It must never ship in the production bundle.
 */
function pruneLocalAssetCache(): Plugin {
  return {
    name: "zipgrip-prune-local-asset-cache",
    apply: "build",
    closeBundle() {
      for (const staleDir of ["assets/raw", "assets/aistudio"]) {
        const target = path.resolve(import.meta.dirname, "dist", staleDir);
        if (fs.existsSync(target)) fs.rmSync(target, { recursive: true, force: true });
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), pruneLocalAssetCache()],
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname, "./src"),
    },
  },
  server: {
    port: 3000,
    strictPort: true,
  },
  preview: {
    port: 3000,
    strictPort: true,
  },
});
