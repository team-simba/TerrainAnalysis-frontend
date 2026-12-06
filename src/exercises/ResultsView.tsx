import { useState } from "react";
import { getMap } from "../map/mapInstance";
import { wktParts } from "../map/wkt";
import { useApp } from "../state/appStore";
import { closeResults, reviewQuestion, showReference, useExercise, verifyResults } from "./session";
import { goHome } from "../state/modes";
import { QUESTION_TYPE_LABEL, RESULT_LABEL, type QuestionResult } from "./types";

const fmt = (v: unknown, digits = 2) => (typeof v === "number" && Number.isFinite(v) ? v.toFixed(digits) : "—");

export function ResultsView() {
  const results = useExercise((s) => s.results)!;
  const verify = useExercise((s) => s.verify);
  const mode = useApp((s) => s.mode);
  const pending = results.questions.filter((q) => q.status === "PENDING_MANUAL").length;
  const share = results.score != null && results.max_score ? results.score / results.max_score : null;
  if (!results.results_visible)
    return (
      <section className="card space-y-3 text-center" data-testid="results-hidden">
        <div className="mx-auto grid size-12 place-items-center rounded-full bg-emerald-400/15 text-[22px] text-emerald-200">✓</div>
        <h2 className="text-[18px] font-semibold text-white">המבחן הוגש</h2>
        <p className="text-[13px] leading-relaxed text-slate-300">
          התשובות נשמרו ונעולות. הציון והתשובות הנכונות יוצגו לאחר שהמדריך יפרסם את התוצאות.
        </p>
        <button className="btn btn-primary w-full" onClick={() => void goHome()}>
          מסך הבית
        </button>
      </section>
    );
  return (
    <section className="space-y-3" data-testid="results-view">
      <div className="card space-y-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-[17px] font-semibold text-white">תוצאות</h2>
            <div className="mt-0.5 text-[12px] text-slate-400">
              {results.attempt.participant_name}
              {results.attempt.participant_number && (
                <>
                  {" · "}
                  <span className="ltr">{results.attempt.participant_number}</span>
                </>
              )} · גרסה{" "}
              {results.attempt.version}
            </div>
          </div>
          {mode === "exam" ? (
            <button className="btn btn-ghost !min-h-8 shrink-0 px-3.5 text-[12px]" onClick={() => void goHome()}>
              מסך הבית
            </button>
          ) : mode !== "admin" ? (
            <button className="btn btn-ghost !min-h-8 shrink-0 px-3.5 text-[12px]" onClick={closeResults}>
              סגירה
            </button>
          ) : null}
        </div>
        <div className="flex items-end justify-between gap-3">
          <div className="ltr text-[34px] leading-none font-extralight text-white" data-testid="total-score">
            {fmt(results.score, 2)} <span className="text-[18px] text-slate-400">/ {fmt(results.max_score, 0)}</span>
          </div>
          {share !== null && <div className="ltr text-[15px] font-semibold text-slate-200">{Math.round(share * 100)}%</div>}
        </div>
        {share !== null && (
          <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.08]">
            <div className="h-1.5 rounded-full bg-white/90" style={{ width: `${Math.min(100, share * 100)}%` }} />
          </div>
        )}
        <div className={`text-[12px] ${results.grading_status === "COMPLETE" ? "text-emerald-300" : "text-amber-300"}`} data-testid="grading-status">
          {results.grading_status === "COMPLETE" ? "הבדיקה הושלמה" : `ממתין לבדיקה ידנית של ${pending} שאלות`}
        </div>
        {mode === "admin" && (
          <details className="text-[12px] text-slate-400">
            <summary className="cursor-pointer">פרטי בדיקה ואימות</summary>
            <div className="ltr mt-1.5 text-[11px] text-slate-500">
              engine {results.engine_version} · dataset {results.dataset.id ?? "—"} v{results.dataset.version ?? "—"} ·{" "}
              {new Date(results.graded_at).toLocaleString("he-IL")}
            </div>
            <button className="btn btn-ghost mt-2 w-full text-[12px]" onClick={() => void verifyResults()}>
              אימות שחזור הבדיקה
            </button>
            {verify && (
              <div className={`mt-1.5 ${verify.reproducible ? "text-emerald-300" : "text-rose-300"}`} data-testid="verify-result">
                {verify.reproducible
                  ? "הבדיקה שוחזרה במלואה מתוך תמונת המצב השמורה – התוצאות זהות."
                  : `התוצאה לא שוחזרה (${verify.different_question_ids.length} שאלות שונות; מנוע ${verify.engine_version_at_submission} → ${verify.engine_version_now})`}
              </div>
            )}
          </details>
        )}
      </div>
      {results.questions.map((q) => (
        <QuestionResultCard key={q.question_id} r={q} />
      ))}
    </section>
  );
}

