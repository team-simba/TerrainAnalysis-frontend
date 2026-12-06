import { useMemo, useState } from "react";
import {
  AlertTriangle,
  Crosshair,
  Eraser,
  MapPin,
  Mountain,
  Pentagon,
  Plane,
  Redo2,
  Ruler,
  Search,
  Spline,
  Trash2,
  Undo2,
  X,
  type LucideIcon,
} from "lucide-react";
import type { Feature, Measurement, Position } from "../api/types";
import { getMap } from "../map/mapInstance";
import { inModeScope, isFeatureVisible, selectAreasLocked, useApp, type MeasureLine } from "../state/appStore";
import { classShares, SLOPE_CLASSES, slopeRuns, type ProfileData } from "../tools/slopeClasses";
import { formatDistance, formatLatLon } from "../tools/coordinates";
import { measureLine, redoMeasure, undoMeasure } from "../tools/MeasureTool";
import { teleportTo } from "../tools/TeleportTool";
import { FeatureEditControls } from "./DrawingUI";
import { FeatureLayerSelect, LayersSection } from "./LayersSection";
import { BatchActions } from "./BatchActions";
import { inVisibleLayer, NO_LAYER } from "../state/layers";
import { currentQuestion, useExercise, useMeasurementAsAnswer } from "../exercises/session";
import { CONTAINMENT_CLASS, CONTAINMENT_LABEL, GEOMETRY_LABEL, SEVERITY_CLASS, STATUS_CLASS, STATUS_LABEL } from "./labels";

const GEOM_ICON: Record<string, LucideIcon> = {
  Point: MapPin,
  MultiPoint: MapPin,
  LineString: Spline,
  MultiLineString: Spline,
  Polygon: Pentagon,
  MultiPolygon: Pentagon,
};

