/// <reference types="vitest/config" />
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { viteStaticCopy } from "vite-plugin-static-copy";

const cesiumBuild = "node_modules/cesium/Build/Cesium";
// Production builds get a CSP that forbids any non-local network access.
// 'unsafe-eval' is required by a dependency bundled inside Cesium (protobufjs); it does not open network access.
const CSP =
  "default-src 'self'; script-src 'self' 'unsafe-eval' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; " +
  "img-src 'self' data: blob:; connect-src 'self'; worker-src 'self' blob:; font-src 'self' data:";

function offlineCsp(): Plugin {
  return {
    name: "offline-csp",
    apply: "build",
    transformIndexHtml(html) {
      return html.replace(
        "<head>",
        `<head>
    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`,
      );
    },
  };
}

const apiTarget = process.env.TA_API_URL ?? "http://127.0.0.1:8765";

export default defineConfig({
  base: "/",
  plugins: [
    react(),
    offlineCsp(),
    tailwindcss(),
    viteStaticCopy({
      targets: [
        {
          src: `${cesiumBuild}/{Workers,ThirdParty,Assets,Widgets}/**/*`,
          dest: "cesium",
          rename: { stripBase: 4 },
        },
      ],
    }),
  ],
  server: {
    host: "127.0.0.1",
    port: 5173,
    strictPort: true,
    proxy: { "/api": { target: apiTarget, changeOrigin: false } },
  },
  preview: { host: "127.0.0.1", port: 4173 },
  build: { chunkSizeWarningLimit: 6000, sourcemap: false },
  test: {
    environment: "jsdom",
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
  },
});
