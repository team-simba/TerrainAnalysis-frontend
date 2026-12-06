/**
 * Editor parts for the objects a question uses: given objects (shown with the question), the question's line and its
 * points, and the mixed (points + lines + polygons) expected answer. Objects can be drawn on the map, taken from an
 * existing object of the area, or added from an Excel file – drawn / imported objects stay in the area as reference
 * objects (that is what the trainee sees).
 */
import { useState } from "react";
import { MapPin, Pentagon, Spline, X } from "lucide-react";
import { api, ApiError, type GeometryRow, type RowsRequest } from "../api/client";
import type { Feature } from "../api/types";
import { useApp, inModeScope } from "../state/appStore";
import { cancelSketch, startObjectSketch, startSketch, updateQuestion, useAdmin, type SketchKind } from "./adminStore";
import { ExcelRowsLoader } from "./ExcelRows";
import { MIXED_KINDS, newOptionId, newPointQuestion, withReferencePart, type QuestionDraft } from "./examDraft";
import { wktParts } from "../map/wkt";

type Up = (p: Partial<QuestionDraft>) => void;
type Kind = "Point" | "LineString" | "Polygon";

const KIND_LABEL: Record<Kind, string> = { Point: "נקודה", LineString: "קו", Polygon: "פוליגון" };
const KIND_PLURAL: Record<Kind, string> = { Point: "נקודות", LineString: "קווים", Polygon: "פוליגונים" };
const KIND_ICON = { Point: MapPin, LineString: Spline, Polygon: Pentagon };

function usable(kinds: Kind[]): Feature[] {
  return useApp
    .getState()
    .features.filter(
      (f) =>
        kinds.includes(f.geometry_type as Kind) &&
        inModeScope(f, "admin") &&
        f.role !== "student_answer" &&
        f.validity === "VALID" &&
        !f.properties?.admin_sketch &&
        f.properties?.kind !== "line_point",
    );
}

