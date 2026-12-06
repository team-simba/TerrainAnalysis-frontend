import { MeasureLines } from "../components/LayersPanel";
import { PanelSplit } from "../components/PanelSplit";
import { useEffect, useState } from "react";
import type { Feature } from "../api/types";
import { getMap } from "../map/mapInstance";
import { useApp } from "../state/appStore";
import { formatLatLon } from "../tools/coordinates";
import { drawingEngine } from "../tools/drawing/instance";
import {
  activateQuestionTool,
  classifiablePoints,
  confirmAndNext,
  canGoTo,
  goTo,
  progress,
  reopen,
  setDraftValue,
  stopAnswerTool,
  showGiven,
  studentFeatures,
  teleportToTarget,
  useExercise,
  type Draft,
  submit,
  unconfirmedQuestions,
} from "./session";
import { ResultsView } from "./ResultsView";
import { goHome } from "../state/modes";
import { QUESTION_TYPE_LABEL, UNIT_LABEL, type Question } from "./types";

export function ExercisePanel() {
  const attempt = useExercise((s) => s.attempt);
  const results = useExercise((s) => s.results);
  if (results) return <ResultsView />;
  return attempt ? <AttemptView /> : <ExamIdle />;
}

/** Exam mode without an open attempt (e.g. after leaving it). */
function ExamIdle() {
  return (
    <section className="card space-y-3" data-testid="exam-idle">
      <p className="text-[14px] text-slate-200">אין מבחן פתוח. חזרו למסך הבית כדי להיכנס למבחן.</p>
      <button className="btn btn-primary w-full" onClick={() => void goHome()}>
        מסך הבית
      </button>
    </section>
  );
}

const STATUS_TEXT: Record<Draft["status"], [string, string]> = {
  EMPTY: ["לא נענתה", "bg-white/[0.08] text-slate-300"],
  DRAFT: ["טיוטה", "bg-amber-400/15 text-amber-200"],
  CONFIRMED: ["אושרה", "bg-emerald-400/15 text-emerald-200"],
};

