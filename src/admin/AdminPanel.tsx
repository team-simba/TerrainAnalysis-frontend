import { PanelSplit } from "../components/PanelSplit";
import { useEffect, useState } from "react";
import { IntroVideoEditor } from "../exercises/IntroVideo";
import { ArrowDown, ArrowUp, ChevronDown, ChevronLeft, Plus, Trash2 } from "lucide-react";
import { api, ApiError, setAdminToken, type GeometryRow, type RowsRequest } from "../api/client";
import { ResultsView } from "../exercises/ResultsView";
import { closeResults, useExercise } from "../exercises/session";
import { QUESTION_TYPE_HINT, QUESTION_TYPE_LABEL, type Exercise, type QuestionType } from "../exercises/types";
import { useApp } from "../state/appStore";
import {
  addQuestion,
  backToList,
  closeEditor,
  deleteAttempt,
  duplicateDraft,
  duplicateExam,
  editExam,
  loadExams,
  moveQuestion,
  openAttemptResults,
  openExamResults,
  openQuestion,
  patchExam,
  refreshAttempts,
  removeQuestion,
  saveExam,
  startNewExam,
  updateExam,
  useAdmin,
} from "./adminStore";
import { ExcelRowsLoader } from "./ExcelRows";
import { HelpEditor } from "../components/Help";
import { questionProblems } from "./examDraft";
import { QuestionEditor } from "./QuestionEditor";

const ADDABLE: QuestionType[] = [
  "dropdown",
  "open_text",
  "select_point",
  "point_on_line",
  "draw_line",
  "draw_polygon",
  "classify_points",
  "classify_line_points",
  "line_point_questions",
  "draw_mixed",
  "numeric_measurement",
];

const STATUS: Record<string, [string, string]> = {
  DRAFT: ["טיוטה", "bg-white/[0.07] text-slate-300"],
  PUBLISHED: ["פתוח לחניכים", "bg-emerald-400/15 text-emerald-200"],
};

export function AdminPanel() {
  const view = useAdmin((s) => s.view);
  const area = useApp((s) => s.activeArea);
  const results = useExercise((s) => s.results);
  useEffect(() => {
    void loadExams();
  }, [area?.id]);
  if (!area)
    return (
      <div className="space-y-3">
        <p className="text-[13px] text-slate-400">פתחו אזור סימולציה כדי לנהל מבחנים.</p>
      </div>
    );
  if (view === "results" && results) return <AdminResults />;
  if (view === "results") return <ResultsList />;
  if (view === "edit") return <ExamEditor />;
  return <ExamList />;
}

// --- list ----------------------------------------------------------------------------------------

function ExamList() {
  const exams = useAdmin((s) => s.exams);
  const loading = useAdmin((s) => s.loading);
  return (
    <div className="space-y-4 text-[13px]" data-testid="admin-exams">
      <button className="btn btn-primary w-full" onClick={startNewExam}>
        <Plus className="size-4" /> מבחן חדש
      </button>
      {loading && <div className="text-slate-400">טוען…</div>}
      {!loading && !exams.length && <div className="rounded-lg border border-dashed border-white/15 p-3 text-slate-400">אין עדיין מבחנים לאזור זה.</div>}
      <ul className="space-y-2">
        {exams.map((e) => (
          <ExamCard key={e.id} e={e} />
        ))}
      </ul>
      <AreaObjectsImport />
      <HelpEditor />
      <PasswordSection />
    </div>
  );
}

