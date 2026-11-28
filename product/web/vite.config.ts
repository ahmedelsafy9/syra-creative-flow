import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Phase 2: the UI runs on its own with a simulated production (src/mock). In Phase 3 the Flow Server serves the built
// UI and the /api routes; during development `/api` is proxied to it.
export default defineConfig({
  plugins: [react()],
  server: {
    host: "127.0.0.1",
    port: 5317,
    strictPort: true,
    proxy: { "/api": "http://127.0.0.1:4310" },
  },
});
