import { GlassColorPicker } from "./GlassColorPicker";
import { useEffect, useRef, useState } from "react";
import { Check, Eye, EyeOff, Layers, Pencil, Plus, Trash2, X } from "lucide-react";
import type { Feature, LayerStyle } from "../api/types";
import { useApp } from "../state/appStore";
import { addLayer, layerAfterDelete, layerOf, NO_LAYER, removeLayer, renameLayer, setActiveLayer, setLayerStyle, toggleLayer } from "../state/layers";
import { FILL_LABEL, LINE_LABEL, paintPattern } from "../map/patterns";

/** Small preview of a layer's look: fill pattern inside, line colour / style as the border. */
function StyleSwatch({ style, size = 22 }: { style: LayerStyle; size?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = c.height = Math.round(size * dpr);
    const ctx = c.getContext("2d")!;
    paintPattern(ctx, style, c.width);
  }, [style, size]);
  return (
    <canvas
      ref={ref}
      style={{
        width: size,
        height: size,
        border: `${Math.max(1.5, style.width / 2)}px ${style.line === "dashed" ? "dashed" : "solid"} ${style.color}`,
      }}
      className="shrink-0 rounded-md bg-black/20"
      aria-hidden="true"
    />
  );
}

/** Edit a layer's look; every change is applied (and saved) at once. */
function StyleEditor({ id, style }: { id: string; style: LayerStyle }) {
  const set = (p: Partial<LayerStyle>) => void setLayerStyle(id, { ...style, ...p });
  return (
    <div className="mt-1 mb-2 grid grid-cols-2 gap-2 rounded-xl bg-white/[0.04] p-2.5 text-[12px]" data-testid="layer-style">
      <div className="flex items-center justify-between gap-2">
        <span className="label">צבע</span>
        <GlassColorPicker value={style.color} label="צבע השכבה" onChange={(color) => set({ color })} />
      </div>
      <label className="flex items-center justify-between gap-2">
        <span className="label">מילוי</span>
        <select className="!min-h-7 !py-0.5 text-[12px]" value={style.fill} aria-label="דוגמת מילוי" onChange={(e) => set({ fill: e.target.value as LayerStyle["fill"] })}>
          {Object.entries(FILL_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center justify-between gap-2">
        <span className="label">קו</span>
        <select className="!min-h-7 !py-0.5 text-[12px]" value={style.line} aria-label="סוג קו" onChange={(e) => set({ line: e.target.value as LayerStyle["line"] })}>
          {Object.entries(LINE_LABEL).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <label className="flex items-center justify-between gap-2">
        <span className="label">עובי</span>
        <input type="range" min={1} max={8} step={1} value={style.width} aria-label="עובי קו" onChange={(e) => set({ width: Number(e.target.value) })} className="w-20" />
      </label>
      <label className="col-span-2 flex items-center justify-between gap-2">
        <span className="label">אטימות מילוי</span>
        <input
          type="range"
          min={0.1}
          max={1}
          step={0.05}
          value={style.opacity}
          aria-label="אטימות מילוי"
          onChange={(e) => set({ opacity: Number(e.target.value) })}
          className="flex-1"
        />
      </label>
    </div>
  );
}
import { drawingEngine } from "../tools/drawing/instance";

/** Layers of the open area: show / hide, the layer new drawings go to, add / rename / delete. */
export function LayersSection({ features }: { features: Feature[] }) {
  const layers = useApp((s) => s.layers);
  const hidden = useApp((s) => s.hiddenLayerIds);
  const active = useApp((s) => s.activeLayerId);
  const [name, setName] = useState("");
  const [editing, setEditing] = useState<{ id: string; name: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [styling, setStyling] = useState<string | null>(null);
  const count = (id: string) => features.filter((f) => f.role !== "simulation_boundary" && layerOf(f) === id).length;
  // "no layer" is listed only while some objects have no layer (e.g. created before layers existed)
  const rows: { id: string; name: string; style?: LayerStyle }[] = [
    ...layers.map((l) => ({ id: l.id, name: l.name, style: l.style })),
    ...(count(NO_LAYER) > 0 ? [{ id: NO_LAYER, name: "ללא שכבה (נתוני השטח)" }] : []),
  ];

  return (
    <section className="card space-y-2" aria-label="שכבות" data-testid="layers">
      <div className="flex items-center gap-2 text-[13px] font-semibold text-slate-100">
        <Layers className="size-4" /> שכבות
      </div>
      <ul className="space-y-1">
        {rows.map((l) => {
          const isHidden = hidden.has(l.id);
          const isActive = (l.id === NO_LAYER ? null : l.id) === active;
          return (
            <li key={l.id} data-testid="layer-row">
              <div className="flex items-center gap-1.5 text-[12px]">
              <button
                className="icon-btn size-7"
                aria-label={`${isHidden ? "הצגת" : "הסתרת"} השכבה ${l.name}`}
                title={isHidden ? "הצגת השכבה" : "הסתרת השכבה"}
                aria-pressed={!isHidden}
                onClick={() => toggleLayer(l.id)}
              >
                {isHidden ? <EyeOff className="size-3.5 text-slate-500" /> : <Eye className="size-3.5" />}
              </button>
              {l.style && (
                <button
                  className={`grid size-7 place-items-center rounded-lg ${styling === l.id ? "bg-white/[0.12]" : "hover:bg-white/[0.06]"}`}
                  aria-label={`עיצוב השכבה ${l.name}`}
                  title="עיצוב השכבה (צבע, מילוי, קו)"
                  aria-expanded={styling === l.id}
                  onClick={() => setStyling(styling === l.id ? null : l.id)}
                >
                  <StyleSwatch style={l.style} size={18} />
                </button>
              )}
              {editing?.id === l.id ? (
                <form
                  className="flex flex-1 gap-1"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void renameLayer(l.id, editing.name).then(() => setEditing(null));
                  }}
                >
                  <input
                    className="field !h-7 flex-1 text-[12px]"
                    value={editing.name}
                    autoFocus
                    aria-label="שם השכבה"
                    onChange={(e) => setEditing({ id: l.id, name: e.target.value })}
                  />
                  <button className="icon-btn size-7" type="submit" aria-label="שמירת השם" disabled={!editing.name.trim()}>
                    <Check className="size-3.5" />
                  </button>
                  <button className="icon-btn size-7" type="button" aria-label="ביטול" onClick={() => setEditing(null)}>
                    <X className="size-3.5" />
                  </button>
                </form>
              ) : (
                <button
                  className={`flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-1 text-start ${isActive ? "bg-white/[0.1] text-white" : "text-slate-300 hover:bg-white/[0.05]"} ${isHidden ? "opacity-50" : ""}`}
                  title="שרטוטים חדשים יתווספו לשכבה זו"
                  aria-pressed={isActive}
                  aria-label={`שכבה פעילה לשרטוט: ${l.name}`}
                  disabled={l.id === NO_LAYER}
                  onClick={() => setActiveLayer(l.id)}
                >
                  <span className="min-w-0 flex-1 truncate">{l.name}</span>
                  {isActive && <span className="text-[10px] text-slate-400">פעילה</span>}
                  <span className="tabular text-[10px] text-slate-500">{count(l.id)}</span>
                </button>
              )}
              {l.id !== NO_LAYER && editing?.id !== l.id && (
                <>
                  <button className="icon-btn size-7" aria-label={`שינוי שם השכבה ${l.name}`} title="שינוי שם" onClick={() => setEditing({ id: l.id, name: l.name })}>
                    <Pencil className="size-3.5" />
                  </button>
                  {layers.length <= 1 ? null : confirmDelete === l.id ? (
                    <button
                      className="btn btn-danger !h-7 px-2 text-[11px]"
                      onClick={() => void removeLayer(l.id).then(() => setConfirmDelete(null))}
                      onBlur={() => setConfirmDelete(null)}
                    >
                      {`מחיקה? (האובייקטים יעברו ל"${layerAfterDelete(l.id)?.name ?? ""}")`}
                    </button>
                  ) : (
                    <button
                      className="icon-btn size-7"
                      aria-label={`מחיקת השכבה ${l.name}`}
                      title={`מחיקת השכבה – האובייקטים שבה יעברו לשכבה "${layerAfterDelete(l.id)?.name ?? ""}"`}
                      onClick={() => setConfirmDelete(l.id)}
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                  )}
                </>
              )}
              </div>
              {l.style && styling === l.id && <StyleEditor id={l.id} style={l.style} />}
            </li>
          );
        })}
      </ul>
      <form
        className="flex gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          void addLayer(name).then((l) => l && setName(""));
        }}
      >
        <input className="field !h-8 flex-1 text-[12px]" placeholder="שכבה חדשה…" value={name} onChange={(e) => setName(e.target.value)} aria-label="שם שכבה חדשה" />
        <button className="btn btn-ghost !h-8 px-2 text-[12px]" type="submit" disabled={!name.trim()} aria-label="הוספת שכבה">
          <Plus className="size-3.5" /> הוספה
        </button>
      </form>
    </section>
  );
}