function ExamCard({ e }: { e: Exercise }) {
  const [label, cls] = STATUS[e.status] ?? [e.status, ""];
  const [confirmArchive, setConfirmArchive] = useState(false);
  const [locking, setLocking] = useState<string | null>(null);
  return (
    <li className="card space-y-2" data-testid="admin-exam-card">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="font-medium text-slate-100">{e.name}</div>
          <div className="text-[11px] text-slate-500">
            {e.question_count} שאלות · גרסה {e.current_version} · תוצאות {e.results_policy === "immediate" ? "מיד בהגשה" : e.results_released ? "פורסמו" : "לאחר פרסום"}
          </div>
        </div>
        <span className="flex shrink-0 items-center gap-1">
          {e.locked && <span className="badge bg-amber-400/15 text-amber-200">נעול בסיסמה</span>}
          <span className={`badge ${cls}`}>{label}</span>
        </span>
      </div>
      <div className="flex flex-wrap gap-1">
        <button className="btn btn-ghost text-[12px]" onClick={() => void editExam(e)}>עריכה</button>
        <button className="btn btn-ghost text-[12px]" onClick={() => void patchExam(e, { status: e.status === "PUBLISHED" ? "DRAFT" : "PUBLISHED" })}>
          {e.status === "PUBLISHED" ? "סגירה לחניכים" : "פתיחה לחניכים"}
        </button>
        <button className="btn btn-ghost text-[12px]" onClick={() => void openExamResults(e)}>תוצאות</button>
        <button
          className="btn btn-ghost text-[12px]"
          title="עותק של המבחן – אותן שאלות באותו סדר, בלי הגשות ותוצאות"
          onClick={() => void duplicateExam(e)}
        >
          שכפול
        </button>
        <button className="btn btn-ghost text-[12px]" aria-expanded={locking !== null} onClick={() => setLocking(locking === null ? "" : null)}>
          {e.locked ? "סיסמת מבחן" : "נעילה בסיסמה"}
        </button>
        {!confirmArchive ? (
          <button className="btn btn-ghost text-[12px] text-rose-300" onClick={() => setConfirmArchive(true)}>העברה לארכיון</button>
        ) : (
          <button className="btn btn-danger text-[12px]" onClick={() => void patchExam(e, { status: "ARCHIVED" })}>
            אישור – המבחן יוסתר (ההגשות נשמרות)
          </button>
        )}
      </div>
      {e.locked && <ExamPassword e={e} />}
      {locking !== null && (
        <form
          className="space-y-2 rounded-xl bg-white/[0.04] p-2.5"
          aria-label="נעילת המבחן בסיסמה"
          onSubmit={(ev) => {
            ev.preventDefault();
            void patchExam(e, { access_password: locking }).then((ok) => ok && setLocking(null));
          }}
        >
          <p className="text-[11px] text-slate-400">
            חניכים יצטרכו להזין את הסיסמה כדי להתחיל את המבחן או להמשיך בו. מסרו להם אותה בנפרד.
          </p>
          <div className="flex gap-1.5">
            <input
              className="field !h-8 min-w-0 flex-1 text-[12px]"
              type="text"
              autoComplete="off"
              placeholder={e.locked ? "סיסמה חדשה" : "סיסמת המבחן (4 תווים לפחות)"}
              aria-label="סיסמת המבחן"
              value={locking}
              onChange={(ev) => setLocking(ev.target.value)}
            />
            <button className="btn btn-primary !h-8 px-3 text-[12px]" type="submit" disabled={locking.trim().length < 4}>
              {e.locked ? "החלפה" : "נעילה"}
            </button>
          </div>
          {e.locked && (
            <button
              type="button"
              className="btn btn-ghost w-full text-[12px]"
              onClick={() => void patchExam(e, { access_password: "" }).then((ok) => ok && setLocking(null))}
            >
              ביטול הנעילה
            </button>
          )}
        </form>
      )}
    </li>
  );
}

/** The exam password, hidden until the instructor asks to see it. */
function ExamPassword({ e }: { e: Exercise }) {
  const [shown, setShown] = useState(false);
  if (!e.access_password)
    return (
      <p className="text-[11px] text-slate-500">
        הסיסמה של מבחן זה הוגדרה לפני שאפשר היה להציג אותה. כדי לראות אותה כאן – הגדירו אותה מחדש ("סיסמת מבחן").
      </p>
    );
  return (
    <div className="flex items-center gap-2 text-[12px]" data-testid="exam-password">
      <span className="text-slate-400">סיסמת המבחן:</span>
      <span className="ltr font-mono text-slate-100">{shown ? e.access_password : "••••••"}</span>
      <button className="btn btn-ghost !min-h-7 px-2 text-[11px]" onClick={() => setShown(!shown)} aria-pressed={shown}>
        {shown ? "הסתרה" : "הצגה"}
      </button>
    </div>
  );
}

