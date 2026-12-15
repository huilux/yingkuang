import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import process from "node:process";
import { readFileSync } from "node:fs";
import { catalogModule } from "./scripts/catalog-module.mjs";
const host = process.env.TAURI_DEV_HOST;

// https://vite.dev/config/
export default defineConfig(() => ({
  plugins: [
    react(),
    {
      name: "compact-template-catalog",
      apply: "build",
      enforce: "pre",
      resolveId(source) {
        if (source === "./data/builtin-templates.json") return "\0builtin-templates.js";
      },
      load(id) {
        if (id !== "\0builtin-templates.js") return;
        return catalogModule(readFileSync(new URL("./src/data/builtin-templates.json", import.meta.url), "utf8"));
      },
    },
  ],

  // Share the tree-shaken icon set across tools without deferring the first
  // render or initial focus of project and batch dialogs.
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: "workspace-icons",
              test: /[\\/]@phosphor-icons[\\/]react[\\/]/,
              includeDependenciesRecursively: false,
            },
          ],
        },
      },
    },
  },

  // Vite options tailored for Tauri development and only applied in `tauri dev` or `tauri build`
  //
  // 1. prevent Vite from obscuring rust errors
  clearScreen: false,
  // 2. tauri expects a fixed port, fail if that port is not available
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      // 3. tell Vite to ignore watching `src-tauri`
      ignored: ["**/src-tauri/**"],
    },
  },
}));