// Note: the confirm button is never disabled while autosaving – confirm() waits for the pending save,
// so a click that lands during an autosave is never lost.
function AttemptView() {
  const { attempt, index, drafts } = useExercise();
  if (!attempt) return null;
  const qs = attempt.exercise_version.questions;
  const q = qs[index];
  const d = drafts[q.id];
  const p = progress();
  const locked = d.status === "CONFIRMED";
  return (
    <PanelSplit
      data-testid="attempt-view"
      className="gap-3"
      actions={
        <div className="flex gap-2">
          <button className="btn btn-ghost" disabled={index === 0} onClick={() => goTo(index - 1)}>
            הקודמת
          </button>
          {locked ? (
            <button className="btn btn-ghost flex-1" onClick={() => void reopen(q.id)}>
              עריכת התשובה
            </button>
          ) : (
            <button className="btn btn-primary flex-1" onClick={() => void confirmAndNext(q.id)}>
              אישור תשובה
            </button>
          )}
          <button
            className="btn btn-ghost"
            disabled={index === qs.length - 1 || !locked}
            title={!locked && index < qs.length - 1 ? "יש לאשר את התשובה לפני המעבר לשאלה הבאה" : undefined}
            onClick={() => goTo(index + 1)}
          >
            הבאה
          </button>
        </div>
      }
    >
      <header className="card space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-[17px] leading-snug font-semibold text-white">{attempt.exercise_version.name}</h2>
            <div className="mt-0.5 text-[12px] text-slate-400">
              {attempt.participant_name}
              {attempt.participant_number && (
                <>
                  {" · "}
                  <span className="ltr">{attempt.participant_number}</span>
                </>
              )} · גרסה {attempt.version}
            </div>
          </div>
          <button
            className="btn btn-ghost !min-h-8 shrink-0 px-3.5 text-[12px]"
            onClick={() => void goHome()}
            title="התשובות נשמרות – אפשר להמשיך מאוחר יותר עם אותו שם ומספר אישי"
          >
            יציאה
          </button>
        </div>
        <div className="space-y-1.5">
          <div className="flex justify-between text-[12px] text-slate-300">
            <span>התקדמות</span>
            <span data-testid="progress">
              {p.confirmed}/{p.total} אושרו
            </span>
          </div>
          <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.08]">
            <div className="h-1.5 rounded-full bg-white/90 transition-all" style={{ width: `${(p.confirmed / p.total) * 100}%` }} />
          </div>
        </div>
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="ניווט בין שאלות">
          {qs.map((qq, i) => {
            const st = drafts[qq.id].status;
            const current = i === index;
            return (
              <button
                key={qq.id}
                role="tab"
                aria-selected={current}
                aria-label={`שאלה ${i + 1}: ${STATUS_TEXT[st][0]}`}
                title={`שאלה ${i + 1}: ${STATUS_TEXT[st][0]}`}
                className={`grid size-8 place-items-center rounded-full text-[12px] font-semibold transition-colors ${
                  current ? "bg-white text-[#0b0d10] shadow-[0_2px_10px_rgba(0,0,0,0.3)]" : `${STATUS_TEXT[st][1]} hover:brightness-125`
                }`}
                disabled={!canGoTo(i)}
                onClick={() => goTo(i)}
              >
                {i + 1}
              </button>
            );
          })}
        </div>
      </header>

      <article className="card space-y-3" data-testid="question" data-question-key={q.key}>
        <div className="flex items-center justify-between gap-2">
          <span className="text-[11.5px] text-slate-400">
            שאלה {index + 1} מתוך {qs.length} · {QUESTION_TYPE_LABEL[q.type]}
          </span>
          <span className={`badge ${STATUS_TEXT[d.status][1]}`} data-testid="answer-status">
            {STATUS_TEXT[d.status][0]}
          </span>
        </div>
        <div className="space-y-1.5">
          <h3 className="text-[16px] leading-snug font-semibold text-white">{q.title}</h3>
          <p className="text-[14px] leading-relaxed whitespace-pre-wrap text-slate-200">{q.prompt}</p>
          {q.instructions && (
            <p className="rounded-xl bg-white/[0.05] px-3 py-2 text-[12px] leading-relaxed text-slate-300">{q.instructions}</p>
          )}
        </div>
        {q.config.target && (
          <button className="btn btn-ghost w-full text-[12px]" onClick={() => teleportToTarget(q)}>
            מעבר ליעד השאלה{q.config.target.label ? `: ${q.config.target.label}` : ""}
          </button>
        )}
        <GivenObjects q={q} />
        <div className="h-px bg-white/10" />
        <AnswerControl key={q.id} q={q} d={d} locked={locked} />
        <SaveLine d={d} />
      </article>

      <p className="text-[11px] text-slate-500">התשובות נשמרות אוטומטית כטיוטה. לאחר ההגשה לא ניתן לשנות תשובות.</p>
      {/* submitting is the step after the last answer – never next to "אישור תשובה" before that */}
      {((index === qs.length - 1 && locked) || p.confirmed === p.total) && <SubmitBox />}
    </PanelSplit>
  );
}

function SaveLine({ d }: { d: Draft }) {
  if (d.error)
    return (
      <div className="min-h-4 text-xs text-rose-300" role="alert" data-testid="answer-error">
        {d.error}
      </div>
    );
  const text = d.saving ? "שומר…" : d.dirty ? "שינויים ממתינים לשמירה" : d.savedAt ? "נשמר" : "";
  return (
    <div className="h-4 text-[11px] leading-4 text-slate-400" data-testid="answer-save">
      {text}
    </div>
  );
}

function AnswerControl({ q, d, locked }: { q: Question; d: Draft; locked: boolean }) {
  switch (q.type) {
    case "open_text":
      return (
        <textarea
          className="field min-h-24 w-full"
          value={d.value.text ?? ""}
          disabled={locked}
          onChange={(e) => setDraftValue(q.id, { text: e.target.value })}
          aria-label="תשובה"
        />
      );
    case "dropdown":
      return (
        <div className="space-y-1.5" role="radiogroup" aria-label="בחירת תשובה">
          {q.config.options.map((o, k) => (
            <label
              key={o.id}
              className={`flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm ${d.value.option_id === o.id ? "bg-[var(--color-accent)]/12 ring-1 ring-[var(--color-accent)]/40" : "bg-white/[0.04]"}`}
            >
              <input type="radio" name={`q-${q.id}`} checked={d.value.option_id === o.id} disabled={locked} onChange={() => setDraftValue(q.id, { option_id: o.id })} />
              <span className="text-slate-400">{String.fromCharCode(0x5d0 + k)}.</span>
              <span>{o.label}</span>
            </label>
          ))}
        </div>
      );
    case "select_point":
    case "point_on_line":
    case "draw_line":
    case "draw_polygon":
      return <DrawAnswer q={q} d={d} locked={locked} />;
    case "classify_points":
    case "classify_line_points":
      return <ClassifyAnswer q={q} d={d} locked={locked} />;
    case "draw_mixed":
      return <MixedDrawAnswer q={q} d={d} locked={locked} />;
    case "line_point_questions":
      return <PointQuestionsAnswer q={q} d={d} locked={locked} />;
    case "numeric_measurement":
      return <NumericAnswer q={q} d={d} locked={locked} />;
  }
}