function AreaObjectsImport() {
  const area = useApp((s) => s.activeArea);
  const notify = useApp((s) => s.notify);
  const [rows, setRows] = useState<{ rows: GeometryRow[]; req: RowsRequest; name: string } | null>(null);
  const [busy, setBusy] = useState(false);
  if (!area) return null;
  return (
    <details className="card">
      <summary className="cursor-pointer font-medium text-slate-200">הוספת אובייקטים לאזור מקובץ Excel</summary>
      <p className="mt-2 text-[12px] text-slate-400">
        לדוגמה קווים או נקודות שהשאלות יתייחסו אליהם. האובייקטים נוספים לאזור "{area.name}" (שורות לא תקינות נשמרות ומסומנות).
      </p>
      <ExcelRowsLoader onRows={(r, req, name) => setRows({ rows: r, req, name })} />
      {rows && (
        <div className="mt-2 space-y-2 text-[12px]">
          <div>
            {rows.rows.length} שורות ({rows.rows.filter((r) => r.validity === "VALID").length} תקינות) מתוך <span className="ltr">{rows.name}</span>
          </div>
          <button
            className="btn btn-primary w-full"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                const created = await api.adminImportFeatures(area.id, rows.req);
                notify("success", `נוספו ${created.length} אובייקטים לאזור`);
                await useApp.getState().refreshActiveArea();
                setRows(null);
              } catch (e) {
                notify("error", e instanceof ApiError ? e.message : String(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            הוספה לאזור
          </button>
        </div>
      )}
    </details>
  );
}

function PasswordSection() {
  const notify = useApp((s) => s.notify);
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  return (
    <details className="card">
      <summary className="cursor-pointer font-medium text-slate-200">שינוי סיסמת מדריך</summary>
      <form
        className="mt-2 space-y-2"
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            const r = await api.adminChangePassword(cur, next);
            setAdminToken(r.token);
            notify("success", "הסיסמה עודכנה");
            setCur("");
            setNext("");
          } catch (err) {
            notify("error", err instanceof ApiError ? err.message : String(err));
          }
        }}
      >
        <input className="field w-full" type="password" value={cur} onChange={(e) => setCur(e.target.value)} placeholder="סיסמה נוכחית" aria-label="סיסמה נוכחית" />
        <input className="field w-full" type="password" value={next} onChange={(e) => setNext(e.target.value)} placeholder="סיסמה חדשה (4 תווים לפחות)" aria-label="סיסמה חדשה" />
        <button className="btn btn-ghost w-full" type="submit" disabled={!cur || next.length < 4}>עדכון</button>
      </form>
    </details>
  );
}

// --- editor --------------------------------------------------------------------------------------

