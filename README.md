# Terrain Analysis Simulator – frontend ("חדר ניתוח")

React + TypeScript + Vite + CesiumJS + Zustand + Tailwind. Hebrew RTL UI of the offline terrain-analysis training
simulator. All data and computations come from the backend (sibling folder `TerrainAnalysis-backend`, `/api/v1`).

## Layout
```
src/map/        Cesium viewer wrapper (MapController), tiling math
src/tools/      drawing / measurement / teleport / coordinate logic (no React)
src/state/      Zustand store
src/api/        typed API client (same-origin /api/v1 only)
src/exercises/  exam session logic · src/tutorial/ lessons · src/admin/ instructor screens
e2e/            Playwright end-to-end tests (start a throw-away backend from ../TerrainAnalysis-backend)
```

## Development
Node.js 22+.
```
npm install
npm run dev          # http://127.0.0.1:5173 – /api goes to the backend on 127.0.0.1:8765 (TA_API_URL)
npm test
npm run build
npx playwright test  # after a build
```

## Deployment
- Closed network: the built `dist/` is served by the backend (`start.cmd` in `../TerrainAnalysis-backend`, guide
  `INSTALL-he.md` there). Both folders side by side; `npm run prepare-offline` in the backend builds this one too.
- Internet test site: Vercel (`vercel.json`), with the backend on Render.
# TerrainAnalysis-frontend
