import { useState } from "react";
import type { Feature } from "../api/types";
import type { GeometryRow } from "../api/client";
import { getMap } from "../map/mapInstance";
import { wktParts } from "../map/wkt";
import { useApp, inModeScope } from "../state/appStore";
import { UNIT_LABEL } from "../exercises/types";
import {
  cancelSketch,
  clearTrials,
  rescoreTrials,
  showQuestionOnMap,
  startSketch,
  trialOnSubmissions,
  updateQuestion,
  useAdmin,
} from "./adminStore";
import { ExcelRowsLoader } from "./ExcelRows";
import { GivenObjectsEditor, LinePointAdder, MixedReferenceEditor, MixedScoringEditor, ObjectAdder, PointQuestionsEditor } from "./QuestionObjects";
import {
  REFERENCE_GEOMETRY,
  isGeometryType,
  metricText,
  newOptionId,
  MULTI_TYPES,
  questionProblems,
  referencePartCount,
  withReferencePart,
  type QuestionDraft,
} from "./examDraft";

const RESULT_TEXT: Record<string, string> = {
  CORRECT: "ניקוד מלא",
  PARTIAL: "ניקוד חלקי",
  INCORRECT: "אפס",
  NOT_GRADABLE: "לא ניתן לבדיקה",
};

export function QuestionEditor({ i, q }: { i: number; q: QuestionDraft }) {
  const up = (p: Partial<QuestionDraft>) => updateQuestion(i, p);
  const problems = questionProblems(q);
  return (
    <div className="space-y-3 text-[13px]" data-testid="question-editor">
      <label className="block space-y-1">
        <span className="label block">כותרת</span>
        <input className="field w-full" value={q.title} onChange={(e) => up({ title: e.target.value })} aria-label="כותרת השאלה" />
      </label>
      <label className="block space-y-1">
        <span className="label block">נוסח השאלה</span>
        <textarea className="field min-h-16 w-full" value={q.prompt} onChange={(e) => up({ prompt: e.target.value })} aria-label="נוסח השאלה" />
      </label>
      <label className="block space-y-1">
        <span className="label block">הנחיות לנבחן (רשות)</span>
        <input className="field w-full" value={q.instructions} onChange={(e) => up({ instructions: e.target.value })} aria-label="הנחיות" />
      </label>

      {q.type === "dropdown" && <ChoiceEditor q={q} up={up} />}
      {q.type === "open_text" && <OpenEditor q={q} up={up} />}
      {(q.type === "point_on_line" || q.type === "classify_line_points" || q.type === "line_point_questions") && <LinePicker i={i} q={q} up={up} />}
      {q.type === "line_point_questions" && q.lineFeatureId && <PointQuestionsEditor i={i} q={q} up={up} />}
      {q.type === "draw_mixed" && (
        <>
          <MixedReferenceEditor i={i} q={q} />
          <MixedScoringEditor q={q} up={up} />
        </>
      )}
      {isGeometryType(q.type) && (
        <>
          {MULTI_TYPES.includes(q.type) && (
            <label className="flex items-center gap-2 text-[12px]">
              <input
                type="checkbox"
                checked={q.multiple}
                onChange={(e) => up({ multiple: e.target.checked, referenceWkt: null, referenceSource: "" })}
                aria-label="תשובה מכמה אובייקטים"
              />
              <span>
                התשובה כוללת כמה{" "}
                {q.type === "select_point" ? "נקודות" : q.type === "draw_line" ? "קווים" : q.type === "point_on_line" ? "נקודות על הקו" : "פוליגונים"}
              </span>
            </label>
          )}
          <ReferencePicker i={i} q={q} />
          <ScoringEditor q={q} up={up} />
          <Tuning i={i} q={q} />
        </>
      )}
      {(q.type === "classify_points" || q.type === "classify_line_points") && <ClassifyEditor i={i} q={q} up={up} />}
      {q.type === "numeric_measurement" && <NumericEditor q={q} up={up} />}
      <GivenObjectsEditor i={i} q={q} up={up} />

      {problems.length > 0 && (
        <ul className="space-y-0.5 rounded-lg bg-amber-400/10 p-2 text-[12px] text-amber-200" data-testid="question-problems">
          {problems.map((p) => (
            <li key={p}>• {p}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

type Up = (p: Partial<QuestionDraft>) => void;

function OptionsList({ q, up, correctMode }: { q: QuestionDraft; up: Up; correctMode: "multi" | "none" }) {
  return (
    <div className="space-y-1">
      {q.options.map((o, k) => (
        <div key={o.id} className="flex items-center gap-1">
          {correctMode === "multi" && (
            <input
              type="checkbox"
              aria-label={`תשובה נכונה ${k + 1}`}
              title="תשובה נכונה"
              checked={q.correctOptionIds.includes(o.id)}
              onChange={(e) =>
                up({ correctOptionIds: e.target.checked ? [...q.correctOptionIds, o.id] : q.correctOptionIds.filter((x) => x !== o.id) })
              }
            />
          )}
          <input
            className="field flex-1"
            value={o.label}
            aria-label={`תשובה ${k + 1}`}
            placeholder={`אפשרות ${k + 1}`}
            onChange={(e) => up({ options: q.options.map((x) => (x.id === o.id ? { ...x, label: e.target.value } : x)) })}
          />
          <button
            className="icon-btn size-8"
            aria-label={`מחיקת אפשרות ${k + 1}`}
            disabled={q.options.length <= 2}
            onClick={() => up({ options: q.options.filter((x) => x.id !== o.id), correctOptionIds: q.correctOptionIds.filter((x) => x !== o.id) })}
          >
            ✕
          </button>
        </div>
      ))}
      <button className="btn btn-ghost w-full text-[12px]" onClick={() => up({ options: [...q.options, { id: newOptionId(), label: "" }] })}>
        הוספת אפשרות
      </button>
    </div>
  );
}

function ChoiceEditor({ q, up }: { q: QuestionDraft; up: Up }) {
  return (
    <fieldset className="space-y-1">
      <legend className="label mb-1">תשובות (סמנו את הנכונה/ות)</legend>
      <OptionsList q={q} up={up} correctMode="multi" />
    </fieldset>
  );
}

function OpenEditor({ q, up }: { q: QuestionDraft; up: Up }) {
  return (
    <fieldset className="space-y-2">
      <legend className="label mb-1">בדיקה</legend>
      <label className="flex items-center gap-2">
        <input type="radio" checked={q.openMode === "manual"} onChange={() => up({ openMode: "manual" })} />
        בדיקה ידנית ע"י המדריך
      </label>
      <label className="flex items-center gap-2">
        <input type="radio" checked={q.openMode === "normalized"} onChange={() => up({ openMode: "normalized" })} />
        השוואה לרשימת תשובות מקובלות (ללא תלות בניקוד ובסימני פיסוק)
      </label>
      {q.openMode === "normalized" && (
        <textarea className="field min-h-16 w-full" value={q.accepted} onChange={(e) => up({ accepted: e.target.value })} placeholder="תשובה מקובלת בכל שורה" aria-label="תשובות מקובלות" />
      )}
    </fieldset>
  );
}

function featuresOfType(type: string): Feature[] {
  return useApp.getState().features.filter((f) => f.geometry_type === type && inModeScope(f, "admin") && f.role !== "student_answer" && f.validity === "VALID" && !f.properties?.admin_sketch);
}

function LinePicker({ i, q, up }: { i: number; q: QuestionDraft; up: Up }) {
  useApp((s) => s.features);
  const lines = featuresOfType("LineString");
  return (
    <div className="block space-y-1">
      <span className="label block" id={`line-${q.key}`}>הקו שעליו עובדים</span>
      <select
        className="field w-full"
        value={q.lineFeatureId ?? ""}
        aria-label="בחירת קו"
        onChange={(e) => up({ lineFeatureId: e.target.value || null, linePointIds: [], classifyCorrect: {} })}
      >
        <option value="">— בחרו קו מהאובייקטים באזור —</option>
        {lines.map((f) => (
          <option key={f.id} value={f.id}>{f.label}</option>
        ))}
      </select>
      <ObjectAdder
        i={i}
        q={q}
        kinds={["LineString"]}
        label="קו לשאלה"
        onAdded={(ids) => updateQuestion(i, { lineFeatureId: ids[0], linePointIds: [], classifyCorrect: {}, pointQuestions: [] })}
      />
    </div>
  );
}

function ReferencePicker({ i, q }: { i: number; q: QuestionDraft }) {
  const sketch = useAdmin((s) => s.sketch);
  useApp((s) => s.features);
  const [rows, setRows] = useState<GeometryRow[] | null>(null);
  const [file, setFile] = useState("");
  const need = REFERENCE_GEOMETRY[q.type]!;
  const drawing = sketch?.key === q.key && sketch.purpose === "reference";
  const objects = featuresOfType(need);
  return (
    <fieldset className="space-y-2 rounded-lg border border-white/10 p-2" data-testid="reference-picker">
      <legend className="label px-1">התשובה הצפויה ({need === "Point" ? "נקודה" : need === "LineString" ? "קו" : "פוליגון"})</legend>
      {q.referenceWkt ? (
        <div className="flex items-center justify-between gap-2 text-[12px]">
          <span className="text-emerald-300" data-testid="reference-set">
            ✓ הוגדרה{q.multiple ? ` (${referencePartCount(q)} אובייקטים)` : ""} · {q.referenceSource}
          </span>
          <span className="flex gap-1">
            <button
              className="btn btn-ghost text-[11px]"
              onClick={() => {
                showQuestionOnMap(i);
                const g = wktParts(q.referenceWkt!)[0];
                if (g) getMap()?.flyToFeature({ geometry_geojson: g } as never);
              }}
            >
              הצגה במפה
            </button>
            <button className="btn btn-ghost text-[11px]" onClick={() => updateQuestion(i, { referenceWkt: null, referenceSource: "" })}>
              הסרה
            </button>
          </span>
        </div>
      ) : (
        <div className="text-[12px] text-slate-400">טרם הוגדרה – בחרו מקור:</div>
      )}
      <div className="grid grid-cols-1 gap-1">
        <button className={`btn text-[12px] ${drawing ? "btn-active" : "btn-ghost"}`} onClick={() => (drawing ? cancelSketch() : startSketch(i, "reference"))}>
          {drawing
            ? "משרטטים על המפה… (לחצו לביטול)"
            : q.multiple && q.referenceWkt
              ? "הוספת אובייקט לתשובה (שרטוט)"
              : "שרטוט התשובה על המפה"}
        </button>
        {objects.length > 0 && (
          <select
            className="field text-[12px]"
            value=""
            aria-label="תשובה מאובייקט קיים"
            onChange={(e) => {
              const f = objects.find((o) => o.id === e.target.value);
              if (f?.geometry_wkt)
                updateQuestion(i, { referenceWkt: withReferencePart(q, f.geometry_wkt), referenceSource: `הועתק מהאובייקט "${f.label}"` });
            }}
          >
            <option value="">העתקה מאובייקט קיים באזור…</option>
            {objects.map((f) => (
              <option key={f.id} value={f.id}>{f.label}</option>
            ))}
          </select>
        )}
      </div>
      <ExcelRowsLoader
        label="או העלאת קובץ Excel עם התשובה"
        onRows={(r, _req, name) => {
          setRows(r);
          setFile(name);
        }}
      />
      {rows && (
        <ul className="max-h-48 space-y-1 overflow-y-auto" aria-label="שורות מהקובץ">
          {rows.map((r) => {
            const ok = r.validity === "VALID" && r.geometry_type === need;
            return (
              <li key={r.row_number}>
                <button
                  className="btn btn-ghost w-full justify-between text-[12px]"
                  disabled={!ok}
                  title={!ok ? (r.validity !== "VALID" ? r.issues.map((x) => x.message).join("; ") : `סוג ${r.geometry_type} – נדרש ${need}`) : ""}
                  onClick={() => {
                    updateQuestion(i, { referenceWkt: r.wkt ? withReferencePart(q, r.wkt) : null, referenceSource: `Excel: ${file}, שורה ${r.row_number} (${r.name})` });
                    setRows(null);
                  }}
                >
                  <span>שורה {r.row_number}: {r.name || "ללא שם"}</span>
                  <span className={ok ? "text-cyan-300" : "text-slate-500"}>{ok ? "בחירה" : r.validity !== "VALID" ? "לא תקין" : r.geometry_type}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </fieldset>
  );
}

/** The accuracy that counts as a correct answer – one value; several objects are each judged on their own. */
function ScoringEditor({ q, up }: { q: QuestionDraft; up: Up }) {
  const [text, unit] =
    q.type === "draw_polygon"
      ? ["נכון אם החפיפה עם השטח הצפוי לפחות", "%"]
      : q.type === "draw_line"
        ? ["נכון אם הסטייה הממוצעת מהקו הצפוי עד", "מטר"]
        : ["נכונה אם המרחק מהמיקום הצפוי עד", "מטר"];
  return (
    <fieldset className="space-y-2 rounded-lg border border-white/10 p-2" data-testid="scoring-editor">
      <legend className="label px-1">הדיוק הנדרש לתשובה נכונה</legend>
      <label className="flex flex-wrap items-center gap-2 text-[12.5px]">
        <span>{text}</span>
        <input className="field ltr !h-8 w-20 text-center" value={q.tolerance} onChange={(e) => up({ tolerance: e.target.value })} aria-label="הדיוק הנדרש" placeholder="—" />
        <span>{unit}</span>
      </label>
      {q.multiple && <p className="text-[11px] text-slate-400">כל אובייקט נבדק בנפרד ומקבל חלק שווה מהשאלה; אובייקט מיותר מוריד באותה מידה.</p>}
    </fieldset>
  );
}

function Tuning({ i, q }: { i: number; q: QuestionDraft }) {
  const sketch = useAdmin((s) => s.sketch);
  const trials = useAdmin((s) => s.trials[q.key]) ?? [];
  const subs = useAdmin((s) => s.submissionTrials[q.key]);
  const examId = useAdmin((s) => s.draft?.id);
  const drawing = sketch?.key === q.key && sketch.purpose === "trial";
  return (
    <section className="space-y-2 rounded-lg border border-cyan-400/20 bg-cyan-400/[0.04] p-2" data-testid="tuning">
      <div className="label">בדיקת הדיוק (ניסיון)</div>
      <p className="text-[11px] text-slate-400">שרטטו תשובה כפי שחניך היה עונה וראו אם הייתה נחשבת נכונה עם הדיוק שהגדרתם. שום דבר לא נשמר במבחן.</p>
      <div className="flex gap-1">
        <button className={`btn flex-1 text-[12px] ${drawing ? "btn-active" : "btn-ghost"}`} disabled={!q.referenceWkt} onClick={() => (drawing ? cancelSketch() : startSketch(i, "trial"))}>
          {drawing ? "משרטטים… (ביטול)" : "שרטוט תשובת ניסיון"}
        </button>
        {trials.length > 0 && (
          <>
            <button className="btn btn-ghost text-[12px]" onClick={() => void rescoreTrials(i)} title="חישוב מחדש עם הספים הנוכחיים">
              חישוב מחדש
            </button>
            <button className="btn btn-ghost text-[12px]" onClick={() => clearTrials(q.key)}>ניקוי</button>
          </>
        )}
      </div>
      {trials.length > 0 && (
        <ol className="space-y-1 text-[12px]" data-testid="trial-results">
          {trials.map((t, k) => (
            <li key={k}>
              <button className="flex w-full justify-between gap-2 rounded px-1 text-start hover:bg-white/[0.05]" onClick={() => showQuestionOnMap(i, t.wkt)}>
                <span>ניסיון {k + 1}</span>
                {t.result ? (
                  <span>
                    {metricText(t.result.details)} → <strong>{t.result.score.toFixed(2)}/{t.result.max_score}</strong> ({RESULT_TEXT[t.result.status] ?? t.result.status})
                  </span>
                ) : (
                  <span className="text-amber-300">{t.error}</span>
                )}
              </button>
            </li>
          ))}
        </ol>
      )}
      {examId ? (
        <button className="btn btn-ghost w-full text-[12px]" onClick={() => void trialOnSubmissions(i)}>
          בדיקת הדיוק על הגשות החניכים
        </button>
      ) : (
        <div className="text-[11px] text-slate-500">לאחר שמירת המבחן והגשות של חניכים ניתן לבדוק כאן גם את התשובות שהוגשו.</div>
      )}
      {subs && subs.length > 0 && (
        <table className="w-full text-[11px]" data-testid="submission-trials">
          <thead className="text-slate-400">
            <tr>
              <th className="text-start">חניך</th>
              <th className="text-start">מדד</th>
              <th>נשמר</th>
              <th>בספים אלה</th>
            </tr>
          </thead>
          <tbody>
            {subs.map((r) => (
              <tr key={r.attempt_id} className="cursor-pointer hover:bg-white/[0.05]" onClick={() => showQuestionOnMap(i, r.answer_wkt)}>
                <td>{r.participant_name} <span className="ltr text-slate-500">{r.participant_number}</span></td>
                <td>{metricText(r.trial.details)}</td>
                <td className="ltr text-center">{r.stored_score?.toFixed(2) ?? "—"}</td>
                <td className="ltr text-center font-semibold">{r.trial.score.toFixed(2)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {subs && subs.length > 0 && <p className="text-[11px] text-slate-500">ציונים שכבר נשמרו אינם משתנים. ספים חדשים חלים על הגשות מגרסת המבחן הבאה.</p>}
    </section>
  );
}

function ClassifyEditor({ i, q, up }: { i: number; q: QuestionDraft; up: Up }) {
  useApp((s) => s.features);
  const all = useApp.getState().features;
  const candidates =
    q.type === "classify_points"
      ? featuresOfType("Point").filter((f) => f.properties?.kind !== "line_point")
      : all.filter((f) => f.parent_feature_id === q.lineFeatureId && f.properties?.kind === "line_point" && f.role !== "student_answer");
  const ids = q.type === "classify_points" ? q.pointFeatureIds : q.linePointIds;
  const setIds = (next: string[]) => (q.type === "classify_points" ? up({ pointFeatureIds: next }) : up({ linePointIds: next }));
  return (
    <div className="space-y-2">
      <fieldset className="space-y-1">
        <legend className="label mb-1">קטגוריות</legend>
        <OptionsList q={q} up={up} correctMode="none" />
      </fieldset>
      <fieldset className="space-y-1">
        <legend className="label mb-1">נקודות לסיווג והסיווג הנכון</legend>
        {!candidates.length && <div className="text-[11px] text-slate-500">אין עדיין נקודות – הוסיפו נקודות:</div>}
        {candidates.map((f) => (
          <div key={f.id} className="flex items-center gap-2 text-[12px]">
            <input
              type="checkbox"
              aria-label={`כולל ${f.label}`}
              checked={ids.includes(f.id)}
              onChange={(e) => setIds(e.target.checked ? [...ids, f.id] : ids.filter((x) => x !== f.id))}
            />
            <span className="flex-1 truncate">{f.label}</span>
            <select
              className="field w-28 text-[12px]"
              disabled={!ids.includes(f.id)}
              value={q.classifyCorrect[f.id] ?? ""}
              aria-label={`סיווג נכון ${f.label}`}
              onChange={(e) => up({ classifyCorrect: { ...q.classifyCorrect, [f.id]: e.target.value } })}
            >
              <option value="">—</option>
              {q.options.map((o) => (
                <option key={o.id} value={o.id}>{o.label || "(ללא שם)"}</option>
              ))}
            </select>
          </div>
        ))}
      </fieldset>
      {q.type === "classify_line_points" ? (
        <LinePointAdder
          i={i}
          q={q}
          onAdded={(id) => {
            const cur = useAdmin.getState().draft?.questions[i]?.linePointIds ?? [];
            updateQuestion(i, { linePointIds: [...cur, id] });
          }}
        />
      ) : (
        <ObjectAdder
          i={i}
          q={q}
          kinds={["Point"]}
          label="נקודה לסיווג"
          onAdded={(ids) => {
            const cur = useAdmin.getState().draft?.questions[i]?.pointFeatureIds ?? [];
            updateQuestion(i, { pointFeatureIds: [...new Set([...cur, ...ids])] });
          }}
        />
      )}

    </div>
  );
}

function NumericEditor({ q, up }: { q: QuestionDraft; up: Up }) {
  return (
    <div className="grid grid-cols-3 gap-2">
      <label className="space-y-1">
        <span className="label block">יחידה</span>
        <select className="field w-full" value={q.unit} onChange={(e) => up({ unit: e.target.value as QuestionDraft["unit"] })} aria-label="יחידה">
          {(["m", "percent", "degrees"] as const).map((u) => (
            <option key={u} value={u}>{UNIT_LABEL[u] ?? u}</option>
          ))}
        </select>
      </label>
      <label className="space-y-1">
        <span className="label block">ערך נכון</span>
        <input className="field ltr w-full" value={q.correctValue} onChange={(e) => up({ correctValue: e.target.value })} aria-label="ערך נכון" />
      </label>
      <label className="space-y-1">
        <span className="label block">סבילות ±</span>
        <input className="field ltr w-full" value={q.toleranceAbs} onChange={(e) => up({ toleranceAbs: e.target.value })} aria-label="סבילות" />
      </label>
    </div>
  );
}
