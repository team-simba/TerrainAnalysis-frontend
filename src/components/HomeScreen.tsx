import { useEffect, useState } from "react";
import { BookOpen, ClipboardCheck, Compass, KeyRound, Lock, type LucideIcon } from "lucide-react";
import { api, ApiError } from "../api/client";
import type { Exercise } from "../exercises/types";
import { selectAreasLocked, useApp } from "../state/appStore";
import { HomeBackground } from "./HomeBackground";
import { HomeVideo } from "./HomeVideo";
import { trackSheen } from "./LiquidGlass";
import { LogoMark } from "./Logo";
import { adminSignIn, adminStatus, enterExam, enterFree, enterTutorial } from "../state/modes";

type Choice = "exam" | "admin" | "credits" | null;

/** Credits shown from the home screen. */
const CREDITS: { name: string; role: string }[] = [
  { name: "נועם עמרם", role: "מפתח" },
  { name: "יואל הורוביץ", role: "מומחה תוכן" },
];

/** Start screen: free terrain analysis / exam (trainee) / admin (instructor). */
export function HomeScreen() {
  const area = useApp((s) => s.activeArea);
  const backend = useApp((s) => s.backend);
  const [choice, setChoice] = useState<Choice>(null);
  const ready = backend === "ok";
  return (
    <div
      className="pointer-events-auto absolute inset-0 z-40 grid place-items-center overflow-y-auto p-4"
      data-testid="home-screen"
    >
      <HomeBackground />
      <HomeVideo />
      <div className="relative w-[min(1040px,100%)] space-y-9 max-sm:space-y-6">
        <header className="space-y-4 text-center">
          <LogoMark size={116} className="mx-auto drop-shadow-[0_10px_34px_rgba(0,0,0,0.6)]" />
          <div>
            <h1 className="text-[46px] max-sm:text-[38px] leading-none font-extralight tracking-tight text-white drop-shadow-[0_2px_18px_rgba(0,0,0,0.6)]">חדר ניתוח</h1>
            <p className="mt-3 text-[12px] font-medium tracking-[0.32em] text-white/65">סימולטור הדרכה לניתוח שטח</p>
          </div>
          {backend === "connecting" ? (
            <p className="text-[14px] text-white/65">מתחבר לשרת המקומי…</p>
          ) : (
            <AreaPicker />
          )}
        </header>

        <div className="mx-auto grid max-w-[1000px] gap-4 max-sm:gap-3 sm:grid-cols-2 lg:grid-cols-4" role="group" aria-label="בחירת מצב עבודה">
          <ModeCard
            icon={BookOpen}
            title="הדרכה"
            text="הסבר ותרגול קצר על כל אחד מכלי המערכת."
            disabled={!ready || !area}
            onClick={() => void enterTutorial()}
          />
          <ModeCard
            icon={Compass}
            title="ניתוח שטח חופשי"
            text="סיור, מדידות, שרטוט וייבוא נתונים על מפת השטח."
            disabled={!ready}
            onClick={enterFree}
          />
          <ModeCard
            icon={ClipboardCheck}
            title="כניסה למבחן"
            text="מענה על שאלות המבחן על גבי המפה. נדרשים שם ומספר אישי."
            active={choice === "exam"}
            disabled={!ready || !area}
            onClick={() => setChoice(choice === "exam" ? null : "exam")}
          />
          <ModeCard
            icon={KeyRound}
            title="מצב מדריך"
            text="יצירת מבחנים, שאלות ותשובות, כיול בדיקה וצפייה בתוצאות."
            active={choice === "admin"}
            disabled={!ready}
            onClick={() => setChoice(choice === "admin" ? null : "admin")}
          />
        </div>

        <div className="text-center">
          <button
            className="rounded-full px-4 py-1.5 text-[12px] font-medium text-white/60 transition-colors hover:bg-white/10 hover:text-white"
            onClick={() => setChoice("credits")}
          >
            קרדיטים
          </button>
        </div>
      </div>
      {choice === "credits" && (
        <EntryDialog onClose={() => setChoice(null)}>
          <Credits onClose={() => setChoice(null)} />
        </EntryDialog>
      )}
      {(choice === "exam" || choice === "admin") && (choice === "admin" || area) && (
        <EntryDialog onClose={() => setChoice(null)}>
          {choice === "exam" && area ? <ExamEntry areaId={area.id} /> : <AdminEntry />}
        </EntryDialog>
      )}
    </div>
  );
}