/** Side panel: searchable list of the area's objects. */
export function ObjectsPanel() {
  const allFeatures = useApp((s) => s.features);
  const attemptId = useApp((s) => s.activeAttemptId);
  const hidden = useApp((s) => s.hiddenFeatureIds);
  const showHidden = useApp((s) => s.showHiddenMarkings);
  const setImportOpen = useApp((s) => s.setImportOpen);
  const areasLocked = useApp(selectAreasLocked);
  const mode = useApp((s) => s.mode);
  const adminScope = useApp((s) => s.adminScope);
  const layers = useApp((s) => s.layers);
  const hiddenLayers = useApp((s) => s.hiddenLayerIds);
  const features = useMemo(
    () => allFeatures.filter((f) => inModeScope(f, mode, adminScope) && isFeatureVisible(f, attemptId, hidden)),
    [allFeatures, attemptId, hidden, mode, adminScope],
  );
  const hiddenCount = hidden ? allFeatures.filter((f) => hidden.has(f.id) && inModeScope(f, mode, adminScope)).length : 0;
  const selectedId = useApp((s) => s.selectedFeatureId);
  const select = useApp((s) => s.selectFeature);
  const toggleMulti = useApp((s) => s.toggleMultiSelect);
  const multi = useApp((s) => s.multiSelectedIds);
  const [filter, setFilter] = useState("");
  const list = useMemo(
    () =>
      features
        .filter((f) => !filter || f.label.includes(filter))
        .sort((a, b) => Number(b.role === "simulation_boundary") - Number(a.role === "simulation_boundary")),
    [features, filter],
  );
  const invalid = list.filter((f) => f.validity === "INVALID").length;
  // the list is divided by layer, in the layers' order and colours; objects in no layer (imported data, the boundary)
  // come last – a line point is listed with its line's layer
  const groups = useMemo(() => {
    const byId = new Map(list.map((f) => [f.id, f]));
    const layerKey = (f: Feature) => {
      const owner = f.properties?.kind === "line_point" && f.parent_feature_id ? byId.get(f.parent_feature_id) ?? f : f;
      const id = owner.properties?.layer_id;
      return typeof id === "string" && layers.some((l) => l.id === id) ? id : NO_LAYER;
    };
    const out: { key: string; title: string; color?: string; items: Feature[] }[] = layers.map((l) => ({
      key: l.id,
      title: l.name,
      color: l.style.color,
      items: [],
    }));
    const rest: Feature[] = [];
    for (const f of list) {
      const k = layerKey(f);
      const g = k === NO_LAYER ? null : out.find((x) => x.key === k);
      if (g) g.items.push(f);
      else rest.push(f);
    }
    const visible = out.filter((g) => g.items.length);
    if (rest.length) visible.push({ key: NO_LAYER, title: mode === "exam" ? "אובייקטים" : "ללא שכבה (נתוני השטח)", items: rest });
    return visible;
  }, [list, layers, mode]);

  return (
    <div className="flex flex-col gap-3">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 start-3 size-4 -translate-y-1/2 text-slate-500" />
        <input className="field w-full ps-9" placeholder="חיפוש אובייקט…" value={filter} onChange={(e) => setFilter(e.target.value)} />
      </div>
      {hidden && (
        <div className="card space-y-2 text-[12px] text-slate-300" data-testid="clean-view">
          <div>המפה נפתחה נקייה – {hiddenCount} סימונים קודמים מוסתרים, לא נמחקו.</div>
          <div className="flex gap-2">
            <button className="btn btn-ghost h-8 px-3 text-[12px]" onClick={showHidden}>
              הצגת הסימונים הקודמים
            </button>
            {!areasLocked && (
              <button className="btn btn-primary h-8 px-3 text-[12px]" onClick={() => setImportOpen(true)}>
                ייבוא Excel
              </button>
            )}
          </div>
        </div>
      )}
      <BatchActions />
      {mode !== "exam" && <LayersSection features={features} />}
      <div className="flex items-center justify-between text-[12px] text-slate-400">
        <span>{list.length} אובייקטים</span>
        {invalid > 0 && (
          <span className="inline-flex items-center gap-1 text-rose-300">
            <AlertTriangle className="size-3.5" /> {invalid} לא תקינים
          </span>
        )}
      </div>
      <div className="space-y-3" data-testid="feature-list">
        {groups.map((g) => (
          <section key={g.key} aria-label={g.title} data-testid="feature-group">
            <div className="mb-1 flex items-center gap-2 px-1 text-[12px] font-semibold text-slate-200">
              <span
                className="h-3.5 w-1.5 shrink-0 rounded-full"
                style={{ background: g.color ?? "rgba(255,255,255,0.25)" }}
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1 truncate">{g.title}</span>
              <span className="tabular text-[11px] font-normal text-slate-500">{g.items.length}</span>
            </div>
            <ul className="space-y-1 border-s-2 ps-1.5" style={{ borderColor: g.color ? `${g.color}66` : "rgba(255,255,255,0.08)" }}>
              {g.items.map((f) => {
          const Icon = GEOM_ICON[f.geometry_type] ?? AlertTriangle;
                const selected = f.id === selectedId || multi.includes(f.id);
                const layerHidden = f.role !== "student_answer" && !inVisibleLayer(f, hiddenLayers, layers);
                const layerName = layers.find((l) => l.id === f.properties?.layer_id)?.name;
                return (
                  <li key={f.id} className={layerHidden ? "opacity-45" : ""} title={layerHidden ? "השכבה של אובייקט זה מוסתרת" : undefined}>
                    <button
                      aria-label={`${GEOMETRY_LABEL[f.geometry_type] ?? f.geometry_type} ${f.label}${f.role === "student_answer" ? " (תשובה)" : f.role === "simulation_boundary" ? " (תיחום)" : f.role !== "reference" ? " (משתמש)" : ""} ${f.validity === "INVALID" ? "לא תקין" : f.role === "simulation_boundary" ? "גבול האזור" : CONTAINMENT_LABEL[f.containment]}`}
                      className={`group flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-start transition-colors ${
                        selected ? "bg-[var(--color-accent)]/12 ring-1 ring-inset ring-[var(--color-accent)]/40" : "hover:bg-white/[0.05]"
                      }`}
                      aria-pressed={selected}
                      title={mode !== "exam" ? "Ctrl+לחיצה: בחירת כמה אובייקטים" : undefined}
                      onClick={(e) => {
                        if ((e.ctrlKey || e.metaKey) && mode !== "exam") return toggleMulti(f.id);
                        select(f.id);
                        const map = getMap();
                        if (map && f.geometry_geojson) map.flyToFeature(f);
                      }}
                    >
                      <span
                        className={`grid size-8 shrink-0 place-items-center rounded-lg ${
                          f.validity === "INVALID" ? "bg-rose-500/15 text-rose-300" : selected ? "bg-[var(--color-accent)] text-[var(--color-accent-ink)]" : "bg-white/[0.06] text-slate-300"
                        }`}
                      >
                        <Icon className="size-4" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13px] font-medium text-slate-100">
                          {f.properties?.kind === "line_point" && <span className="text-fuchsia-300">↳ </span>}
                          {f.label}
                        </span>
                        <span className="block truncate text-[11px] text-slate-400">
                          {GEOMETRY_LABEL[f.geometry_type] ?? f.geometry_type}
                          {f.role === "student_answer" ? " · תשובה" : f.role === "simulation_boundary" ? " · תיחום" : f.role !== "reference" ? " · משתמש" : ""}
                          {layerName ? ` · ${layerName}` : ""}
                        </span>
                      </span>
                      {f.validity === "INVALID" ? (
                        <span className="badge bg-rose-500/15 text-rose-200">לא תקין</span>
                      ) : f.role === "simulation_boundary" ? (
                        <span className="badge bg-amber-400/15 text-amber-200">גבול האזור</span>
                      ) : f.containment === "INSIDE" || f.containment === "UNKNOWN" ? null : (
                        <span className={`badge ${CONTAINMENT_CLASS[f.containment]}`}>{CONTAINMENT_LABEL[f.containment]}</span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}

function vertices(f: Feature): Position[] {
  const g = f.geometry_geojson;
  if (!g) return [];
  switch (g.type) {
    case "Point":
      return [g.coordinates];
    case "MultiPoint":
    case "LineString":
      return g.coordinates;
    case "Polygon":
      return g.coordinates[0].slice(0, -1);
    case "MultiLineString":
      return g.coordinates.flat();
    case "MultiPolygon":
      return g.coordinates.flatMap((p) => p[0].slice(0, -1));
  }
}

/** Floating card with the selected object's details and actions. */
export function FeatureCard() {
  const features = useApp((s) => s.features);
  const selectedId = useApp((s) => s.selectedFeatureId);
  const select = useApp((s) => s.selectFeature);
  const f = features.find((x) => x.id === selectedId);
  if (!f) return null;
  return (
    <div className="panel animate-in pointer-events-auto flex min-h-0 max-h-full w-[340px] flex-col max-md:w-full overflow-hidden" key={f.id}>
      <div className="flex items-start gap-3 border-b border-white/[0.06] p-4">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--color-accent)] text-[var(--color-accent-ink)]">
          {(() => {
            const Icon = GEOM_ICON[f.geometry_type] ?? AlertTriangle;
            return <Icon className="size-5" />;
          })()}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[15px] font-semibold text-slate-50">{f.label}</h3>
          <p className="text-[12px] text-slate-400">
            {GEOMETRY_LABEL[f.geometry_type] ?? f.geometry_type} ·{" "}
            {f.role === "simulation_boundary" ? "תיחום אזור הסימולציה" : CONTAINMENT_LABEL[f.containment]}
          </p>
        </div>
        <button className="icon-btn size-8" aria-label="סגירת פרטי האובייקט" onClick={() => select(null)}>
          <X className="size-4" />
        </button>
      </div>
      <div className="overflow-y-auto p-4">
        <FeatureDetails f={f} />
      </div>
    </div>
  );
}

function FeatureDetails({ f }: { f: Feature }) {
  const morphing = useApp((s) => s.morphing);
  const verts = vertices(f);
  const [vi, setVi] = useState(0);
  const v = verts[Math.min(vi, verts.length - 1)];
  return (
    <section className="space-y-4 text-[13px]" aria-label="פרטי אובייקט" data-testid="feature-details">
      <FeatureLayerSelect f={f} />
      {v && (
        <div className="card space-y-2">
          <div className="flex items-center justify-between">
            <span className="label">מיקום (רוחב, אורך)</span>
            {verts.length > 1 && (
              <select className="field !h-7 !px-2 text-[12px]" aria-label="קודקוד" value={vi} onChange={(e) => setVi(Number(e.target.value))}>
                {verts.map((_, i) => (
                  <option key={i} value={i}>
                    קודקוד {i + 1}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div className="ltr tabular font-mono text-[13px] text-slate-100">{formatLatLon(v[0], v[1])}</div>
          <div className="grid grid-cols-2 gap-2">
            {(["oblique", "near-ground"] as const).map((p) => (
              <button
                key={p}
                className="btn btn-ghost"
                disabled={morphing}
                onClick={() => {
                  const map = getMap();
                  if (map) void teleportTo(map, { lon: v[0], lat: v[1] }, p);
                }}
              >
                {p === "oblique" ? <Plane className="size-4" /> : <Mountain className="size-4" />}
                {p === "oblique" ? "טלפורט – אווירי" : "טלפורט – קרקע"}
              </button>
            ))}
          </div>
        </div>
      )}
      <FeatureEditControls key={f.id + ":" + f.revision} f={f} />
      {f.validation_messages.length > 0 && (
        <ul className="space-y-1 text-[12px]">
          {f.validation_messages.map((m, i) => (
            <li key={i} className={SEVERITY_CLASS[m.severity]}>
              • {m.message}
            </li>
          ))}
        </ul>
      )}
      <details className="group">
        <summary className="cursor-pointer text-[12px] text-slate-400 hover:text-slate-200">WKT מקורי</summary>
        <pre className="ltr mt-2 max-h-32 overflow-auto rounded-lg bg-black/30 p-2 font-mono text-[11px] break-all whitespace-pre-wrap text-slate-300">
          {f.original_wkt ?? "—"}
        </pre>
      </details>
    </section>
  );
}

/** Side panel: measurement tool (all values computed by the backend from the original elevation data). */
export function MeasurePanel() {
  const { measure, activeTool, activeArea } = useApp();
  const setTool = useApp((s) => s.setTool);
  const clear = useApp((s) => s.clearMeasure);
  const finishLine = useApp((s) => s.finishMeasureLine);
  const active = activeTool === "measure";
  const last = measure.lines[measure.lines.length - 1];
  return (
    <div className="space-y-4" data-testid="measure-panel">
      <ul className="space-y-1 text-[12px] leading-relaxed text-slate-400">
        <li>
          <span className="font-semibold text-slate-200">גובה:</span> לחצו על נקודה במפה – הגובה שלה יופיע ברשימת הנקודות,
          ליד הנ"צ.
        </li>
        <li>
          <span className="font-semibold text-slate-200">מרחק ושיפוע:</span> לחצו על שתי נקודות או יותר, ואז "חישוב מרחקים
          ושיפוע". "קו חדש" מתחיל מדידה נפרדת.
        </li>
      </ul>
      <div className="grid grid-cols-2 gap-2">
        <button className={`btn ${active ? "btn-active" : "btn-ghost"}`} disabled={!activeArea} onClick={() => setTool(active ? "none" : "measure")}>
          <Crosshair className="size-4" />
          {active ? "סיום הוספת נקודות" : "הוספת נקודות מדידה"}
        </button>
        <button className="btn btn-ghost" disabled={!measure.lines.length} onClick={clear}>
          <Eraser className="size-4" /> ניקוי
        </button>
      </div>
      {active && (
        <button
          className="btn btn-ghost w-full"
          disabled={!measure.open || !last?.points.length}
          onClick={finishLine}
          title="הנקודה הבאה תתחיל קו נפרד"
        >
          <Spline className="size-4" /> קו חדש
        </button>
      )}
      <MeasureLines />
    </div>
  );
}

/** The measured lines: points with their heights, distance / slope per line. */
export function MeasureLines() {
  const measure = useApp((s) => s.measure);
  const active = useApp((s) => s.activeTool === "measure");
  const canUndo = useApp((s) => s.measureUndo.length > 0);
  const canRedo = useApp((s) => s.measureRedo.length > 0);
  const last = measure.lines[measure.lines.length - 1];
  const several = measure.lines.length > 1;
  return (
    <>
      {(canUndo || canRedo) && (
        <div className="flex gap-2" data-testid="measure-history">
          <button
            className="btn btn-ghost flex-1"
            disabled={!canUndo}
            onClick={() => undoMeasure()}
            title="ביטול הפעולה האחרונה במדידה – נקודה, קו חדש, מחיקה או ניקוי (Ctrl+Z בזמן מדידה)"
          >
            <Undo2 className="size-4" /> ביטול
          </button>
          <button
            className="btn btn-ghost flex-1"
            disabled={!canRedo}
            onClick={() => redoMeasure()}
            title="החזרת הפעולה שבוטלה (Ctrl+Y בזמן מדידה)"
          >
            <Redo2 className="size-4" /> חזרה
          </button>
        </div>
      )}
      {measure.lines.map((line, li) => (
        <MeasureLineCard
          key={line.id}
          line={line}
          title={several ? `קו ${li + 1}` : "נקודות המדידה"}
          prefix={several ? `${li + 1}.` : ""}
          open={measure.open && line === last && active}
        />
      ))}
    </>
  );
}

function MeasureLineCard({ line, title, prefix, open }: { line: MeasureLine; title: string; prefix: string; open: boolean }) {
  const remove = useApp((s) => s.removeMeasureLine);
  return (
    <section className="space-y-2" aria-label={title} data-testid="measure-line">
      <div className="card space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="label">
            {title} <span className="text-slate-500">(רוחב, אורך · גובה)</span>
          </span>
          <span className="flex items-center gap-1">
            {open && <span className="badge bg-white/[0.08] text-slate-300">מוסיפים נקודות</span>}
            <button className="icon-btn size-7" aria-label={`מחיקת ${title}`} title="מחיקת הקו" onClick={() => remove(line.id)}>
              <Trash2 className="size-3.5" />
            </button>
          </span>
        </div>
        <ol className="space-y-1 text-[12px]" aria-label={`${title} – נקודות`}>
          {line.points.map((p, i) => {
            const h = line.heights[i];
            return (
              <li key={i} className="flex items-center gap-2" data-testid="measure-point">
                <span className="w-7 shrink-0 text-slate-500 tabular">{prefix}{i + 1}</span>
                <span className="ltr tabular flex-1 font-mono text-slate-200">{formatLatLon(p.lon, p.lat)}</span>
                <span className="ltr tabular shrink-0 font-semibold text-cyan-300" data-testid="measure-point-height" title="גובה הקרקע מעל פני הים">
                  {h === undefined ? "…" : h === null || h.value === null ? "—" : `${h.value.toFixed(1)} m`}
                </span>
                {h && <UseAsAnswer m={h} compact />}
              </li>
            );
          })}
        </ol>
        {line.points.length >= 2 && (
          <button className="btn btn-primary mt-1 w-full" disabled={line.busy} onClick={() => void measureLine(line.id)}>
            <Ruler className="size-4" />
            {line.busy ? "מחשב…" : "חישוב מרחקים ושיפוע"}
          </button>
        )}
      </div>
      {line.error && (
        <pre className="rounded-lg bg-rose-500/10 p-2 text-[12px] whitespace-pre-wrap text-rose-200" role="alert">
          {line.error}
        </pre>
      )}
      {line.profile && <SlopeProfileCard profile={line.profile} />}
      {line.results.map(({ label, m }) => (
        <div key={label} className="card" data-testid="measure-result">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[12px] text-slate-300">{label}</span>
            <span className={`badge ${STATUS_CLASS[m.quality_status]}`}>{STATUS_LABEL[m.quality_status]}</span>
          </div>
          <div className="ltr tabular mt-1 text-[22px] font-semibold text-cyan-300">{formatValue(m.value, m.unit)}</div>
          {m.unit === "percent" && (
            <div className="ltr tabular text-[12px] text-slate-300">
              {Number(m.details.slope_degrees).toFixed(2)}° · Δh {Number(m.details.elevation_difference_m).toFixed(2)} m · d{" "}
              {formatDistance(Number(m.details.horizontal_distance_m))}
            </div>
          )}
          <div className="ltr mt-1 text-[11px] text-slate-500">
            {m.method} · {m.dataset_id ?? "—"} v{m.dataset_version ?? "—"}
          </div>
          <UseAsAnswer m={m} />
          {m.warnings.map((w) => (
            <div key={w} className="mt-1 text-[11px] text-amber-300">
              • {w}
            </div>
          ))}
        </div>
      ))}
    </section>
  );
}

/** Slope-class legend + elevation profile chart (values from the backend profile, colours are display bands). */
function SlopeProfileCard({ profile }: { profile: ProfileData }) {
  const shares = classShares(profile);
  const W = 320;
  const H = 96;
  const pad = 4;
  const d0 = profile.samples[0].d;
  const dMax = Math.max(profile.samples[profile.samples.length - 1].d - d0, 1e-9);
  const hSpan = Math.max(profile.maxH - profile.minH, 1);
  const x = (d: number) => pad + ((d - d0) / dMax) * (W - 2 * pad);
  const y = (h: number) => H - pad - ((h - profile.minH) / hSpan) * (H - 2 * pad);
  const runs = slopeRuns(profile.slopes);
  return (
    <div className="card space-y-2" data-testid="slope-profile">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[12px] text-slate-300">פרופיל שיפועים לאורך הקו</span>
        <span className="ltr tabular text-[12px] text-slate-400">{formatDistance(profile.lengthM)}</span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} className="h-24 w-full" role="img" aria-label="פרופיל גובה צבוע לפי שיפוע" preserveAspectRatio="none">
        {runs.map((r, i) => (
          <polyline
            key={i}
            fill="none"
            stroke={SLOPE_CLASSES[r.classIndex].color}
            strokeWidth={2.5}
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
            points={profile.samples
              .slice(r.from, r.to + 1)
              .map((p) => `${x(p.d).toFixed(1)},${y(p.h).toFixed(1)}`)
              .join(" ")}
          />
        ))}
      </svg>
      <div className="ltr tabular flex justify-between text-[11px] text-slate-500">
        <span>{profile.minH.toFixed(0)}–{profile.maxH.toFixed(0)} m</span>
        <span>
          max {profile.maxAbs.toFixed(1)}% · mean {profile.meanAbs.toFixed(1)}% · step {profile.stepM.toFixed(0)} m
        </span>
      </div>
      <ul className="grid grid-cols-1 gap-1 text-[12px]" aria-label="מקרא שיפועים">
        {SLOPE_CLASSES.map((c, i) => (
          <li key={c.id} className="flex items-center gap-2">
            <span className="h-1.5 w-6 shrink-0 rounded-full" style={{ background: c.color }} />
            <span className="ltr text-slate-300">{c.label}</span>
            <span className="ms-auto ltr tabular text-slate-500">{(shares[i] * 100).toFixed(0)}%</span>
          </li>
        ))}
      </ul>
      <div className="text-[11px] text-slate-500">
        שיפוע בין דגימות סמוכות במודל הגובה המקורי; הצבעים הם טווחי תצוגה בלבד.
      </div>
    </div>
  );
}

function formatValue(v: number | null, unit: string) {
  if (v === null) return "—";
  if (unit === "m") return `${v.toFixed(2)} m`;
  if (unit === "percent") return `${v.toFixed(2)} %`;
  return `${v} ${unit}`;
}

/** Offer to copy a measurement into the active numeric question (matching unit only). */
function UseAsAnswer({ m, compact = false }: { m: Measurement; compact?: boolean }) {
  useExercise((s) => s.index);
  const attempt = useExercise((s) => s.attempt);
  const q = attempt ? currentQuestion() : null;
  if (!q || q.type !== "numeric_measurement" || m.value === null) return null;
  const candidates: [number, string][] = [[m.value, m.unit === "percent" ? "percent" : m.unit]];
  if (m.unit === "percent" && typeof m.details.slope_degrees === "number") candidates.push([m.details.slope_degrees, "degrees"]);
  const match = candidates.find(([, u]) => u === q.config.unit);
  if (!match) return null;
  return (
    <button
      className={compact ? "btn btn-ghost !h-6 shrink-0 px-2 text-[11px]" : "btn btn-ghost mt-2 w-full"}
      title={`העתקה כתשובה לשאלה "${q.title}"`}
      onClick={() =>
        useMeasurementAsAnswer(q, match[0], match[1], { method: m.method, dataset_id: m.dataset_id, dataset_version: m.dataset_version })
      }
    >
      {compact ? "כתשובה" : `העתקה כתשובה לשאלה "${q.title}"`}
    </button>
  );
}