/** Add objects of the given kinds: draw on the map, pick an existing one, or import rows from Excel. */
export function ObjectAdder({ i, q, kinds, label, onAdded }: { i: number; q: QuestionDraft; kinds: Kind[]; label: string; onAdded: (ids: string[]) => void }) {
  useApp((s) => s.features);
  const sketch = useAdmin((s) => s.sketch);
  const area = useApp((s) => s.activeArea);
  const notify = useApp((s) => s.notify);
  const [excel, setExcel] = useState(false);
  const [busy, setBusy] = useState(false);
  const objects = usable(kinds);
  const importRows = async (rows: GeometryRow[], req: RowsRequest) => {
    if (!area) return;
    setBusy(true);
    try {
      const created = await api.adminImportFeatures(area.id, req);
      await useApp.getState().refreshActiveArea();
      const ok = created.filter((f) => f.validity === "VALID" && kinds.includes(f.geometry_type as Kind));
      if (!ok.length) notify("warning", `לא נמצאו בקובץ שורות תקינות מהסוג המתאים (${kinds.map((k) => KIND_LABEL[k]).join(" / ")})`);
      else onAdded(ok.map((f) => f.id));
      if (ok.length < rows.length) notify("info", `${rows.length - ok.length} שורות לא נוספו לשאלה (לא תקינות או מסוג אחר) – הן נשמרו באזור ומסומנות`);
      setExcel(false);
    } catch (e) {
      notify("error", e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-1.5" data-testid="object-adder">
      <div className="flex flex-wrap gap-1">
        {kinds.map((k) => {
          const Icon = KIND_ICON[k];
          const active = sketch?.key === q.key && sketch.purpose === "object" && sketch.kind === k;
          return (
            <button
              key={k}
              className={`btn !h-8 px-3 text-[12px] ${active ? "btn-active" : "btn-ghost"}`}
              onClick={() =>
                active ? cancelSketch() : startObjectSketch(i, k, label, (f) => onAdded([f.id]))
              }
            >
              <Icon className="size-3.5" /> {active ? "משרטטים… (ביטול)" : `שרטוט ${KIND_LABEL[k]}`}
            </button>
          );
        })}
        <button className={`btn !h-8 px-3 text-[12px] ${excel ? "btn-active" : "btn-ghost"}`} onClick={() => setExcel(!excel)} disabled={busy}>
          {busy ? "מוסיף…" : "מקובץ Excel"}
        </button>
      </div>
      {objects.length > 0 && (
        <select className="w-full text-[12px]" value="" aria-label={`בחירת ${label} מאובייקט קיים`} onChange={(e) => e.target.value && onAdded([e.target.value])}>
          <option value="">או בחירה מאובייקט קיים באזור…</option>
          {objects.map((f) => (
            <option key={f.id} value={f.id}>
              {KIND_LABEL[f.geometry_type as Kind] ?? f.geometry_type}: {f.label}
            </option>
          ))}
        </select>
      )}
      {excel && <ExcelRowsLoader label="שורות הקובץ יתווספו לאזור ולשאלה" onRows={(rows, req) => void importRows(rows, req)} />}
    </div>
  );
}

/** Given objects: shown with the question and highlighted on the map – the question asks about them. */
export function GivenObjectsEditor({ i, q, up }: { i: number; q: QuestionDraft; up: Up }) {
  useApp((s) => s.features);
  const all = useApp.getState().features;
  const given = q.givenFeatureIds.map((id) => all.find((f) => f.id === id)).filter(Boolean) as Feature[];
  return (
    <fieldset className="space-y-2 rounded-lg border border-white/10 p-2" data-testid="given-editor">
      <legend className="label px-1">אובייקטים נתונים בשאלה (רשות)</legend>
      <p className="text-[11px] text-slate-400">קווים, נקודות או פוליגונים שהשאלה שואלת עליהם – מוצגים לחניך עם השאלה ומודגשים במפה.</p>
      {given.length > 0 && (
        <ul className="flex flex-wrap gap-1.5 text-[12px]">
          {given.map((f) => (
            <li key={f.id} className="flex items-center gap-1 rounded-full bg-white/[0.08] py-0.5 ps-2.5 pe-1">
              {KIND_LABEL[f.geometry_type as Kind] ?? f.geometry_type}: {f.label}
              <button className="icon-btn size-5" aria-label={`הסרת ${f.label} מהשאלה`} onClick={() => up({ givenFeatureIds: q.givenFeatureIds.filter((x) => x !== f.id) })}>
                <X className="size-3" />
              </button>
            </li>
          ))}
        </ul>
      )}
      <ObjectAdder
        i={i}
        q={q}
        kinds={["Point", "LineString", "Polygon"]}
        label="נתון לשאלה"
        onAdded={(ids) => {
          const cur = useAdmin.getState().draft?.questions[i]?.givenFeatureIds ?? [];
          updateQuestion(i, { givenFeatureIds: [...new Set([...cur, ...ids])] });
        }}
      />
    </fieldset>
  );
}

/** "Add a point on the line" by drawing (snapped to the line by the server). */
export function LinePointAdder({ i, q, onAdded }: { i: number; q: QuestionDraft; onAdded: (id: string) => void }) {
  const sketch = useAdmin((s) => s.sketch);
  const active = sketch?.key === q.key && sketch.purpose === "object" && sketch.kind === "LinePoint";
  return (
    <button
      className={`btn w-full text-[12px] ${active ? "btn-active" : "btn-ghost"}`}
      disabled={!q.lineFeatureId}
      onClick={() => (active ? cancelSketch() : startObjectSketch(i, "LinePoint", "נקודה על הקו", (f) => onAdded(f.id), q.lineFeatureId))}
    >
      {active ? "לחצו על הקו… (ביטול)" : "הוספת נקודה על הקו (שרטוט)"}
    </button>
  );
}

/** line_point_questions: each point of the line gets its own question and options. */
export function PointQuestionsEditor({ i, q, up }: { i: number; q: QuestionDraft; up: Up }) {
  useApp((s) => s.features);
  const all = useApp.getState().features;
  const linePoints = all.filter((f) => f.parent_feature_id === q.lineFeatureId && f.properties?.kind === "line_point" && f.role !== "student_answer");
  const used = new Set(q.pointQuestions.map((p) => p.pointId));
  const set = (k: number, p: Partial<QuestionDraft["pointQuestions"][number]>) =>
    up({ pointQuestions: q.pointQuestions.map((x, j) => (j === k ? { ...x, ...p } : x)) });
  const add = (pointId: string) => {
    const cur = useAdmin.getState().draft?.questions[i]?.pointQuestions ?? [];
    if (!cur.some((p) => p.pointId === pointId)) updateQuestion(i, { pointQuestions: [...cur, newPointQuestion(pointId)] });
  };
  return (
    <fieldset className="space-y-2" data-testid="point-questions-editor">
      <legend className="label mb-1">הנקודות על הקו והשאלה על כל אחת</legend>
      {q.pointQuestions.map((p, k) => {
        const f = all.find((x) => x.id === p.pointId);
        return (
          <div key={p.pointId} className="space-y-1.5 rounded-xl bg-white/[0.04] p-2 text-[12px]">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium">
                {k + 1}. {f?.label ?? "נקודה"}
              </span>
              <button className="icon-btn size-6" aria-label={`הסרת נקודה ${k + 1}`} onClick={() => up({ pointQuestions: q.pointQuestions.filter((_, j) => j !== k) })}>
                <X className="size-3.5" />
              </button>
            </div>
            <input className="field w-full" value={p.prompt} placeholder="השאלה על הנקודה" aria-label={`שאלה לנקודה ${k + 1}`} onChange={(e) => set(k, { prompt: e.target.value })} />
            {p.options.map((o, m) => (
              <div key={o.id} className="flex items-center gap-1">
                <input type="radio" name={`pq-${q.key}-${k}`} checked={p.correct === o.id} onChange={() => set(k, { correct: o.id })} aria-label={`תשובה נכונה לנקודה ${k + 1}: ${m + 1}`} title="תשובה נכונה" />
                <input
                  className="field flex-1 !h-8"
                  value={o.label}
                  placeholder={`אפשרות ${m + 1}`}
                  aria-label={`נקודה ${k + 1} אפשרות ${m + 1}`}
                  onChange={(e) => set(k, { options: p.options.map((x) => (x.id === o.id ? { ...x, label: e.target.value } : x)) })}
                />
                <button
                  className="icon-btn size-7"
                  disabled={p.options.length <= 2}
                  aria-label={`מחיקת אפשרות ${m + 1} בנקודה ${k + 1}`}
                  onClick={() => set(k, { options: p.options.filter((x) => x.id !== o.id), correct: p.correct === o.id ? "" : p.correct })}
                >
                  <X className="size-3.5" />
                </button>
              </div>
            ))}
            <button className="btn btn-quiet !h-7 text-[11px]" onClick={() => set(k, { options: [...p.options, { id: newOptionId(), label: "" }] })}>
              + אפשרות
            </button>
          </div>
        );
      })}
      <LinePointAdder i={i} q={q} onAdded={add} />
      {linePoints.filter((f) => !used.has(f.id)).length > 0 && (
        <select className="w-full text-[12px]" value="" aria-label="הוספת נקודה קיימת על הקו" onChange={(e) => e.target.value && add(e.target.value)}>
          <option value="">או נקודה קיימת על הקו…</option>
          {linePoints
            .filter((f) => !used.has(f.id))
            .map((f) => (
              <option key={f.id} value={f.id}>
                {f.label}
              </option>
            ))}
        </select>
      )}

    </fieldset>
  );
}

/** draw_mixed: the expected answer is any mix of points, lines and polygons (added one by one). */
export function MixedReferenceEditor({ i, q }: { i: number; q: QuestionDraft }) {
  const sketch = useAdmin((s) => s.sketch);
  useApp((s) => s.features);
  const [excel, setExcel] = useState(false);
  const objects = usable(["Point", "LineString", "Polygon"]);
  const add = (wkt: string, source: string) => {
    const cur = useAdmin.getState().draft?.questions[i];
    if (cur) updateQuestion(i, { referenceWkt: withReferencePart(cur, wkt), referenceSource: source });
  };
  const parts = q.referenceWkt ? wktParts(q.referenceWkt) : [];
  return (
    <fieldset className="space-y-2 rounded-lg border border-white/10 p-2" data-testid="reference-picker">
      <legend className="label px-1">התשובה הצפויה (שילוב נקודות, קווים ופוליגונים)</legend>
      {q.referenceWkt ? (
        <div className="flex items-center justify-between gap-2 text-[12px]">
          <span className="text-emerald-300" data-testid="reference-set">
            ✓ {(["Point", "LineString", "Polygon"] as const)
              .map((k) => [k, parts.filter((p) => p.type === k).length] as const)
              .filter(([, n]) => n > 0)
              .map(([k, n]) => `${n} ${n > 1 ? KIND_PLURAL[k] : KIND_LABEL[k]}`)
              .join(", ")}
          </span>
          <button className="btn btn-ghost text-[11px]" onClick={() => updateQuestion(i, { referenceWkt: null, referenceSource: "" })}>
            ניקוי
          </button>
        </div>
      ) : (
        <div className="text-[12px] text-slate-400">טרם הוגדרה – הוסיפו אובייקטים:</div>
      )}
      <div className="flex flex-wrap gap-1">
        {(["Point", "LineString", "Polygon"] as SketchKind[]).map((k) => {
          const active = sketch?.key === q.key && sketch.purpose === "reference" && sketch.kind === k;
          return (
            <button key={k} className={`btn !h-8 px-3 text-[12px] ${active ? "btn-active" : "btn-ghost"}`} onClick={() => (active ? cancelSketch() : startSketch(i, "reference", k))}>
              {active ? "משרטטים… (ביטול)" : `+ ${KIND_LABEL[k as Kind]}`}
            </button>
          );
        })}
        <button className={`btn !h-8 px-3 text-[12px] ${excel ? "btn-active" : "btn-ghost"}`} onClick={() => setExcel(!excel)}>
          מקובץ Excel
        </button>
      </div>
      {objects.length > 0 && (
        <select
          className="w-full text-[12px]"
          value=""
          aria-label="הוספה לתשובה מאובייקט קיים"
          onChange={(e) => {
            const f = objects.find((o) => o.id === e.target.value);
            if (f?.geometry_wkt) add(f.geometry_wkt, `כולל את "${f.label}"`);
          }}
        >
          <option value="">הוספה מאובייקט קיים באזור…</option>
          {objects.map((f) => (
            <option key={f.id} value={f.id}>
              {KIND_LABEL[f.geometry_type as Kind] ?? f.geometry_type}: {f.label}
            </option>
          ))}
        </select>
      )}
      {excel && (
        <ExcelRowsLoader
          label="שורות תקינות מהקובץ יתווספו לתשובה הצפויה"
          onRows={(rows, _req, name) => {
            const ok = rows.filter((r) => r.validity === "VALID" && r.wkt && ["Point", "LineString", "Polygon"].includes(r.geometry_type ?? ""));
            for (const r of ok) add(r.wkt!, `Excel: ${name}`);
            setExcel(false);
          }}
        />
      )}
    </fieldset>
  );
}

/** draw_mixed scoring: closeness thresholds for each kind in the expected answer (set by the author). */
export function MixedScoringEditor({ q, up }: { q: QuestionDraft; up: Up }) {
  const kinds = new Set(q.referenceWkt ? wktParts(q.referenceWkt).map((g) => g.type) : []);
  const shown = MIXED_KINDS.filter((k) => kinds.has(k.kind));
  return (
    <fieldset className="space-y-2 rounded-lg border border-white/10 p-2 text-[12.5px]" data-testid="mixed-scoring">
      <legend className="label px-1">הדיוק הנדרש לתשובה נכונה</legend>
      {!shown.length && <div className="text-slate-400">יופיע לאחר הגדרת התשובה הצפויה.</div>}
      {shown.map((k) => (
        <label key={k.kind} className="flex flex-wrap items-center gap-2">
          <span className="w-16 shrink-0 font-semibold">{k.label}</span>
          <span>{k.text}</span>
          <input
            className="field ltr !h-8 w-20 text-center"
            placeholder="—"
            aria-label={`${k.label}: הדיוק הנדרש`}
            value={q.mixed[k.field]}
            onChange={(e) => up({ mixed: { ...q.mixed, [k.field]: e.target.value } })}
          />
          <span>{k.unit}</span>
        </label>
      ))}
      <p className="text-[11px] text-slate-400">כל אובייקט נבדק בנפרד ומקבל חלק שווה מהשאלה; אובייקט חסר או מיותר מוריד באותה מידה.</p>
    </fieldset>
  );
}