const NEW_LAYER = "__new__";

/**
 * Pick a layer to move objects to: an existing layer, or "שכבה חדשה…" – named on the spot, created, then used.
 * There is no "no layer" choice: an object is always in a layer.
 */
export function LayerPicker({ value, disabled, label, onPick }: {
  value: string;
  disabled?: boolean;
  label: string;
  onPick: (layerId: string, layerName: string) => unknown;
}) {
  const layers = useApp((s) => s.layers);
  const [naming, setNaming] = useState<string | null>(null);
  if (naming !== null)
    return (
      <form
        className="flex flex-1 gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          void addLayer(naming).then(async (l) => {
            if (!l) return;
            setNaming(null);
            await onPick(l.id, l.name);
          });
        }}
      >
        <input
          className="field !h-8 min-w-0 flex-1 text-[12px]"
          autoFocus
          placeholder="שם השכבה החדשה"
          aria-label="שם השכבה החדשה"
          value={naming}
          onChange={(e) => setNaming(e.target.value)}
        />
        <button className="btn btn-primary !h-8 px-2 text-[12px]" type="submit" disabled={!naming.trim() || disabled}>
          יצירה והעברה
        </button>
        <button className="icon-btn size-8" type="button" aria-label="ביטול" onClick={() => setNaming(null)}>
          <X className="size-3.5" />
        </button>
      </form>
    );
  return (
    <select
      className="field !h-8 min-w-0 flex-1 text-[12px]"
      value={value}
      disabled={disabled}
      aria-label={label}
      onChange={(e) => {
        const id = e.target.value;
        if (id === NEW_LAYER) return setNaming("");
        const l = layers.find((x) => x.id === id);
        if (l) void onPick(l.id, l.name);
      }}
    >
      <option value="" disabled>
        בחרו שכבה…
      </option>
      {layers.map((l) => (
        <option key={l.id} value={l.id}>
          {l.name}
        </option>
      ))}
      <option value={NEW_LAYER}>+ שכבה חדשה…</option>
    </select>
  );
}

/** Choose the layer of one object (undoable, through the DrawingEngine). */
export function FeatureLayerSelect({ f }: { f: Feature }) {
  const layers = useApp((s) => s.layers);
  const busy = useApp((s) => s.drawing?.saveStatus === "saving");
  if (f.role === "simulation_boundary" || f.role === "student_answer" || f.properties?.kind === "line_point") return null;
  const current = layerOf(f);
  const value = current === NO_LAYER || !layers.some((l) => l.id === current) ? "" : current;
  return (
    <label className="flex items-center gap-2 text-[12px]">
      <span className="label shrink-0">שכבה</span>
      <LayerPicker
        value={value}
        disabled={busy}
        label="שכבת האובייקט"
        onPick={(id, name) => {
          if (id !== value) return drawingEngine.setLayer(f, id, name);
        }}
      />
    </label>
  );
}
