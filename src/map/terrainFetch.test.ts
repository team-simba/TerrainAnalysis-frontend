import { afterEach, describe, expect, it, vi } from "vitest";
import { fetchTerrainTile, terrainLoad } from "./terrainFetch";

const ok = () => new Response(new Float32Array([1, 2, 3, 4]).buffer, { status: 200 });

describe("terrain tile requests", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it("retries while the server is busy, then succeeds", async () => {
    vi.useFakeTimers();
    const f = vi.fn().mockResolvedValueOnce(new Response("", { status: 502 })).mockRejectedValueOnce(new TypeError("net")).mockResolvedValue(ok());
    vi.stubGlobal("fetch", f);
    const p = fetchTerrainTile("/t");
    await vi.runAllTimersAsync();
    expect(Array.from(await p)).toEqual([1, 2, 3, 4]);
    expect(f).toHaveBeenCalledTimes(3);
  });

  it("a client error fails at once (no retry)", async () => {
    const f = vi.fn().mockResolvedValue(new Response("", { status: 404 }));
    vi.stubGlobal("fetch", f);
    await expect(fetchTerrainTile("/t")).rejects.toThrow("HTTP 404");
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("gives up after the last retry", async () => {
    vi.useFakeTimers();
    const f = vi.fn().mockResolvedValue(new Response("", { status: 503 }));
    vi.stubGlobal("fetch", f);
    const p = fetchTerrainTile("/t");
    const done = expect(p).rejects.toThrow("HTTP 503");
    await vi.runAllTimersAsync();
    await done;
    expect(f).toHaveBeenCalledTimes(5);
  });

  it("never more than six requests at a time", async () => {
    let peak = 0;
    let inFlight = 0;
    const f = vi.fn(async () => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 5));
      inFlight--;
      return ok();
    });
    vi.stubGlobal("fetch", f);
    await Promise.all(Array.from({ length: 30 }, (_, i) => fetchTerrainTile(`/t${i}`)));
    expect(peak).toBe(6);
    expect(terrainLoad()).toEqual({ active: 0, queued: 0 });
  });
});
