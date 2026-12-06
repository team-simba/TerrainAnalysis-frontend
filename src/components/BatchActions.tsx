import { useState } from "react";
import { Layers, Trash2, X } from "lucide-react";
import { useApp } from "../state/appStore";
import { drawingEngine } from "../tools/drawing/instance";
import { LayerPicker } from "./LayersSection";

/** Actions on several selected objects (Ctrl+click on the map or in the list). Each is one undoable command. */
export function BatchActions() {
  const ids = useApp((s) => s.multiSelectedIds);
  const features = useApp((s) => s.features);
  const clear = useApp((s) => s.clearMultiSelect);
  const busy = useApp((s) => s.drawing?.saveStatus === "saving");
  const [confirm, setConfirm] = useState(false);
  if (ids.length < 2) return null;
  const selected = features.filter((f) => ids.includes(f.id));
  const movable = selected.filter((f) => f.role !== "simulation_boundary" && f.role !== "student_answer" && f.properties?.kind !== "line_point");
  return (
    <section className="card space-y-2.5 ring-1 ring-white/25 ring-inset" aria-label="פעולות על כמה אובייקטים" data-testid="batch-actions">
      <div className="flex items-center justify-between">
        <span className="text-[13px] font-semibold text-slate-50">{ids.length} אובייקטים נבחרו</span>
        <button className="icon-btn size-7" aria-label="ביטול הבחירה" title="ביטול הבחירה" onClick={() => { setConfirm(false); clear(); }}>
          <X className="size-3.5" />
        </button>
      </div>
      {movable.length > 0 && (
        <label className="flex items-center gap-2 text-[12px]">
          <Layers className="size-3.5 shrink-0 text-slate-400" />
          <span className="label shrink-0">העברה לשכבה</span>
          <LayerPicker
            value=""
            disabled={busy}
            label="העברת הנבחרים לשכבה"
            onPick={(id, name) => drawingEngine.setLayerMany(movable, id, name)}
          />
        </label>
      )}
      {!confirm ? (
        <button className="btn btn-danger w-full text-[12px]" disabled={busy} onClick={() => setConfirm(true)}>
          <Trash2 className="size-3.5" /> מחיקת {ids.length} האובייקטים
        </button>
      ) : (
        <div className="flex gap-2">
          <button
            className="btn btn-danger flex-1 text-[12px]"
            disabled={busy}
            onClick={() => void drawingEngine.removeMany(selected).then(() => { setConfirm(false); clear(); })}
          >
            אישור מחיקה
          </button>
          <button className="btn btn-ghost text-[12px]" onClick={() => setConfirm(false)}>
            ביטול
          </button>
        </div>
      )}
      <p className="text-[11px] text-slate-500">Ctrl+לחיצה על אובייקט מוסיפה או מסירה אותו מהבחירה. ניתן לבטל (Ctrl+Z).</p>
    </section>
  );
}
