/**
 * Decorative contour lines for the start screen background.
 *
 * A synthetic, deterministic height field (a few smooth hills, a ridge and a valley – no real place) is
 * contoured with marching squares. Purely visual: never used as terrain or for any measurement.
 */

export type Field = (x: number, y: number) => number;

interface Hill {
  x: number;
  y: number;
  h: number;
  rx: number;
  ry: number;
  rot: number;
}

const HILLS: Hill[] = [
  { x: 0.24, y: 0.3, h: 1.0, rx: 0.2, ry: 0.13, rot: 0.5 },
  { x: 0.78, y: 0.72, h: 0.9, rx: 0.17, ry: 0.22, rot: -0.4 },
  { x: 0.7, y: 0.18, h: 0.55, rx: 0.12, ry: 0.09, rot: 1.1 },
  { x: 0.35, y: 0.82, h: 0.6, rx: 0.15, ry: 0.1, rot: -0.9 },
  { x: 0.52, y: 0.5, h: -0.45, rx: 0.1, ry: 0.28, rot: 0.25 }, // valley
  { x: 0.95, y: 0.4, h: 0.5, rx: 0.1, ry: 0.16, rot: 0.2 },
  { x: 0.06, y: 0.7, h: 0.45, rx: 0.12, ry: 0.12, rot: 0 },
];

/** Smooth synthetic terrain on the unit square (x right, y down). */
export const syntheticField: Field = (x, y) => {
  let z = 0.18 * Math.sin(3.1 * x + 1.3) * Math.cos(2.3 * y - 0.4) + 0.06 * Math.sin(9 * x + 4 * y);
  for (const k of HILLS) {
    const c = Math.cos(k.rot);
    const s = Math.sin(k.rot);
    const dx = x - k.x;
    const dy = y - k.y;
    const u = (dx * c + dy * s) / k.rx;
    const v = (-dx * s + dy * c) / k.ry;
    z += k.h * Math.exp(-(u * u + v * v) / 2);
  }
  return z;
};

export interface ContourLevel {
  level: number;
  /** SVG path data (straight segments) in the [0,w]×[0,h] frame. */
  d: string;
  /** Every 5th level is an "index" contour, drawn heavier like on survey maps. */
  index: boolean;
}

/**
 * Marching squares: line segments of ``field = level`` on an nx × ny grid over a w × h frame.
 * Returns the number of segments too, for testing.
 */
export function contourLevel(field: Field, level: number, w: number, h: number, nx: number, ny: number): { d: string; segments: number } {
  const vals: number[] = new Array((nx + 1) * (ny + 1));
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) vals[j * (nx + 1) + i] = field(i / nx, j / ny);
  const sx = w / nx;
  const sy = h / ny;
  const parts: string[] = [];
  const f = (n: number) => n.toFixed(1);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const a = vals[j * (nx + 1) + i]; // top-left
      const b = vals[j * (nx + 1) + i + 1]; // top-right
      const c = vals[(j + 1) * (nx + 1) + i + 1]; // bottom-right
      const e = vals[(j + 1) * (nx + 1) + i]; // bottom-left
      const code = (a > level ? 8 : 0) | (b > level ? 4 : 0) | (c > level ? 2 : 0) | (e > level ? 1 : 0);
      if (code === 0 || code === 15) continue;
      const x0 = i * sx;
      const y0 = j * sy;
      const t = (p: number, q: number) => (level - p) / (q - p);
      const top = () => [x0 + t(a, b) * sx, y0];
      const right = () => [x0 + sx, y0 + t(b, c) * sy];
      const bottom = () => [x0 + t(e, c) * sx, y0 + sy];
      const left = () => [x0, y0 + t(a, e) * sy];
      const seg = (p: number[], q: number[]) => parts.push(`M${f(p[0])} ${f(p[1])}L${f(q[0])} ${f(q[1])}`);
      switch (code) {
        case 1: case 14: seg(left(), bottom()); break;
        case 2: case 13: seg(bottom(), right()); break;
        case 3: case 12: seg(left(), right()); break;
        case 4: case 11: seg(top(), right()); break;
        case 6: case 9: seg(top(), bottom()); break;
        case 7: case 8: seg(left(), top()); break;
        case 5: seg(left(), top()); seg(bottom(), right()); break;
        case 10: seg(top(), right()); seg(left(), bottom()); break;
      }
    }
  }
  return { d: parts.join(""), segments: parts.length };
}

export function contours(field: Field, w: number, h: number, nx: number, ny: number, levels: number[]): ContourLevel[] {
  return levels.map((level, k) => ({ level, d: contourLevel(field, level, w, h, nx, ny).d, index: k % 5 === 0 }));
}
