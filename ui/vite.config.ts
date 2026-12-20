import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { version } from "../tauri/tauri.conf.json";

// Tauri loads the dev server on a fixed port.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // The CSP has no `data:` for fonts: never inline them.
  build: { assetsInlineLimit: (file) => (file.endsWith(".woff2") ? false : undefined) },
  // The one of the installer.
  define: { __VERSION__: JSON.stringify(version) },
  clearScreen: false,
  server: { port: 1420, strictPort: true },
});