function Credits({ onClose }: { onClose: () => void }) {
  return (
    <section className="lg animate-in mx-auto w-[min(420px,100%)] space-y-5 p-7 text-center" data-testid="credits" aria-label="קרדיטים">
      <div className="space-y-1">
        <LogoMark size={64} className="mx-auto" />
        <h2 className="text-[22px] font-extralight text-white">חדר ניתוח</h2>
        <p className="text-[11px] tracking-[0.25em] text-white/55">קרדיטים</p>
      </div>
      <ul className="space-y-3">
        {CREDITS.map((c) => (
          <li key={c.name} className="card !py-3">
            <div className="text-[16px] font-semibold text-slate-50">{c.name}</div>
            <div className="text-[12px] text-slate-400">{c.role}</div>
          </li>
        ))}
      </ul>
      <button className="btn btn-ghost w-full" onClick={onClose}>
        סגירה
      </button>
    </section>
  );
}

/** Exam / instructor sign-in as a centred dialog: always inside the window (scrolls inside when the window is short). */
function EntryDialog({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center bg-black/45 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div className="max-h-[calc(100dvh-32px)] w-[min(560px,100%)] overflow-y-auto rounded-[28px]">{children}</div>
    </div>
  );
}

/** The area all three modes work on (the last opened one by default). */
function AreaPicker() {
  const areas = useApp((s) => s.areas);
  const area = useApp((s) => s.activeArea);
  const notify = useApp((s) => s.notify);
  const locked = useApp(selectAreasLocked);
  if (locked && area) return null; // one fixed area: nothing to choose or show
  if (!areas.length) return <p className="text-[14px] text-white/65">אין עדיין אזור סימולציה – ייבאו קובץ Excel בניתוח שטח חופשי.</p>;
  return (
    <label className="lg lg-pill mx-auto flex w-fit items-center gap-3 !rounded-full py-1.5 ps-5 pe-1.5 text-[13px] text-white/75">
      <span>אזור</span>
      <select
        className="lg-field max-w-[420px] !rounded-full !py-1.5 text-[13px]"
        aria-label="אזור העבודה"
        value={area?.id ?? ""}
        onChange={(e) =>
          useApp
            .getState()
            .activateArea(e.target.value, { clean: true })
            .catch((err) => notify("error", String(err?.message ?? err)))
        }
      >
        {!area && <option value="">בחרו אזור…</option>}
        {areas.map((a) => (
          <option key={a.id} value={a.id}>
            {a.name}
          </option>
        ))}
      </select>
    </label>
  );
}

function ModeCard({ icon: Icon, title, text, active, disabled, onClick }: {
  icon: LucideIcon;
  title: string;
  text: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      className="lg lg-refract lg-button flex flex-col items-center gap-3 !rounded-[34px] px-5 pt-7 pb-6 text-center max-sm:grid max-sm:grid-cols-[auto_1fr] max-sm:gap-x-4 max-sm:gap-y-0.5 max-sm:!rounded-[26px] max-sm:py-4 max-sm:text-start"
      aria-pressed={active ?? undefined}
      disabled={disabled}
      onClick={onClick}
      onPointerMove={trackSheen}
    >
      <span className="lg-chip size-[60px] text-white max-sm:row-span-2 max-sm:size-12" data-glass>
        <Icon className="size-[26px]" strokeWidth={1.6} />
      </span>
      <span className="mt-1 text-[17px] font-medium text-white max-sm:mt-0 max-sm:self-end max-sm:text-[16px]">{title}</span>
      <span className="text-[12.5px] leading-relaxed text-white/65 max-sm:self-start">{text}</span>
    </button>
  );
}

