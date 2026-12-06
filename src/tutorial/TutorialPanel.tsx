import { useState } from "react";
import { CheckCircle2, ChevronLeft, ChevronRight, Circle, Target, Volume2, VolumeX } from "lucide-react";
import { LESSONS } from "./lessons";
import { goToLesson, useTutorial } from "./session";
import { useApp } from "../state/appStore";
import { playSuccess, setSoundOn, soundOn } from "./sounds";

/** Side panel of tutorial mode: lesson list, the current lesson and its live-checked practice task. */
export function TutorialPanel() {
  const { index, done } = useTutorial();
  const lesson = LESSONS[index];
  const completed = LESSONS.filter((l) => done[l.id]).length;
  const ok = !!done[lesson.id];
  return (
    <div className="flex flex-col gap-3 text-[13px]" data-testid="tutorial">
      <div className="flex items-center justify-between text-[12px] text-slate-400">
        <span>
          שיעור {index + 1} מתוך {LESSONS.length}
        </span>
        <span className="flex items-center gap-2">
          <span data-testid="tutorial-progress">
            {completed}/{LESSONS.length} תרגולים הושלמו
          </span>
          <SoundToggle />
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-white/[0.07]">
        <div className="h-1.5 rounded-full bg-[var(--color-accent)] transition-all" style={{ width: `${(completed / LESSONS.length) * 100}%` }} />
      </div>

      <article className="card space-y-3" aria-label={`שיעור: ${lesson.title}`}>
        <h3 className="text-[16px] font-semibold text-slate-50">{lesson.title}</h3>
        <p className="leading-relaxed text-slate-300">{lesson.intro}</p>
        <ol className="list-inside list-decimal space-y-1 text-slate-300">
          {lesson.steps.map((s) => (
            <li key={s}>{s}</li>
          ))}
        </ol>
        <div
          className={`flex items-start gap-2 rounded-xl p-3 ${ok ? "bg-emerald-500/12 text-emerald-200" : "bg-white/[0.05] text-slate-200"}`}
          data-testid="tutorial-task"
          role="status"
        >
          {ok ? <CheckCircle2 className="mt-0.5 size-4 shrink-0" /> : <Target className="mt-0.5 size-4 shrink-0" />}
          <span>
            <span className="font-semibold">תרגול: </span>
            {lesson.task}
            {ok && <span className="block text-[12px]">מצוין – הושלם!</span>}
          </span>
        </div>
        {!ok && (
          <button className="btn btn-primary w-full" onClick={() => lesson.go()} data-testid="tutorial-go">
            <Target className="size-4" /> לביצוע התרגול
          </button>
        )}
      </article>

      <div className="flex gap-1.5">
        <button className="btn btn-ghost" disabled={index === 0} onClick={() => goToLesson(index - 1)}>
          <ChevronRight className="size-4" /> הקודם
        </button>
        <button className={`btn flex-1 ${ok ? "btn-primary" : "btn-ghost"}`} disabled={index === LESSONS.length - 1} onClick={() => goToLesson(index + 1)}>
          {ok ? "לשיעור הבא" : "דילוג לשיעור הבא"} <ChevronLeft className="size-4" />
        </button>
      </div>

      <div className="section-title mt-1">כל השיעורים</div>
      <ol className="space-y-1" aria-label="שיעורים">
        {LESSONS.map((l, i) => (
          <li key={l.id}>
            <button
              className={`flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-start text-[12px] ${i === index ? "bg-white/[0.1] text-white" : "text-slate-300 hover:bg-white/[0.05]"}`}
              onClick={() => goToLesson(i)}
              aria-current={i === index ? "step" : undefined}
            >
              {done[l.id] ? <CheckCircle2 className="size-3.5 text-emerald-300" /> : <Circle className="size-3.5 text-slate-500" />}
              {i + 1}. {l.title}
            </button>
          </li>
        ))}
      </ol>
      <p className="text-[11px] text-slate-500">השרטוטים והשכבות שנוצרים בהדרכה הם לתרגול בלבד ונמחקים ביציאה למסך הבית; שינויי עיצוב בשכבות קיימות מוחזרים.</p>
    </div>
  );
}

/** While another tab is open during a lesson, the current task stays visible in a small glass strip on the map. */
export function TutorialTaskChip() {
  const mode = useApp((s) => s.mode);
  const panel = useApp((s) => s.panel);
  const setPanel = useApp((s) => s.setPanel);
  const { index, done } = useTutorial();
  if (mode !== "tutorial" || panel === "tutorial") return null;
  const lesson = LESSONS[index];
  const ok = !!done[lesson.id];
  return (
    <div
      // centred over the map, between the top bar and the side columns (which start below it: --top-ui in App)
      className="panel-clear pointer-events-auto absolute top-[64px] left-1/2 z-30 flex max-w-[min(560px,calc(100%-24px))] -translate-x-1/2 items-center gap-3 !rounded-full py-1.5 ps-4 pe-1.5 text-[12.5px]"
      role="status"
      data-testid="tutorial-chip"
    >
      {ok ? <CheckCircle2 className="size-4 shrink-0 text-emerald-300" /> : <Target className="size-4 shrink-0 text-white/80" />}
      <span className="min-w-0 truncate">
        <span className="font-semibold">{lesson.title}: </span>
        {ok ? "הושלם!" : lesson.task}
      </span>
      <button
        className="btn btn-ghost !h-8 shrink-0 px-3 text-[12px]"
        onClick={() => {
          setPanel("tutorial");
          if (ok && index < LESSONS.length - 1) goToLesson(index + 1);
        }}
      >
        {ok ? "לשיעור הבא" : "להדרכה"}
      </button>
    </div>
  );
}

/** Sounds on / off (remembered on this computer). Turning them on plays the success chime as a sample. */
function SoundToggle() {
  const [on, setOn] = useState(soundOn());
  return (
    <button
      className="icon-btn size-7"
      aria-label={on ? "השתקת צלילים" : "הפעלת צלילים"}
      title={on ? "השתקת צלילים" : "הפעלת צלילים"}
      aria-pressed={on}
      onClick={() => {
        setSoundOn(!on);
        setOn(!on);
        if (!on) playSuccess();
      }}
    >
      {on ? <Volume2 className="size-3.5" /> : <VolumeX className="size-3.5 text-slate-500" />}
    </button>
  );
}