const TOOL_LABEL: Partial<Record<Question["type"], string>> = {
  select_point: "הפעלת כלי נקודה",
  point_on_line: "סימון נקודה על הקו",
  draw_line: "הפעלת כלי קו",
  draw_polygon: "הפעלת כלי פוליגון",
};

function ToolButton({ q, locked, label }: { q: Question; locked: boolean; label: string }) {
  const drawFor = useExercise((s) => s.drawFor);
  const active = drawFor === q.key;
  return (
    <button className={`btn w-full ${active ? "btn-active" : "btn-ghost"}`} disabled={locked} onClick={() => (active ? stopAnswerTool() : activateQuestionTool(q))}>
      {active ? "הכלי פעיל – לחצו להפסקה" : label}
    </button>
  );
}

const MULTI_NOUN: Partial<Record<Question["type"], string>> = {
  select_point: "נקודה",
  draw_line: "קו",
  draw_polygon: "פוליגון",
  point_on_line: "נקודה על הקו",
};

const GEOM_NOUN: Record<string, string> = { Point: "נקודה", LineString: "קו", Polygon: "פוליגון" };
const GEOM_PLURAL: Record<string, string> = { Point: "נקודות", LineString: "קווים", Polygon: "פוליגונים" };

/** The objects the question is about: listed with the question, highlighted on the map, one click to show them. */
function GivenObjects({ q }: { q: Question }) {
  useApp((s) => s.features);
  const ids = q.config.given_feature_ids ?? [];
  if (!ids.length) return null;
  const all = useApp.getState().features;
  const given = ids.map((id) => all.find((f) => f.id === id)).filter(Boolean) as Feature[];
  return (
    <div className="space-y-1.5 rounded-xl bg-white/[0.05] p-2.5 text-[12px] ring-1 ring-white/15 ring-inset" data-testid="given-objects">
      <div className="flex items-center justify-between gap-2">
        <span className="font-semibold text-slate-100">נתונים בשאלה (מודגשים במפה)</span>
        <button className="btn btn-ghost !h-7 px-2.5 text-[11px]" onClick={() => showGiven(q)}>
          הצגה במפה
        </button>
      </div>
      <ul className="flex flex-wrap gap-1.5">
        {given.map((f) => (
          <li key={f.id} className="rounded-full bg-white/[0.08] px-2.5 py-0.5">
            {GEOM_NOUN[f.geometry_type] ?? f.geometry_type}: {f.label}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Mixed answer: any combination of points, lines and polygons; each tool adds to the same answer. */
function MixedDrawAnswer({ q, d, locked }: { q: Question; d: Draft; locked: boolean }) {
  useApp((s) => s.features);
  const drawFor = useExercise((s) => s.drawFor);
  const tool = useApp((s) => (s.drawing?.mode === "drawing" ? s.drawing.tool : null));
  const ids = d.value.feature_ids ?? [];
  const parts = studentFeatures(q).filter((f) => ids.includes(f.id));
  const kinds = [
    ["Point", "נקודה"],
    ["LineString", "קו"],
    ["Polygon", "פוליגון"],
  ] as const;
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-3 gap-1.5" role="group" aria-label="הוספה לתשובה">
        {kinds.map(([k, label]) => {
          const active = drawFor === q.key && tool === k;
          return (
            <button
              key={k}
              className={`btn text-[12px] ${active ? "btn-active" : "btn-ghost"}`}
              disabled={locked}
              onClick={() => (active ? stopAnswerTool() : activateQuestionTool(q, k))}
            >
              {active ? "פעיל" : `+ ${label}`}
            </button>
          );
        })}
      </div>
      <div className="text-xs" data-testid="draw-answer">
        {parts.length ? (
          <>
            בתשובה: {(["Point", "LineString", "Polygon"] as const)
              .map((k) => [k, parts.filter((f) => f.geometry_type === k).length] as const)
              .filter(([, n]) => n)
              .map(([k, n]) => `${n} ${n > 1 ? GEOM_PLURAL[k] : GEOM_NOUN[k]}`)
              .join(", ")}
          </>
        ) : (
          <span className="text-slate-400">טרם שורטטה תשובה – אפשר לשלב נקודות, קווים ופוליגונים</span>
        )}
      </div>
      {parts.length > 0 && (
        <ul className="space-y-1 text-xs" aria-label="אובייקטי התשובה">
          {parts.map((f) => (
            <li key={f.id} className="flex items-center justify-between gap-1">
              <span>{f.label}</span>
              {!locked && (
                <button className="btn btn-ghost text-[11px]" onClick={() => void drawingEngine.remove(f)}>
                  מחיקה
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** A question on every point of the line: one dropdown per point. */
function PointQuestionsAnswer({ q, d, locked }: { q: Question; d: Draft; locked: boolean }) {
  useApp((s) => s.features);
  const select = useApp((s) => s.selectFeature);
  const answers = d.value.answers ?? {};
  const all = useApp.getState().features;
  const pqs = q.config.point_questions ?? [];
  return (
    <ol className="space-y-2" aria-label="שאלות על נקודות הקו">
      {pqs.map((p, i) => {
        const f = all.find((x) => x.id === p.point_id);
        return (
          <li key={p.point_id} className="space-y-1.5 rounded-xl bg-white/[0.04] p-2.5 text-[12px]">
            <button
              className="flex w-full items-center gap-2 text-start"
              onClick={() => {
                select(p.point_id);
                if (f) getMap()?.flyToFeature(f);
              }}
              title="הצגת הנקודה במפה"
            >
              <span className="grid size-5 shrink-0 place-items-center rounded-full bg-fuchsia-300/80 text-[10px] font-bold text-black">{i + 1}</span>
              <span className="font-medium text-slate-100">{f?.label ?? `נקודה ${i + 1}`}</span>
            </button>
            <div className="text-slate-200">{p.prompt}</div>
            <select
              className="w-full text-[12px]"
              value={answers[p.point_id] ?? ""}
              disabled={locked}
              aria-label={`תשובה לנקודה ${i + 1}`}
              onChange={(e) => {
                const next = { ...answers };
                if (e.target.value) next[p.point_id] = e.target.value;
                else delete next[p.point_id];
                setDraftValue(q.id, { answers: next });
              }}
            >
              <option value="">בחרו תשובה…</option>
              {p.options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
          </li>
        );
      })}
    </ol>
  );
}

/** Answer made of several objects: every drawn object is part of the answer; the tool stays on for the next one. */
function MultiDrawAnswer({ q, d, locked }: { q: Question; d: Draft; locked: boolean }) {
  useApp((s) => s.features);
  const ids = d.value.feature_ids ?? [];
  const parts = studentFeatures(q).filter((f) => ids.includes(f.id));
  const noun = MULTI_NOUN[q.type] ?? "אובייקט";
  return (
    <div className="space-y-2">
      <ToolButton q={q} locked={locked} label={parts.length ? `הוספת ${noun} לתשובה` : TOOL_LABEL[q.type]!} />
      <div className="text-xs" data-testid="draw-answer">
        {parts.length ? (
          <>
            בתשובה: <strong>{parts.length}</strong> {parts.length === 1 ? noun : "אובייקטים"}
          </>
        ) : (
          <span className="text-slate-400">טרם שורטטה תשובה – אפשר לשרטט כמה אובייקטים</span>
        )}
      </div>
      {parts.length > 0 && (
        <ul className="space-y-1 text-xs" aria-label="אובייקטי התשובה">
          {parts.map((f) => (
            <li key={f.id} className="flex items-center justify-between gap-1">
              <span>{f.label}</span>
              {!locked && (
                <button className="btn btn-ghost text-[11px]" onClick={() => void drawingEngine.remove(f)}>
                  מחיקה
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function DrawAnswer({ q, d, locked }: { q: Question; d: Draft; locked: boolean }) {
  useApp((s) => s.features); // re-render on feature changes
  if (q.config.multiple) return <MultiDrawAnswer q={q} d={d} locked={locked} />;
  return <SingleDrawAnswer q={q} d={d} locked={locked} />;
}

function SingleDrawAnswer({ q, d, locked }: { q: Question; d: Draft; locked: boolean }) {
  const mine = studentFeatures(q);
  const chosen = mine.find((f) => f.id === d.value.feature_id) ?? null;
  return (
    <div className="space-y-2">
      <ToolButton q={q} locked={locked} label={TOOL_LABEL[q.type]!} />
      <div className="text-xs" data-testid="draw-answer">
        {chosen ? (
          <>
            תשובה נבחרת: <strong>{chosen.label}</strong>
            {chosen.geometry_geojson?.type === "Point" && (
              <span className="ltr ms-1 font-mono text-slate-400">
                {formatLatLon(chosen.geometry_geojson.coordinates[0], chosen.geometry_geojson.coordinates[1])}
              </span>
            )}
          </>
        ) : (
          <span className="text-slate-400">טרם שורטטה תשובה</span>
        )}
      </div>
      {mine.length > 1 && !locked && (
        <ul className="space-y-1 text-xs">
          {mine.map((f) => (
            <li key={f.id} className="flex items-center justify-between gap-1">
              <span>{f.label}</span>
              <span className="flex gap-1">
                {f.id !== chosen?.id && (
                  <button className="btn btn-ghost text-[11px]" onClick={() => setDraftValue(q.id, { feature_id: f.id })}>
                    בחירה כתשובה
                  </button>
                )}
                <button className="btn btn-ghost text-[11px]" onClick={() => void drawingEngine.remove(f)}>
                  מחיקה
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {chosen && !locked && (
        <p className="text-[11px] text-slate-500">לתיקון: בחרו את האובייקט ברשימת האובייקטים ← "עריכת גאומטריה".</p>
      )}
    </div>
  );
}

function ClassifyAnswer({ q, d, locked }: { q: Question; d: Draft; locked: boolean }) {
  useApp((s) => s.features);
  const selected = useApp((s) => s.selectedFeatureId);
  const select = useApp((s) => s.selectFeature);
  const points = classifiablePoints(q);
  const cls = d.value.classifications ?? {};
  const set = (pid: string, oid: string) => {
    const next = { ...cls };
    if (oid) next[pid] = oid;
    else delete next[pid];
    setDraftValue(q.id, { classifications: next });
  };
  return (
    <div className="space-y-2" data-testid="classify">
      {q.type === "classify_line_points" && q.config.allow_student_line_points && <ToolButton q={q} locked={locked} label="הוספת נקודה על הקו" />}
      <div className="text-[11px] text-slate-400">
        סווגו {Object.keys(cls).filter((k) => points.some((p) => p.id === k)).length}/{points.length} נקודות
      </div>
      <ul className="space-y-1">
        {points.map((p: Feature, i) => (
          <li key={p.id} className={`flex items-center gap-2 rounded px-1 ${selected === p.id ? "bg-slate-800 ring-1 ring-cyan-500" : ""}`}>
            <button
              className="min-w-0 flex-1 truncate text-start text-xs hover:text-cyan-200"
              onClick={() => {
                select(p.id);
                getMap()?.flyToFeature(p);
              }}
            >
              {q.type === "classify_line_points" ? `${i + 1}. ` : ""}
              {p.label}
              {p.role === "student_answer" && <span className="text-sky-300"> (נוספה)</span>}
            </button>
            <select className="field w-28 text-xs" value={cls[p.id] ?? ""} disabled={locked} onChange={(e) => set(p.id, e.target.value)} aria-label={`סיווג ${p.label}`}>
              <option value="">—</option>
              {q.config.options.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
            {p.role === "student_answer" && !locked && (
              <button className="text-rose-300" aria-label={`מחיקת ${p.label}`} onClick={() => void drawingEngine.remove(p)}>
                ✕
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}

function NumericAnswer({ q, d, locked }: { q: Question; d: Draft; locked: boolean }) {
  const unit = q.config.unit ?? "";
  const [text, setText] = useState(d.value.value != null ? String(d.value.value) : "");
  const [err, setErr] = useState<string | null>(null);
  // A value copied from the measurement tool replaces the typed text.
  useEffect(() => {
    if (d.value.value != null && Number(text) !== d.value.value) setText(String(d.value.value));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d.value.value]);
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2">
        <input
          className={`field ltr w-36 ${err ? "border-rose-500" : ""}`}
          inputMode="decimal"
          value={text}
          disabled={locked}
          aria-label="ערך מספרי"
          onChange={(e) => {
            const t = e.target.value;
            setText(t);
            if (t.trim() === "") {
              setErr(null);
              return setDraftValue(q.id, {});
            }
            const n = Number(t);
            if (!Number.isFinite(n)) return setErr("ערך לא מספרי");
            setErr(null);
            setDraftValue(q.id, { value: n, unit });
          }}
        />
        <span className="text-sm">{UNIT_LABEL[unit] ?? unit}</span>
      </div>
      {err && <div className="text-xs text-rose-300">{err}</div>}
      {d.value.source && (
        <div className="ltr text-[11px] text-slate-500">
          from {String(d.value.source.method)} · dataset {String(d.value.source.dataset_id)} v{String(d.value.source.dataset_version)}
        </div>
      )}
      <ToolButtonMeasure locked={locked} q={q} />
    </div>
  );
}

/** Numeric question: measure right here – points, heights and distances show under the button, each with "כתשובה". */
function ToolButtonMeasure({ q, locked }: { q: Question; locked: boolean }) {
  const active = useApp((s) => s.activeTool === "measure");
  const lines = useApp((s) => s.measure.lines.length);
  const finishLine = useApp((s) => s.finishMeasureLine);
  const open = useApp((s) => s.measure.open);
  const allowed = useExercise((s) => s.attempt?.exercise_version.allow_measure !== false);
  if (!allowed) return null;
  return (
    <div className="space-y-2" data-testid="exam-measure">
      <button
        className={`btn w-full ${active ? "btn-active" : "btn-ghost"}`}
        disabled={locked}
        onClick={() => (active ? useApp.getState().setTool("none") : activateQuestionTool(q))}
      >
        {active ? "סיום המדידה" : "הפעלת כלי המדידה"}
      </button>
      {active && (
        <p className="text-[12px] text-slate-400">
          לחצו על המפה: לכל נקודה יוצג הגובה שלה. עם שתי נקודות או יותר – "חישוב מרחקים ושיפוע". "כתשובה" מעתיק ערך לשדה
          התשובה.
        </p>
      )}
      {active && lines > 0 && (
        <button className="btn btn-ghost w-full" disabled={!open} onClick={finishLine}>
          קו חדש
        </button>
      )}
      <MeasureLines />
    </div>
  );
}

function SubmitBox() {
  useExercise((s) => s.drafts);
  const submitting = useExercise((s) => s.submitting);
  const [asking, setAsking] = useState(false);
  const missing = unconfirmedQuestions();
  if (!asking)
    return (
      <div className="card space-y-2" data-testid="submit-box">
        <div className="text-[13px] font-semibold text-slate-100">סיום המבחן</div>
        <div className="text-[12px] text-slate-400">
          {missing.length ? `${missing.length} שאלות טרם אושרו – אפשר לחזור אליהן לפני ההגשה.` : "כל התשובות אושרו."}
        </div>
        <button className="btn btn-primary w-full" disabled={submitting} onClick={() => setAsking(true)}>
          הגשת המבחן
        </button>
      </div>
    );
  return (
    <div className="card space-y-2 text-xs ring-1 ring-amber-300/30 ring-inset" data-testid="submit-confirm">
      {missing.length ? (
        <>
          <div>
            {missing.length} שאלות טרם אושרו ויסומנו כ"לא נענו":
            <ul className="mt-1 list-inside list-disc">
              {missing.map((q) => (
                <li key={q.id}>{q.title}</li>
              ))}
            </ul>
          </div>
          <button className="btn btn-danger w-full" disabled={submitting} onClick={() => void submit(true)}>
            הגשה בכל זאת
          </button>
        </>
      ) : (
        <>
          <div>כל התשובות אושרו. לאחר ההגשה התשובות ננעלות ונבדקות.</div>
          <button className="btn btn-primary w-full" disabled={submitting} onClick={() => void submit(false)}>
            {submitting ? "מגיש…" : "אישור הגשה"}
          </button>
        </>
      )}
      <button className="btn btn-ghost w-full" onClick={() => setAsking(false)}>
        חזרה למבחן
      </button>
    </div>
  );
}
