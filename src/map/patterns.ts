/** Fill patterns of layer styles (display only): a small repeating tile drawn on a canvas, cached per style. */
import type { LayerStyle } from "../api/types";

export const FILL_LABEL: Record<LayerStyle["fill"], string> = {
  none: "ללא מילוי",
  solid: "מלא",
  diagonal: "קווים באלכסון",
  cross: "איקסים",
  dots: "נקודות",
  grid: "רשת",
};

export const LINE_LABEL: Record<LayerStyle["line"], string> = { solid: "קו רציף", dashed: "קו מקווקו" };

const TILE = 32;
const cache = new Map<string, HTMLCanvasElement>();

function rgba(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${a})`;
}

/** Draw the tile of a fill pattern on a 2D context of size s×s (also used for the swatch in the layers panel). */
export function paintPattern(ctx: CanvasRenderingContext2D, style: LayerStyle, s: number) {
  ctx.clearRect(0, 0, s, s);
  const k = s / TILE;
  const col = rgba(style.color, Math.min(1, style.opacity + 0.25));
  ctx.strokeStyle = col;
  ctx.fillStyle = col;
  ctx.lineWidth = 3 * k;
  ctx.lineCap = "square";
  const diag = (flip: boolean) => {
    // the diagonal plus its two wrap-around pieces, so neighbouring tiles join seamlessly
    for (const o of [-s, 0, s]) {
      ctx.beginPath();
      if (flip) {
        ctx.moveTo(o, 0);
        ctx.lineTo(o + s, s);
      } else {
        ctx.moveTo(o, s);
        ctx.lineTo(o + s, 0);
      }
      ctx.stroke();
    }
  };
  switch (style.fill) {
    case "solid":
      ctx.fillStyle = rgba(style.color, style.opacity);
      ctx.fillRect(0, 0, s, s);
      break;
    case "diagonal":
      diag(false);
      break;
    case "cross":
      diag(false);
      diag(true);
      break;
    case "dots":
      ctx.beginPath();
      ctx.arc(s / 2, s / 2, 4.5 * k, 0, Math.PI * 2);
      ctx.fill();
      break;
    case "grid":
      ctx.lineWidth = 2 * k;
      ctx.strokeRect(0, 0, s, s);
      break;
    case "none":
      break;
  }
}

/** Repeating tile for Cesium's ImageMaterialProperty. */
export function patternTile(style: LayerStyle): HTMLCanvasElement {
  const key = `${style.color}|${style.fill}|${style.opacity}`;
  let c = cache.get(key);
  if (!c) {
    c = document.createElement("canvas");
    c.width = c.height = TILE * 2; // 2× for crisp lines
    paintPattern(c.getContext("2d")!, style, TILE * 2);
    cache.set(key, c);
  }
  return c;
}
