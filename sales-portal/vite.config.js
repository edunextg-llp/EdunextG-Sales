import path from "node:path";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// Sales Portal: the app a sales person (made on DMS > Sales Persons) signs in to. It is served
// at /sales-portal/ on the SAME origin as the main site, so they sign in on the main site's
// sign-in page and share its login.
//
// Production: `npm run build` -> dist/. Serve dist/ at https://<main site>/sales-portal/ and
// send every unknown /sales-portal/* path to /sales-portal/index.html. /api must be on the same
// origin (the app calls /api/sales-portal/...). The dev proxy below is not used in production.
//
// Dev: runs on port 3003 and sends /api to the backend (2002).
export default defineConfig({
  // The router reads this (BrowserRouter basename = import.meta.env.BASE_URL).
  base: "/sales-portal/",
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, "./src") },
  },

  // `npm run dev` only (ignored by `npm run build`).
  server: {
    port: 3003,
    strictPort: true,
    host: true,
    proxy: { "/api": { target: "http://localhost:2002", changeOrigin: true } },
  },
  // `npm run preview` (try the production build locally).
  preview: {
    port: 3003,
    strictPort: true,
    host: true,
    proxy: { "/api": { target: "http://localhost:2002", changeOrigin: true } },
  },

  build: {
    outDir: "dist",
    emptyOutDir: true,
    sourcemap: false,
    target: "es2020",
    chunkSizeWarningLimit: 1000,
  },
});
