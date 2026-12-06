// --- terrain tile requests ----------------------------------------------------------------------------------------
// Cesium does not throttle a custom heightmap provider: without a limit a view sends dozens at once and a small
// server answers some with 502. At most TERRAIN_PARALLEL at a time; a busy / unreachable server is retried.
const TERRAIN_PARALLEL = 6;
const TERRAIN_RETRIES_MS = [500, 1000, 2000, 4000];
let terrainActive = 0;
const terrainQueue: (() => void)[] = [];

async function terrainSlot<T>(job: () => Promise<T>): Promise<T> {
  if (terrainActive >= TERRAIN_PARALLEL) await new Promise<void>((go) => terrainQueue.push(go));
  terrainActive++;
  try {
    return await job();
  } finally {
    terrainActive--;
    terrainQueue.shift()?.();
  }
}

/** One terrain tile (Float32 heights), retrying while the server is busy (5xx / no answer); 4xx fails at once. */
export async function fetchTerrainTile(url: string): Promise<Float32Array> {
  for (let attempt = 0; ; attempt++) {
    let retryable: boolean;
    try {
      const r = await terrainSlot(() => fetch(url));
      if (r.ok) return new Float32Array(await r.arrayBuffer());
      retryable = r.status >= 500 || r.status === 429;
      if (!retryable || attempt >= TERRAIN_RETRIES_MS.length) throw new Error(`HTTP ${r.status}`);
    } catch (e) {
      if (e instanceof Error && e.message.startsWith("HTTP ")) throw e;
      if (attempt >= TERRAIN_RETRIES_MS.length) throw e;
    }
    await new Promise((res) => setTimeout(res, TERRAIN_RETRIES_MS[attempt]));
  }
}

/** For tests: requests in flight / waiting. */
export function terrainLoad() {
  return { active: terrainActive, queued: terrainQueue.length };
}