function ExamEditor() {
  const draft = useAdmin((s) => s.draft)!;
  const open = useAdmin((s) => s.open);
  const saving = useAdmin((s) => s.saving);
  const problems = useAdmin((s) => s.problems);
  const serverProblems = useAdmin((s) => s.serverProblems);
  const [adding, setAdding] = useState(false);
  return (
    <PanelSplit
      data-testid="exam-editor"
      className="gap-3"
      actions={
        <>
          <div className="flex gap-2">
            <button className="btn btn-primary flex-1" disabled={saving} onClick={() => void saveExam()}>
              {saving ? "שומר…" : draft.id ? "שמירת גרסה חדשה" : "שמירת המבחן"}
            </button>
            <button
              className="btn btn-ghost"
              disabled={saving}
              title="מבחן חדש (טיוטה) עם אותן שאלות, כפי שהן כרגע על המסך – בלי הגשות ותוצאות"
              onClick={() => void duplicateDraft()}
            >
              שכפול
            </button>
          </div>
          {draft.id && <p className="mt-1 text-center text-[11px] text-slate-500">חניכים שכבר התחילו ממשיכים בגרסה שבה התחילו.</p>}
        </>
      }
    >
      <button className="btn btn-ghost self-start text-[12px]" onClick={closeEditor}>
        <ChevronLeft className="size-4 rotate-180" /> חזרה לרשימת המבחנים
      </button>
      <label className="block space-y-1">
        <span className="label block">שם המבחן</span>
        <input className="field w-full" value={draft.name} onChange={(e) => updateExam({ name: e.target.value })} aria-label="שם המבחן" />
      </label>
      <label className="block space-y-1">
        <span className="label block">תיאור (רשות)</span>
        <input className="field w-full" value={draft.description} onChange={(e) => updateExam({ description: e.target.value })} aria-label="תיאור המבחן" />
      </label>
      <fieldset className="space-y-1">
        <legend className="label mb-1">מתי החניך רואה ציון ותשובות נכונות</legend>
        <label className="flex items-center gap-2">
          <input type="radio" checked={draft.resultsPolicy === "after_release"} onChange={() => updateExam({ resultsPolicy: "after_release" })} />
          רק אחרי שאפרסם (מומלץ כשיש שאלות לבדיקה ידנית)
        </label>
        <label className="flex items-center gap-2">
          <input type="radio" checked={draft.resultsPolicy === "immediate"} onChange={() => updateExam({ resultsPolicy: "immediate" })} />
          מיד עם ההגשה
        </label>
      </fieldset>
      <label className="flex items-start gap-2">
        <input type="checkbox" className="mt-1" checked={draft.allowMeasure} onChange={(e) => updateExam({ allowMeasure: e.target.checked })} />
        <span>
          החניכים יכולים להשתמש בכלי המדידה
          <span className="block text-[11px] text-slate-500">
            בלי סימון – כלי המדידה לא יופיע כלל במבחן (בשאלות מספריות מקלידים את הערך).
          </span>
        </span>
      </label>
      <label className="flex items-center gap-2">
        <input type="checkbox" checked={draft.status === "PUBLISHED"} onChange={(e) => updateExam({ status: e.target.checked ? "PUBLISHED" : "DRAFT" })} />
        פתוח לחניכים לאחר השמירה
      </label>
      <IntroVideoEditor exerciseId={draft.id} />

      <div className="section-title mt-1">שאלות ({draft.questions.length})</div>
      <ol className="space-y-2" aria-label="שאלות המבחן">
        {draft.questions.map((q, i) => {
          const ok = questionProblems(q).length === 0;
          const isOpen = open === i;
          return (
            <li key={q.key} className="card space-y-2" data-testid="question-row">
              <div className="flex items-center gap-1">
                <button className="flex min-w-0 flex-1 items-center gap-2 text-start" onClick={() => openQuestion(i)} aria-expanded={isOpen}>
                  <ChevronDown className={`size-4 shrink-0 transition-transform ${isOpen ? "" : "-rotate-90"}`} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-slate-100">{i + 1}. {q.title || "(ללא כותרת)"}</span>
                    <span className="block text-[11px] text-slate-500">{QUESTION_TYPE_LABEL[q.type]}</span>
                  </span>
                  <span className={`badge ${ok ? "bg-emerald-400/15 text-emerald-200" : "bg-amber-400/15 text-amber-200"}`}>{ok ? "מוכנה" : "חסר"}</span>
                </button>
                <button className="icon-btn size-7" aria-label={`הזזת שאלה ${i + 1} למעלה`} disabled={i === 0} onClick={() => moveQuestion(i, -1)}>
                  <ArrowUp className="size-3.5" />
                </button>
                <button className="icon-btn size-7" aria-label={`הזזת שאלה ${i + 1} למטה`} disabled={i === draft.questions.length - 1} onClick={() => moveQuestion(i, 1)}>
                  <ArrowDown className="size-3.5" />
                </button>
                <button className="icon-btn size-7 text-rose-300" aria-label={`מחיקת שאלה ${i + 1}`} onClick={() => removeQuestion(i)}>
                  <Trash2 className="size-3.5" />
                </button>
              </div>
              {isOpen && <QuestionEditor i={i} q={q} />}
            </li>
          );
        })}
      </ol>
      {!adding ? (
        <button className="btn btn-ghost w-full" onClick={() => setAdding(true)}>
          <Plus className="size-4" /> הוספת שאלה
        </button>
      ) : (
        <div className="card space-y-2" role="group" aria-label="סוג השאלה החדשה">
          <div className="text-[12px] font-semibold text-slate-200">איזו שאלה להוסיף?</div>
          <div className="grid grid-cols-2 gap-1.5">
            {ADDABLE.map((t) => (
              <button
                key={t}
                className="flex min-h-[58px] flex-col items-start justify-center gap-0.5 rounded-2xl px-3 py-2 text-start transition-colors hover:bg-white/[0.1]"
                style={{
                  background: "linear-gradient(160deg, rgba(255,255,255,0.1), rgba(255,255,255,0.03))",
                  boxShadow: "inset 0 0 0 1px rgba(255,255,255,0.1), inset 1px 1px 0 -0.5px rgba(255,255,255,0.4)",
                }}
                aria-label={QUESTION_TYPE_LABEL[t]}
                onClick={() => {
                  addQuestion(t);
                  setAdding(false);
                }}
              >
                <span className="text-[12.5px] leading-tight font-semibold text-slate-50">{QUESTION_TYPE_LABEL[t]}</span>
                <span className="text-[10.5px] leading-snug text-slate-400">{QUESTION_TYPE_HINT[t]}</span>
              </button>
            ))}
          </div>
          <button className="btn btn-ghost w-full text-[12px]" onClick={() => setAdding(false)}>
            ביטול
          </button>
        </div>
      )}

      {(problems.length > 0 || serverProblems.length > 0) && (
        <ul className="space-y-0.5 rounded-lg bg-rose-500/10 p-2 text-[12px] text-rose-200" role="alert" data-testid="exam-problems">
          {[...problems, ...serverProblems].map((p) => (
            <li key={p}>• {p}</li>
          ))}
        </ul>
      )}
    </PanelSplit>
  );
}