function ExamEntry({ areaId }: { areaId: string }) {
  const [exams, setExams] = useState<Exercise[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [examId, setExamId] = useState<string>("");
  const [name, setName] = useState("");
  const [number, setNumber] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let alive = true;
    api
      .listExercises(areaId)
      .then((list) => {
        if (!alive) return;
        const published = list.filter((e) => e.status === "PUBLISHED");
        setExams(published);
        if (published.length === 1) setExamId(published[0].id);
      })
      .catch((e) => alive && setError(e instanceof ApiError ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, [areaId]);
  const exam = exams?.find((e) => e.id === examId) ?? null;
  const can = !!exam && name.trim() && number.trim() && (!exam.locked || password) && !busy;
  return (
    <form
      className="lg animate-in mx-auto w-full space-y-4 p-7"
      data-testid="exam-entry"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!can || !exam) return;
        setBusy(true);
        setError(null);
        const problem = await enterExam(exam, name, number, exam.locked ? password : undefined);
        setBusy(false);
        if (problem) setError(problem);
      }}
    >
      <h2 className="text-[17px] font-semibold text-white">כניסה למבחן</h2>
      {error && <div className="text-[13px] text-rose-300" role="alert">{error}</div>}
      {exams === null && !error && <div className="text-[13px] text-white/65">טוען מבחנים…</div>}
      {exams?.length === 0 && <div className="text-[13px] text-white/65">אין מבחנים פתוחים לאזור זה. פנו למדריך.</div>}
      {!!exams?.length && (
        <fieldset className="space-y-2">
          <legend className="label mb-1">מבחן</legend>
          {exams.map((e) => (
            <label key={e.id} className={`flex cursor-pointer items-start gap-3 rounded-xl p-3 ${examId === e.id ? "bg-[var(--color-accent)]/12 ring-1 ring-[var(--color-accent)]/40" : "bg-white/[0.06]"}`}>
              <input type="radio" name="exam" className="mt-1" checked={examId === e.id} onChange={() => setExamId(e.id)} />
              <span>
                <span className="flex items-center gap-1.5 font-medium text-white">
                  {e.name}
                  {e.locked && <Lock className="size-3.5 text-white/70" aria-label="מבחן נעול בסיסמה" />}
                </span>
                <span className="block text-[12px] text-white/65">
                  {e.question_count} שאלות{e.description ? ` · ${e.description}` : ""}
                </span>
              </span>
            </label>
          ))}
        </fieldset>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="space-y-1">
          <span className="label block">שם מלא</span>
          <input className="lg-field w-full" value={name} onChange={(e) => setName(e.target.value)} aria-label="שם מלא" autoComplete="off" />
        </label>
        <label className="space-y-1">
          <span className="label block">מספר אישי</span>
          <input className="lg-field ltr w-full" value={number} onChange={(e) => setNumber(e.target.value)} aria-label="מספר אישי" inputMode="numeric" autoComplete="off" />
        </label>
      </div>
      {exam?.locked && (
        <label className="block space-y-1">
          <span className="label block">סיסמת המבחן</span>
          <input
            className="lg-field ltr w-full"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            aria-label="סיסמת המבחן"
            autoComplete="off"
          />
          <span className="block text-[11px] text-white/50">המבחן נעול. את הסיסמה מקבלים מהמדריך.</span>
        </label>
      )}
      <button className="lg-primary h-11 w-full" type="submit" disabled={!can}>
        {busy ? "נכנס…" : "התחלת המבחן"}
      </button>
      <p className="text-[12px] text-white/50">כבר התחלתם את המבחן? הזינו את אותו מספר אישי – תמשיכו מאותה נקודה.</p>
    </form>
  );
}

function AdminEntry() {
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    adminStatus()
      .then((s) => setConfigured(s.configured))
      .catch((e) => setError(e instanceof ApiError ? e.message : String(e)));
  }, []);
  if (configured === null) return <div className="lg p-7 text-center text-[13px] text-white/65">{error ?? "…"}</div>;
  const firstTime = !configured;
  const mismatch = firstTime && again !== "" && again !== password;
  return (
    <form
      className="lg animate-in mx-auto w-[min(420px,100%)] space-y-4 p-7"
      data-testid="admin-entry"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!password || (firstTime && password !== again)) return;
        setBusy(true);
        setError(await adminSignIn(password, firstTime));
        setBusy(false);
      }}
    >
      <h2 className="flex items-center gap-2 text-[17px] font-semibold text-white">
        <Lock className="size-4 text-cyan-300" />
        {firstTime ? "הגדרת סיסמת מדריך" : "כניסת מדריך"}
      </h2>
      {firstTime && <p className="text-[12px] text-white/65">זו הכניסה הראשונה – בחרו סיסמה (לפחות 4 תווים). היא תידרש בכל כניסה למצב מדריך.</p>}
      <label className="block space-y-1">
        <span className="label block">סיסמה</span>
        <input className="lg-field w-full" type="password" value={password} onChange={(e) => setPassword(e.target.value)} aria-label="סיסמת מדריך" autoFocus />
      </label>
      {firstTime && (
        <label className="block space-y-1">
          <span className="label block">אימות סיסמה</span>
          <input className="lg-field w-full" type="password" value={again} onChange={(e) => setAgain(e.target.value)} aria-label="אימות סיסמה" />
        </label>
      )}
      {mismatch && <div className="text-[12px] text-amber-300">הסיסמאות אינן זהות</div>}
      {error && <div className="text-[13px] text-rose-300" role="alert">{error}</div>}
      <button className="lg-primary h-11 w-full" type="submit" disabled={busy || !password || (firstTime && password !== again)}>
        {firstTime ? "שמירה וכניסה" : "כניסה"}
      </button>
      <p className="text-[11px] text-white/50">הסיסמה מונעת כניסה מקרית של חניכים למצב המדריך במחשב זה; היא אינה הגנת אבטחה מפני גישה למחשב.</p>
    </form>
  );
}
