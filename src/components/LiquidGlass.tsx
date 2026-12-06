import { useMemo, type PointerEvent } from "react";

/**
 * Liquid-glass lens filters (Apple "Liquid Glass" style): instead of only blurring, the backdrop is
 * refracted near the edges of a shape like a thick lens, and stays undistorted in the middle.
 *
 * For each shape a displacement map is generated once on a canvas: inside a bezel band along the rounded
 * outline, pixels are displaced toward the inside (magnification at the rim); R/G encode x/y. The SVG
 * filters are referenced from CSS as `backdrop-filter: url(#lg-lens-…)` (Chromium/Edge – the app's runtime;
 * other engines fall back to the plain blur declared before it).
 */

interface LensShape {
  id: string;
  w: number;
  h: number;
  /** corner radius in map pixels (h/2 = capsule) */
  r: number;
  /** width of the refracting rim in map pixels */
  bezel: number;
  /** strength in CSS px */
  scale: number;
}

const SHAPES: LensShape[] = [
  { id: "lg-lens-pill", w: 512, h: 128, r: 64, bezel: 34, scale: 26 },
  { id: "lg-lens-card", w: 360, h: 256, r: 40, bezel: 42, scale: 34 },
  { id: "lg-lens-panel", w: 200, h: 512, r: 36, bezel: 28, scale: 26 },
  { id: "lg-lens-round", w: 192, h: 192, r: 96, bezel: 48, scale: 22 },
];

/** Signed distance to a rounded rectangle (negative inside), standard SDF. */
function sdRoundRect(x: number, y: number, w: number, h: number, r: number): number {
  const px = Math.abs(x - w / 2) - (w / 2 - r);
  const py = Math.abs(y - h / 2) - (h / 2 - r);
  const ox = Math.max(px, 0);
  const oy = Math.max(py, 0);
  return Math.hypot(ox, oy) + Math.min(Math.max(px, py), 0) - r;
}

/** Inside depth (positive inside) and outward unit normal. */
export function roundedRectField(x: number, y: number, w: number, h: number, r: number): { d: number; nx: number; ny: number } {
  const e = 0.5;
  const sd = sdRoundRect(x, y, w, h, r);
  const gx = sdRoundRect(x + e, y, w, h, r) - sdRoundRect(x - e, y, w, h, r);
  const gy = sdRoundRect(x, y + e, w, h, r) - sdRoundRect(x, y - e, w, h, r);
  const len = Math.hypot(gx, gy) || 1;
  return { d: -sd, nx: gx / len, ny: gy / len };
}

export function lensMapDataUrl(s: LensShape): string | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = s.w;
  canvas.height = s.h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const img = ctx.createImageData(s.w, s.h);
  for (let y = 0; y < s.h; y++) {
    for (let x = 0; x < s.w; x++) {
      const { d, nx, ny } = roundedRectField(x + 0.5, y + 0.5, s.w, s.h, s.r);
      let dx = 0;
      let dy = 0;
      if (d > 0 && d < s.bezel) {
        const t = 1 - d / s.bezel; // 1 at the rim, 0 at the inner edge of the bezel
        const m = t * t * (3 - 2 * t); // smooth falloff
        dx = -nx * m; // sample towards the inside → magnified, bent rim
        dy = -ny * m;
      }
      const i = (y * s.w + x) * 4;
      img.data[i] = Math.round(128 + dx * 127);
      img.data[i + 1] = Math.round(128 + dy * 127);
      img.data[i + 2] = 128;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL("image/png");
}

/** Mounted once at the app root; invisible. */
export function LiquidGlassFilters() {
  const maps = useMemo(() => SHAPES.map((s) => ({ s, url: lensMapDataUrl(s) })), []);
  return (
    <svg width="0" height="0" style={{ position: "absolute", pointerEvents: "none" }} aria-hidden="true" focusable="false">
      {maps.map(({ s, url }) =>
        url ? (
          <filter key={s.id} id={s.id} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
            <feImage href={url} x="0" y="0" width="100%" height="100%" preserveAspectRatio="none" result="map" />
            <feDisplacementMap in="SourceGraphic" in2="map" scale={s.scale} xChannelSelector="R" yChannelSelector="G" />
          </filter>
        ) : null,
      )}
    </svg>
  );
}

/** Pointer-following specular highlight for `.lg` surfaces. */
export function trackSheen(e: PointerEvent<HTMLElement>) {
  const el = e.currentTarget;
  const r = el.getBoundingClientRect();
  el.style.setProperty("--mx", `${e.clientX - r.left}px`);
  el.style.setProperty("--my", `${e.clientY - r.top}px`);
}
