import { useState } from "react";
import type { Feature } from "../api/types";
import { useApp } from "../state/appStore";
import { formatDistance, formatLatLon, parseLatLon } from "../tools/coordinates";
import type { ToolKind } from "../tools/drawing/DrawingEngine";
import { drawingEngine as engine } from "../tools/drawing/instance";
import { snapToleranceM, startTool, stopTool } from "../tools/drawing/interaction";

const TOOLS: { id: ToolKind; label: string }[] = [
  { id: "Point", label: "נקודה" },
  { id: "LineString", label: "קו" },
  { id: "Polygon", label: "פוליגון" },
  { id: "LinePoint", label: "נקודה על קו" },
];

export function DrawingToolbar() {
  const drawing = useApp((s) => s.drawing);
  const activeArea = useApp((s) => s.activeArea);
  const morphing = useApp((s) => s.morphing);
  const disabled = !activeArea || morphing;
  return (
    <div className="flex flex-col gap-1 border-t border-slate-700 pt-1" role="group" aria-label="כלי שרטוט">
      <span className="px-1 text-[11px] text-slate-400">שרטוט</span>
      <div className="grid grid-cols-2 gap-1">
        {TOOLS.map((t) => {
          const active = drawing?.mode === "drawing" && drawing.tool === t.id;
          return (
            <button
              key={t.id}
              className={`btn text-xs ${active ? "btn-active" : "btn-ghost"}`}
              disabled={disabled}
              aria-pressed={active}
              onClick={() => {
                if (active) return stopTool();
                useApp.setState({ drawContext: null }); // toolbar drawings are annotations, not answers
                startTool(t.id);
              }}
            >
              {t.label}
            </button>
          );
        })}
      </div>
      <div className="grid grid-cols-2 gap-1">
        <button
          className="btn btn-ghost text-xs"
          disabled={disabled || !(drawing?.canUndo || (drawing?.mode === "drawing" && drawing.vertices.length))}
          onClick={() => void engine.undo()}
          title={drawing?.undoLabel ? `ביטול: ${drawing.undoLabel} (Ctrl+Z)` : "ביטול (Ctrl+Z)"}
        >
          ↶ ביטול
        </button>
        <button
          className="btn btn-ghost text-xs"
          disabled={disabled || !drawing?.canRedo || drawing.mode === "editing"}
          onClick={() => void engine.redo()}
          title={drawing?.redoLabel ? `חזרה: ${drawing.redoLabel} (Ctrl+Y)` : "חזרה (Ctrl+Y)"}
        >
          ↷ חזרה
        </button>
      </div>
    </div>
  );
}

const HINTS: Record<ToolKind, string> = {
  Point: "לחצו על המפה להצבת נקודה, או הזינו קואורדינטות.",
  LineString: "לחצו להוספת קודקודים. סיום: לחיצה כפולה / Enter. לחיצה ימנית / Backspace: הסרת הקודקוד האחרון.",
  Polygon: "לחצו להוספת קודקודים (לפחות 3). סיום: לחיצה כפולה / Enter. הפוליגון ייסגר אוטומטית.",
  LinePoint: "לחצו סמוך לקו – הנקודה תוצמד אליו בשרת.",
};