function QuestionResultCard({ r }: { r: QuestionResult }) {
  const [label, cls] = RESULT_LABEL[r.status];
  const refWkt = (r.reference.resolved.reference_wkt as string | undefined) ?? null;
  return (
    <article className="card space-y-2 text-[13px]" data-testid="question-result" data-key={r.key}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11.5px] text-slate-400">
          שאלה {r.position + 1} · {QUESTION_TYPE_LABEL[r.type]}
        </span>
        <span className={`badge ${cls}`} data-testid="result-status">
          {label}
        </span>
      </div>
      <div className="flex items-baseline justify-between gap-3">
        <span className="min-w-0 font-semibold text-white">{r.title}</span>
        <span className="ltr shrink-0 text-[13px] text-slate-200">
          {fmt(r.score)} / {fmt(r.max_score, 0)}
        </span>
      </div>
      <Details r={r} />
      {r.message && <div className="text-[12px] text-amber-300">{r.message}</div>}
      {r.review && (
        <div className="text-[12px] text-sky-300">
          נבדק ע"י {r.review.reviewer}: {fmt(r.review.score)} {r.review.comment && `– ${r.review.comment}`}
        </div>
      )}
      {refWkt && (
        <button
          className="btn btn-ghost !min-h-8 w-full text-[12px]"
          onClick={() => {
            showReference(refWkt);
            const g = wktParts(refWkt)[0];
            const map = getMap();
            if (g && map) map.flyToFeature({ geometry_geojson: g } as never);
          }}
        >
          הצגת תשובת הייחוס על המפה
        </button>
      )}
      {(r.auto_status === "PENDING_MANUAL" || r.auto_status === "NOT_GRADABLE") && useApp.getState().mode === "admin" && <ReviewForm r={r} />}
    </article>
  );
}

function Details({ r }: { r: QuestionResult }) {
  const d = r.details as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  if (d.correct_objects !== undefined && r.type !== "draw_mixed") {
    const total = Math.max(d.expected_count ?? 0, d.given_count ?? 0, 1);
    const need =
      d.tolerance_m !== undefined
        ? `עד ${fmt(d.tolerance_m, 0)} מ' מהמיקום הצפוי`
        : d.max_deviation_m !== undefined
          ? `סטייה ממוצעת עד ${fmt(d.max_deviation_m, 0)} מ'`
          : d.min_iou !== undefined
            ? `חפיפה של לפחות ${fmt(d.min_iou * 100, 0)}%`
            : "";
    return (
      <div className="text-[12px] leading-relaxed text-slate-300">
        {d.correct_objects} מתוך {total} אובייקטים נכונים{need ? ` (נדרש: ${need})` : ""}
        {d.expected_count !== undefined && d.given_count !== undefined && d.given_count !== d.expected_count && (
          <span className="block text-slate-400">
            צפויים {d.expected_count}, סומנו {d.given_count}
          </span>
        )}
      </div>
    );
  }
  switch (r.type) {
    case "select_point":
    case "point_on_line":
      return d.distance_m !== undefined ? (
        <div className="text-[12px] leading-relaxed text-slate-300">
          מרחק מהמיקום הצפוי: <span className="ltr">{fmt(d.distance_m)} m</span>{" "}
          {d.full_m !== undefined ? (
            <>
              (מלא עד <span className="ltr">{fmt(d.full_m, 0)} m</span>, אפס מעל <span className="ltr">{fmt(d.zero_m, 0)} m</span>)
            </>
          ) : (
            <>
              (סף <span className="ltr">{fmt(d.tolerance_m, 0)} m</span>)
            </>
          )}
        </div>
      ) : null;
    case "draw_line":
      if (d.mean_deviation_m !== undefined)
        return (
          <div className="text-[12px] leading-relaxed text-slate-300">
            סטייה ממוצעת מהקו הצפוי: <span className="ltr">{fmt(d.mean_deviation_m, 1)} m</span> (מלא עד{" "}
            <span className="ltr">{fmt(d.full_m, 0)} m</span>, אפס מעל <span className="ltr">{fmt(d.zero_m, 0)} m</span>)
          </div>
        );
      return d.coverage !== undefined ? (
        <div className="text-[12px] leading-relaxed text-slate-300">
          כיסוי קו הייחוס: <span className="ltr">{fmt(d.coverage * 100, 1)}%</span> (נדרש {fmt(d.min_coverage * 100, 0)}%, רצועה{" "}
          <span className="ltr">{fmt(d.buffer_m, 0)} m</span>) · דיוק <span className="ltr">{fmt(d.precision * 100, 1)}%</span>
        </div>
      ) : null;
    case "draw_polygon":
      if (d.full_iou !== undefined)
        return (
          <div className="text-[12px] leading-relaxed text-slate-300">
            חפיפה עם השטח הצפוי: <span className="ltr">{fmt(d.iou * 100, 1)}%</span> (מלא מ-<span className="ltr">{fmt(d.full_iou * 100, 0)}%</span>, אפס
            מתחת ל-<span className="ltr">{fmt(d.zero_iou * 100, 0)}%</span>)
          </div>
        );
      return d.iou !== undefined ? (
        <div className="text-[12px] leading-relaxed text-slate-300">
          חפיפה (IoU): <span className="ltr">{fmt(d.iou, 3)}</span> (נדרש <span className="ltr">{fmt(d.min_iou, 2)}</span>) · יחס שטחים{" "}
          <span className="ltr">{fmt(d.area_ratio, 2)}</span>
        </div>
      ) : null;
    case "classify_points":
    case "classify_line_points":
      return d.total !== undefined ? (
        <div className="text-[12px] leading-relaxed text-slate-300">
          {d.correct_count}/{d.total} נקודות סווגו נכון
          {d.ungraded_point_ids?.length ? ` · ${d.ungraded_point_ids.length} נקודות שנוספו לא נבדקו` : ""}
        </div>
      ) : null;
    case "numeric_measurement":
      return d.expected !== undefined ? (
        <div className="text-[12px] leading-relaxed text-slate-300">
          ניתן <span className="ltr">{fmt(d.given)}</span>, ערך ייחוס <span className="ltr">{fmt(d.expected)}</span>, הפרש{" "}
          <span className="ltr">{fmt(d.difference)}</span> (מותר <span className="ltr">{fmt(d.allowed_difference)}</span>)
          {d.reference?.dataset_id && (
            <span className="ltr block text-[11px] text-slate-500">
              reference: {d.reference.method} · {d.reference.dataset_id} v{d.reference.dataset_version} · {d.reference.quality_status}
            </span>
          )}
        </div>
      ) : null;
    case "line_point_questions":
      return d.total !== undefined ? (
        <div className="text-[12px] leading-relaxed text-slate-300">
          {d.correct_count}/{d.total} נקודות נענו נכון
        </div>
      ) : null;
    case "draw_mixed": {
      const kinds = (d.kinds ?? {}) as Record<string, Record<string, any>>; // eslint-disable-line @typescript-eslint/no-explicit-any
      const NAME: Record<string, string> = { points: "נקודות", lines: "קווים", polygons: "פוליגונים" };
      const entries = Object.entries(kinds);
      if (!entries.length) return null;
      if (d.correct_objects !== undefined)
        return (
          <ul className="space-y-0.5 text-[12px] leading-relaxed text-slate-300">
            <li>
              {d.correct_objects} מתוך {d.objects_total} אובייקטים נכונים
            </li>
            {entries.map(([k, v]) => (
              <li key={k} className="text-slate-400">
                {NAME[k] ?? k}: {v.correct} נכונים · צפויים {v.expected}, סומנו {v.given}
              </li>
            ))}
          </ul>
        );
      return (
        <ul className="space-y-0.5 text-[12px] leading-relaxed text-slate-300">
          {entries.map(([k, v]) => (
            <li key={k}>
              {NAME[k] ?? k}: <span className="ltr">{fmt((v.fraction ?? 0) * 100, 0)}%</span>
              {v.note
                ? ` – ${v.note}`
                : v.mean_deviation_m !== undefined
                  ? ` (סטייה ממוצעת ${fmt(v.mean_deviation_m, 1)} מ')`
                  : v.iou !== undefined
                    ? ` (חפיפה ${fmt(v.iou * 100, 0)}%)`
                    : v.missing_points || v.extra_points
                      ? ` (${v.missing_points ? `חסרות ${v.missing_points}` : ""}${v.missing_points && v.extra_points ? ", " : ""}${v.extra_points ? `מיותרות ${v.extra_points}` : ""})`
                      : ""}
            </li>
          ))}
        </ul>
      );
    }
    case "dropdown":
      return null;
    case "open_text":
      return r.answer_value?.text ? (
        <blockquote className="rounded-xl bg-white/[0.05] px-3 py-2 text-[12.5px] leading-relaxed whitespace-pre-wrap text-slate-200">{r.answer_value.text}</blockquote>
      ) : null;
  }
}

