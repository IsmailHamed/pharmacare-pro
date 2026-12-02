import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    host: "0.0.0.0",
    port: 5173,
    strictPort: true,
    watch: {
      usePolling: true,
      interval: 1000,
      ignored: [
        "**/node_modules/**",
        "**/src-tauri/**",
        "**/e2e/**",
        "**/test-results/**",
        "**/playwright-report/**",
        "**/.git/**",
      ],
    },
  },
});