/** Floating panel while a drawing tool is active or a feature is being edited. */
export function DrawingHint() {
  const d = useApp((s) => s.drawing);
  const features = useApp((s) => s.features);
  const scale = useApp((s) => s.scale);
  const [coord, setCoord] = useState("");
  const [coordErr, setCoordErr] = useState<string | null>(null);
  if (!d || d.mode === "idle") return null;

  const addCoord = () => {
    const r = parseLatLon(coord);
    if (!r.ok) return setCoordErr(r.error);
    setCoordErr(null);
    const mpp = scale ? scale.meters / scale.pixels : null;
    void engine.addVertex([r.lon, r.lat], { snapToleranceM: snapToleranceM(mpp) });
    setCoord("");
  };

  if (d.mode === "editing") {
    const f = features.find((x) => x.id === d.editing!.featureId);
    return (
      <div className="panel pointer-events-auto absolute bottom-[calc(var(--bottom-ui)+8px)] left-1/2 z-20 max-h-[calc(100%-var(--top-ui)-var(--bottom-ui)-16px)] w-[min(34rem,calc(100%-152px))] -translate-x-1/2 overflow-y-auto max-md:right-3 max-md:left-[68px] max-md:w-auto max-md:translate-x-0 space-y-2 !rounded-[24px] p-4 text-sm" data-testid="edit-panel">
        <div className="font-semibold text-cyan-200">עריכת "{f?.label}"</div>
        <p className="text-xs text-slate-300">
          גררו קודקוד להזזה · לחצו על נקודת אמצע להוספת קודקוד · לחיצה ימנית על קודקוד להסרה
          {d.editing!.isLinePoint && " · נקודה על קו תוצמד מחדש לקו בשמירה"}
        </p>
        <div className="max-h-28 overflow-y-auto">
          <ol className="ltr space-y-0.5 font-mono text-[11px]">
            {d.vertices.map((v, i) => (
              <li key={i} className="flex items-center gap-2">
                <span className="w-6 text-slate-500">{i + 1}</span>
                <span className="flex-1">{formatLatLon(v[0], v[1])}</span>
                {d.editing!.kind !== "Point" && (
                  <button className="text-rose-300 hover:text-rose-200" onClick={() => engine.removeVertex(i)} aria-label={`הסרת קודקוד ${i + 1}`}>
                    ✕
                  </button>
                )}
              </li>
            ))}
          </ol>
        </div>
        {d.draftError && <div className="text-xs text-rose-300" role="alert">{d.draftError}</div>}
        <div className="flex flex-wrap gap-2">
          <button className="btn btn-primary" disabled={!!d.draftError || d.saveStatus === "saving"} onClick={() => void engine.commitEdit({ snapToleranceM: 1000 })}>
            שמירת עריכה
          </button>
          <button className="btn btn-ghost" onClick={() => engine.cancelEdit()}>
            ביטול עריכה
          </button>
        </div>
      </div>
    );
  }

  const tool = d.tool!;
  const multi = tool === "LineString" || tool === "Polygon";
  const lineTarget = d.lineId ? features.find((f) => f.id === d.lineId) : null;
  return (
    <div className="panel pointer-events-auto absolute bottom-[calc(var(--bottom-ui)+8px)] left-1/2 z-20 max-h-[calc(100%-var(--top-ui)-var(--bottom-ui)-16px)] w-[min(34rem,calc(100%-152px))] -translate-x-1/2 overflow-y-auto max-md:right-3 max-md:left-[68px] max-md:w-auto max-md:translate-x-0 space-y-2 !rounded-[24px] p-4 text-sm" data-testid="draw-panel">
      <div className="flex items-center justify-between">
        <span className="font-semibold text-cyan-200">כלי: {TOOLS.find((t) => t.id === tool)?.label}</span>
        {multi && <span className="text-xs text-slate-400" data-testid="draft-count">{d.vertices.length} קודקודים</span>}
      </div>
      <p className="text-xs text-slate-300">{HINTS[tool]}</p>
      {tool === "LinePoint" && <div className="text-xs">קו יעד: {lineTarget ? lineTarget.label : "לא נבחר"}</div>}
      <form
        className="flex flex-wrap items-center gap-1"
        onSubmit={(e) => {
          e.preventDefault();
          addCoord();
        }}
      >
        <label className="text-xs text-slate-400" htmlFor="draw-coord">
          רוחב, אורך:
        </label>
        <input
          id="draw-coord"
          className={`field ltr w-48 ${coordErr ? "border-rose-500" : ""}`}
          placeholder="0.030000, 0.025000"
          value={coord}
          onChange={(e) => {
            setCoord(e.target.value);
            setCoordErr(null);
          }}
          aria-label="קואורדינטות לקודקוד"
        />
        <button className="btn btn-ghost text-xs" type="submit" disabled={!coord.trim()}>
          {tool === "Point" || tool === "LinePoint" ? "הצבה" : "הוספת קודקוד"}
        </button>
        {coordErr && <span className="text-xs text-rose-300">{coordErr}</span>}
      </form>
      {d.draftError && <div className="text-xs text-rose-300" role="alert">{d.draftError}</div>}
      <div className="flex flex-wrap gap-2">
        {multi && (
          <>
            <button className="btn btn-primary" disabled={d.vertices.length < (tool === "Polygon" ? 3 : 2)} onClick={() => void engine.finish()}>
              סיום
            </button>
            <button className="btn btn-ghost" disabled={!d.vertices.length} onClick={() => engine.removeLastVertex()}>
              הסרת קודקוד אחרון
            </button>
            <button className="btn btn-ghost" disabled={!d.vertices.length} onClick={() => engine.cancelDraft()}>
              ביטול שרטוט
            </button>
          </>
        )}
        <button className="btn btn-ghost ms-auto" onClick={() => stopTool()}>
          סגירת הכלי
        </button>
      </div>
    </div>
  );
}

export function SaveStatus() {
  const d = useApp((s) => s.drawing);
  const status = d?.saveStatus ?? "idle";
  const map = {
    idle: ["שמור", "text-slate-400"],
    saved: ["נשמר", "text-emerald-300"],
    saving: ["שומר…", "text-amber-300"],
    error: ["שגיאת שמירה", "text-rose-300"],
  } as const;
  const [text, cls] = map[status];
  return (
    <span className={`text-[12px] whitespace-nowrap ${cls}`} data-testid="save-status" title={d?.lastError ?? "כל השינויים נשמרים אוטומטית בשרת המקומי"}>
      {text}
    </span>
  );
}

