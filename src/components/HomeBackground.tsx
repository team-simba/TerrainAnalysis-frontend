import { useMemo } from "react";
import { contours, syntheticField } from "./contours";

const W = 1600;
const H = 1000;

/**
 * Start-screen backdrop: abstract topographic contours of a synthetic terrain (not any real area), a faint
 * survey grid and soft light. Generated locally – no images or network.
 */
export function HomeBackground() {
  const lines = useMemo(() => {
    const levels: number[] = [];
    for (let z = -0.5; z <= 1.2; z += 0.05) levels.push(Math.round(z * 100) / 100);
    return contours(syntheticField, W, H, 200, 125, levels);
  }, []);
  const grid = useMemo(() => {
    const v: number[] = [];
    for (let x = 0; x <= W; x += 160) v.push(x);
    const h: number[] = [];
    for (let y = 0; y <= H; y += 160) h.push(y);
    return { v, h };
  }, []);
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden bg-[#0a0e0c]" aria-hidden="true" data-testid="home-background">
      {/* soft light */}
      <div className="absolute inset-0 bg-[radial-gradient(60%_55%_at_22%_18%,rgba(196,228,92,0.10),transparent_70%),radial-gradient(50%_50%_at_85%_90%,rgba(227,166,107,0.08),transparent_70%),linear-gradient(180deg,#0d1311_0%,#0a0e0c_55%,#080b0a_100%)]" />
      <svg
        className="absolute inset-0 h-full w-full"
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="xMidYMid slice"
      >
        <g stroke="#c4e45c" fill="none" strokeLinecap="round">
          {lines.map((l) => (
            <path
              key={l.level}
              d={l.d}
              strokeWidth={l.index ? 1.5 : 0.75}
              strokeOpacity={l.index ? 0.2 : 0.085}
              vectorEffect="non-scaling-stroke"
            />
          ))}
        </g>
        <g stroke="#ffffff" strokeOpacity={0.045} strokeWidth={1} vectorEffect="non-scaling-stroke">
          {grid.v.map((x) => (
            <line key={`v${x}`} x1={x} y1={0} x2={x} y2={H} />
          ))}
          {grid.h.map((y) => (
            <line key={`h${y}`} x1={0} y1={y} x2={W} y2={y} />
          ))}
        </g>
        <g stroke="#c4e45c" strokeOpacity={0.35} strokeWidth={1.2} vectorEffect="non-scaling-stroke">
          {grid.v.slice(1, -1).flatMap((x, i) =>
            grid.h.slice(1, -1).filter((_, j) => (i + j) % 3 === 0).map((y) => (
              <g key={`c${x}-${y}`}>
                <line x1={x - 6} y1={y} x2={x + 6} y2={y} />
                <line x1={x} y1={y - 6} x2={x} y2={y + 6} />
              </g>
            )),
          )}
        </g>
      </svg>
      {/* vignette + calm centre for the content */}
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(8,11,10,0.55)_0%,rgba(8,11,10,0.15)_45%,rgba(8,11,10,0.85)_100%)]" />
      {/* decorative north arrow + scale bar (not a real scale) */}
      <div className="absolute bottom-6 start-6 flex items-end gap-4 text-[10px] tracking-[0.2em] text-slate-500">
        <svg width="18" height="30" viewBox="0 0 18 30" className="opacity-60">
          <path d="M9 2 L15 22 L9 18 L3 22 Z" fill="none" stroke="#c4e45c" strokeWidth="1.2" />
          <text x="9" y="30" textAnchor="middle" fill="#8a948a" fontSize="8">N</text>
        </svg>
        <div className="mb-1 flex h-1.5 w-28 overflow-hidden rounded-sm opacity-60">
          <span className="flex-1 bg-slate-400/60" />
          <span className="flex-1 bg-transparent ring-1 ring-inset ring-slate-400/60" />
          <span className="flex-1 bg-slate-400/60" />
          <span className="flex-1 bg-transparent ring-1 ring-inset ring-slate-400/60" />
        </div>
      </div>
    </div>
  );
}
