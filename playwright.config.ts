import { defineConfig } from "@playwright/test";
import path from "node:path";

const PORT = 8799;
/** The backend folder (TerrainAnalysis-backend next to this one unless TA_BACKEND_DIR says otherwise). */
export const BACKEND_DIR = path.resolve(process.env.TA_BACKEND_DIR ?? path.join(import.meta.dirname, "../TerrainAnalysis-backend"));

export default defineConfig({
  testDir: "./e2e",
  // headless runs use software WebGL (no GPU): the map-heavy tests need room on slower machines
  timeout: 180_000,
  expect: { timeout: 20_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    viewport: { width: 1366, height: 768 },
    // WebGL in headless Chromium
    launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] },
  },
  webServer: {
    // a throw-away backend: in-memory MongoDB + temporary data folder (never the real database), serving dist/
    command: "npx tsx scripts/throwawayServer.ts e2e",
    cwd: BACKEND_DIR,
    url: `http://127.0.0.1:${PORT}/api/v1/health`,
    reuseExistingServer: false,
    timeout: 120_000,
    env: { TA_PORT: String(PORT), TA_WEB_DIST_DIR: path.resolve(import.meta.dirname, "dist") },
  },
});