function ReviewForm({ r }: { r: QuestionResult }) {
  const [score, setScore] = useState(r.review ? String(r.review.score) : "");
  const [comment, setComment] = useState(r.review?.comment ?? "");
  const [reviewer, setReviewer] = useState(r.review?.reviewer ?? "");
  const notify = useApp((s) => s.notify);
  const n = Number(score);
  const valid = score.trim() !== "" && Number.isFinite(n) && n >= 0 && n <= r.max_score && reviewer.trim();
  return (
    <form
      className="space-y-1.5 rounded-xl bg-white/[0.05] p-2.5"
      data-testid="review-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!valid) return;
        if (await reviewQuestion(r.question_id, n, comment, reviewer.trim())) notify("success", "הציון הידני נשמר");
      }}
    >
      <div className="text-[12px] font-semibold text-slate-200">בדיקה ידנית (מדריך)</div>
      <div className="flex gap-1">
        <input className="field ltr w-20" value={score} onChange={(e) => setScore(e.target.value)} placeholder={`0–${r.max_score}`} aria-label="ציון ידני" />
        <input className="field flex-1" value={reviewer} onChange={(e) => setReviewer(e.target.value)} placeholder="שם הבודק" aria-label="שם הבודק" />
      </div>
      <input className="field w-full" value={comment} onChange={(e) => setComment(e.target.value)} placeholder="הערה" aria-label="הערת בודק" />
      <button className="btn btn-primary w-full text-[12px]" type="submit" disabled={!valid}>
        שמירת ציון ידני
      </button>
    </form>
  );
}
