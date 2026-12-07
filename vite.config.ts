import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { BRAND, BRAND_DESC } from "./src/brand.ts";

// Fills %BRAND% / %BRAND_DESC% in the HTML pages from src/brand.ts.
const brandHtml = {
  name: "brand-html",
  transformIndexHtml: (html: string) => html.replaceAll("%BRAND_DESC%", BRAND_DESC).replaceAll("%BRAND%", BRAND),
};

// One page: the client at /. (The old /classic/ client was taken out before deployment.)
// `npm run dev` serves on :5173 and proxies the API/WebSocket to `wrangler dev` on :8787.
export default defineConfig({
  plugins: [react(), brandHtml],
  server: {
    proxy: {
      "/api": "http://127.0.0.1:8787",
      "/health": "http://127.0.0.1:8787",
      "/room": { target: "ws://127.0.0.1:8787", ws: true },
    },
  },
  build: {
    outDir: "dist",
    chunkSizeWarningLimit: 2000,
  },
});
