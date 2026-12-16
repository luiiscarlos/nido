import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Tauri loads the dev server on a fixed port.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // The CSP has no `data:` for fonts: never inline them.
  build: { assetsInlineLimit: (file) => (file.endsWith(".woff2") ? false : undefined) },
  clearScreen: false,
  server: { port: 1420, strictPort: true },
});