// --- results -------------------------------------------------------------------------------------

/** Two-step delete of one trainee's result (the attempt with its answers and grading). */
function DeleteAttempt({ id, name }: { id: string; name: string }) {
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  if (!asking)
    return (
      <button className="icon-btn ms-1 size-7 text-rose-300/80 hover:text-rose-200" aria-label={`מחיקת התוצאה של ${name}`}
        title="מחיקת התוצאה" onClick={() => setAsking(true)}>
        <Trash2 className="size-3.5" />
      </button>
    );
  return (
    <span className="ms-1 inline-flex items-center gap-1">
      <button className="btn btn-danger !min-h-7 px-2 text-[11px]" disabled={busy} aria-label={`אישור מחיקת התוצאה של ${name}`}
        onClick={async () => {
          setBusy(true);
          if (!(await deleteAttempt(id))) setBusy(false);
        }}>
        {busy ? "מוחק…" : "למחוק?"}
      </button>
      <button className="btn btn-ghost !min-h-7 px-2 text-[11px]" disabled={busy} onClick={() => setAsking(false)}>ביטול</button>
    </span>
  );
}

function ResultsList() {
  const exam = useAdmin((s) => s.resultsExam)!;
  const attempts = useAdmin((s) => s.attempts);
  const submitted = attempts.filter((a) => a.status === "SUBMITTED");
  const pending = submitted.filter((a) => a.grading_status === "PENDING_REVIEW").length;
  return (
    <div className="space-y-3 text-[13px]" data-testid="admin-results">
      <button className="btn btn-ghost self-start text-[12px]" onClick={backToList}>
        <ChevronLeft className="size-4 rotate-180" /> חזרה לרשימת המבחנים
      </button>
      <h3 className="font-semibold text-slate-100">{exam.name}</h3>
      <div className="card space-y-2">
        <div className="text-[12px] text-slate-300">
          {submitted.length} הגישו · {attempts.length - submitted.length} בתהליך{pending ? ` · ${pending} ממתינים לבדיקה ידנית` : ""}
        </div>
        {exam.results_policy === "after_release" ? (
          <button className={`btn w-full ${exam.results_released ? "btn-ghost" : "btn-primary"}`} onClick={() => void patchExam(exam, { results_released: !exam.results_released })}>
            {exam.results_released ? "הסתרת התוצאות מהחניכים" : "פרסום התוצאות לחניכים"}
          </button>
        ) : (
          <div className="text-[11px] text-slate-500">החניכים רואים את התוצאות מיד עם ההגשה.</div>
        )}
        <button className="btn btn-ghost w-full text-[12px]" onClick={() => void refreshAttempts()}>רענון</button>
      </div>
      <table className="w-full text-[12px]" data-testid="attempts-table">
        <thead className="text-slate-400">
          <tr>
            <th className="text-start">חניך</th>
            <th className="text-start">מספר אישי</th>
            <th>ציון</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {attempts.map((a) => (
            <tr key={a.id} className="border-t border-white/5">
              <td className="py-1">{a.participant_name}</td>
              <td className="ltr">{a.participant_number || "—"}</td>
              <td className="ltr text-center">
                {a.status === "SUBMITTED" ? `${a.score?.toFixed(1)}/${a.max_score}` : "בתהליך"}
                {a.grading_status === "PENDING_REVIEW" && <span className="block text-[10px] text-amber-300">לבדיקה</span>}
              </td>
              <td className="text-end whitespace-nowrap">
                {a.status === "SUBMITTED" && (
                  <button className="btn btn-ghost text-[11px]" onClick={() => void openAttemptResults(a.id)}>פירוט</button>
                )}
                <DeleteAttempt id={a.id} name={a.participant_name} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {!attempts.length && <div className="text-slate-400">אין עדיין ניסיונות במבחן זה.</div>}
    </div>
  );
}

function AdminResults() {
  return (
    <div className="space-y-2">
      <button
        className="btn btn-ghost text-[12px]"
        onClick={() => {
          closeResults();
          void refreshAttempts();
        }}
      >
        <ChevronLeft className="size-4 rotate-180" /> חזרה לרשימת החניכים
      </button>
      <ResultsView />
    </div>
  );
}
