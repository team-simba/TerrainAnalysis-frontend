import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

/** Colours offered first (the server's layer palette + a few neutrals). */
const SWATCHES = [
  "#ef4444", "#f97316", "#f59e0b", "#eab308", "#84cc16", "#22c55e",
  "#14b8a6", "#06b6d4", "#3b82f6", "#6366f1", "#a855f7", "#ec4899",
  "#ffffff", "#cbd5e1", "#64748b", "#1e293b",
];

function hexToHue(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return 200;
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (!d) return 0;
  const h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return Math.round((h * 60 + 360) % 360);
}

function hueToHex(h: number): string {
  // vivid, readable on imagery: s = 85 %, l = 55 %
  const s = 0.85, l = 0.55;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return `#${[f(0), f(8), f(4)].map((x) => Math.round(x * 255).toString(16).padStart(2, "0")).join("")}`;
}

/** Liquid-glass colour picker: a swatch button opening a glass popover (preset colours, a hue strip, hex). */
export function GlassColorPicker({ value, onChange, label }: { value: string; onChange: (hex: string) => void; label: string }) {
  const [open, setOpen] = useState(false);
  const [hex, setHex] = useState(value);
  const button = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  useEffect(() => setHex(value), [value]);

  useLayoutEffect(() => {
    if (!open || !button.current) return;
    const r = button.current.getBoundingClientRect();
    const w = 248, h = 236;
    const left = Math.min(Math.max(8, r.left + r.width / 2 - w / 2), window.innerWidth - w - 8);
    const below = r.bottom + 8;
    setPos({ left, top: below + h > window.innerHeight - 8 ? Math.max(8, r.top - h - 8) : below });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!pop.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("pointerdown", away);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", key);
    };
  }, [open]);

  const pick = (c: string) => {
    setHex(c);
    onChange(c);
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-expanded={open}
        title={value}
        onClick={() => setOpen((o) => !o)}
        className="size-7 rounded-full shadow-[inset_0_0_0_1px_rgba(255,255,255,0.35),0_2px_8px_rgba(0,0,0,0.35)] transition-transform hover:scale-110"
        style={{ background: value }}
      />
      {open &&
        pos &&
        createPortal(
          <div
            ref={pop}
            role="dialog"
            aria-label={label}
            className="panel animate-in z-[60] w-[248px] space-y-3 !rounded-[22px] p-3.5"
            style={{ position: "fixed", top: pos.top, left: pos.left }}
            data-testid="color-picker"
          >
            <div className="grid grid-cols-8 gap-1.5">
              {SWATCHES.map((c) => (
                <button
                  key={c}
                  type="button"
                  aria-label={`צבע ${c}`}
                  aria-pressed={c.toLowerCase() === value.toLowerCase()}
                  onClick={() => pick(c)}
                  className={`size-6 rounded-full shadow-[inset_0_0_0_1px_rgba(255,255,255,0.25)] transition-transform hover:scale-110 ${
                    c.toLowerCase() === value.toLowerCase() ? "ring-2 ring-white ring-offset-2 ring-offset-transparent" : ""
                  }`}
                  style={{ background: c }}
                />
              ))}
            </div>
            <label className="block space-y-1">
              <span className="text-[11px] text-slate-300">גוון</span>
              <input
                type="range"
                min={0}
                max={359}
                value={hexToHue(value)}
                aria-label="גוון"
                dir="ltr"
                onChange={(e) => pick(hueToHex(Number(e.target.value)))}
                className="hue-range w-full"
              />
            </label>
            <div className="flex items-center gap-2">
              <span className="size-8 shrink-0 rounded-xl shadow-[inset_0_0_0_1px_rgba(255,255,255,0.3)]" style={{ background: value }} />
              <input
                className="field ltr !h-8 flex-1 text-center font-mono text-[12px] uppercase"
                value={hex}
                aria-label="קוד צבע"
                maxLength={7}
                onChange={(e) => {
                  const v = e.target.value.startsWith("#") ? e.target.value : `#${e.target.value}`;
                  setHex(v);
                  if (/^#[0-9a-f]{6}$/i.test(v)) onChange(v.toLowerCase());
                }}
              />
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
