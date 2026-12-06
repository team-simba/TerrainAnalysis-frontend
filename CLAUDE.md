# CLAUDE.md – frontend rules

The project is two folders side by side: `TerrainAnalysis-frontend` (this one: React + Vite + TypeScript + Cesium +
Zustand + Tailwind) and `TerrainAnalysis-backend` (Node + TypeScript + Express + MongoDB). The shared project documents
(decisions, progress, API contracts) live in the backend folder's `docs/`.

Start of every session: read this file and `../TerrainAnalysis-backend/docs/PROGRESS.md`, run the tests, then continue
from the next incomplete milestone. Talk to the user in Hebrew; code in English.

## Hard rules
- Fully offline: no CDN, no online fonts/tiles/geocoding/telemetry (production build has a CSP that allows only its
  own origin). The E2E test fails on any non-local request; keep it that way.
- The backend is authoritative for geometry, CRS, elevations, measurements and grading. Cesium is display only.
- Every visible control must work. Unimplemented features are labelled "טרם מומש" – no fake buttons.
- Drawing changes go through `DrawingEngine` commands (undo/redo, stable ids); never call the features API from
  components.
- Exercise logic lives in `src/exercises/session.ts`; answers reference question row ids (per version) and stable
  option/feature ids – never labels or positions.
- DEMO data is labelled everywhere (banner).

## Commands
- `npm test` · `npx tsc -p tsconfig.json` · `npm run build` · `npm run dev` (port 5173, proxies `/api` to
  `TA_API_URL`, default `http://127.0.0.1:8765`)
- E2E: build first, then `npx playwright test` – starts a throw-away backend from `../TerrainAnalysis-backend`
  (override with `TA_BACKEND_DIR`) on :8799 with an in-memory MongoDB.
- Closed network: the backend serves `dist/` (`start.cmd` there). Internet test deployment: Vercel (`vercel.json`).

## Layout conventions
- Business logic outside React components: `src/tools/*`, `src/map/MapController.ts`, `src/state/appStore.ts`.
- Hebrew UI text; WKT/coordinates rendered in `.ltr` spans. Coordinates shown as "רוחב, אורך" (lat, lon) with a label.
