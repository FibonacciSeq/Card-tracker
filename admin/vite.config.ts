import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// In development the admin calls the API through this proxy. In production it
// is either same-origin (behind Caddy) or cross-origin on Vercel via
// VITE_API_BASE_URL, with CORS and CSP configured for the API origin.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    // Allow opening the dev server through VS Code port forwarding
    // (https://{tunnelId}-{port}.{region}.devtunnels.ms). API calls stay
    // same-origin because the /v1 proxy below forwards them server-side.
    allowedHosts: [".devtunnels.ms"],
    headers: {
      "Content-Security-Policy":
        "default-src 'self'; connect-src 'self' ws://127.0.0.1:5173 http://127.0.0.1:8000; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; script-src 'self' 'unsafe-inline'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
    proxy: {
      "/v1": {
        target: process.env.CARDTRACKER_API_URL ?? "http://127.0.0.1:8000",
        changeOrigin: true,
      },
    },
  },
  preview: {
    headers: {
      "Content-Security-Policy":
        "default-src 'self'; connect-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  },
  build: {
    outDir: "dist",
    // Production bundles are served publicly. Do not ship source maps; if
    // crash reporting needs them, upload them privately in CI (hidden mode)
    // instead of placing `.map` files next to the bundle.
    sourcemap: false,
  },
});