/** Editing/deleting/renaming controls + line points list inside the feature details panel. */
export function FeatureEditControls({ f }: { f: Feature }) {
  const features = useApp((s) => s.features);
  const d = useApp((s) => s.drawing);
  const morphing = useApp((s) => s.morphing);
  const [label, setLabel] = useState(f.label);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const isBoundary = f.role === "simulation_boundary";
  // the fixed area's boundary cannot be changed (server-enforced); its name can
  const fixedBoundary = useApp((s) => isBoundary && !!s.activeArea?.is_fixed);
  const editable = !f.properties?.locked; // rename + delete: every object (imported and boundary included)
  const geometryEditable = engine.canEdit(f) && !fixedBoundary;
  const busy = d?.saveStatus === "saving" || morphing;
  const linePoints = features
    .filter((c) => c.parent_feature_id === f.id && c.properties?.kind === "line_point")
    .sort((a, b) => Number(a.properties.distance_along_m ?? 0) - Number(b.properties.distance_along_m ?? 0));

  return (
    <div className="mt-3 space-y-2" data-testid="feature-edit">
      {editable ? (
        <>
          <form
            className="flex gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              void engine.rename(f, label);
            }}
          >
            <input className="field flex-1" value={label} onChange={(e) => setLabel(e.target.value)} aria-label="שם האובייקט" />
            <button className="btn btn-ghost text-xs" disabled={busy || !label.trim() || label === f.label} type="submit">
              שינוי שם
            </button>
          </form>
          <div className="flex flex-wrap gap-1">
            {geometryEditable && (
              <button
                className="btn btn-ghost text-xs"
                disabled={busy || d?.mode === "editing"}
                onClick={() => {
                  stopTool();
                  engine.beginEdit(f);
                }}
              >
                {isBoundary ? "עריכת התיחום" : "עריכת גאומטריה"}
              </button>
            )}
            {fixedBoundary ? (
              <span className="text-[11px] text-slate-400">תיחום האזור הקבוע אינו ניתן לשינוי או למחיקה</span>
            ) : !confirmDelete ? (
              <button className="btn btn-danger text-xs" disabled={busy} onClick={() => setConfirmDelete(true)}>
                מחיקה
              </button>
            ) : (
              <>
                <button className="btn btn-danger text-xs" onClick={() => void engine.remove(f).then(() => setConfirmDelete(false))}>
                  {isBoundary ? "אישור מחיקת התיחום" : "אישור מחיקה"}
                  {linePoints.length ? ` (כולל ${linePoints.length} נקודות על הקו)` : ""}
                </button>
                <button className="btn btn-ghost text-xs" onClick={() => setConfirmDelete(false)}>
                  ביטול
                </button>
              </>
            )}
          </div>
          {confirmDelete && isBoundary && (
            <p className="text-[11px] text-amber-300" role="note">
              מחיקת התיחום משאירה את האזור, השטח וכל האובייקטים. האובייקטים יסומנו "ללא תיחום" עד שיוגדר תיחום חדש.
            </p>
          )}
          {!geometryEditable && f.geometry_wkt && (
            <p className="text-[11px] text-slate-500">גאומטריה זו אינה ניתנת לעריכה בכלי השרטוט (למשל פוליגון עם חורים) – ניתן לשנות שם או למחוק.</p>
          )}
          {!f.geometry_wkt && <p className="text-[11px] text-slate-500">שורה לא תקינה מהקובץ – ניתן לשנות שם או למחוק.</p>}
          {f.properties?.edited_after_import === true && (
            <p className="text-[11px] text-slate-400">נערך לאחר הייבוא (המקור נשמר).</p>
          )}
          <p className="text-[11px] text-slate-500">ניתן לבטל מחיקה ועריכה באמצעות "ביטול" (Ctrl+Z).</p>
        </>
      ) : (
        <p className="text-[11px] text-slate-500">
          תשובה שהוגשה – נעולה לעריכה.
        </p>
      )}
      {f.geometry_type === "LineString" && (
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-300">נקודות על הקו ({linePoints.length})</span>
            <button className="btn btn-ghost text-xs" disabled={busy} onClick={() => startTool("LinePoint")}>
              הוספת נקודה על הקו
            </button>
          </div>
          <ol className="space-y-0.5 text-xs" data-testid="line-points">
            {linePoints.map((p) => (
              <li key={p.id} className="flex justify-between gap-2">
                <span>
                  {String(p.properties.sequence ?? "")}. {p.label}
                  {p.validation_messages.some((m) => m.code === "off_parent_line") && <span className="ms-1 text-amber-300">(לא על הקו)</span>}
                </span>
                <span className="ltr text-slate-400">{formatDistance(Number(p.properties.distance_along_m))} מהתחלה</span>
              </li>
            ))}
          </ol>
        </div>
      )}
    </div>
  );
}
