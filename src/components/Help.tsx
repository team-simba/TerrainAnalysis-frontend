import { useEffect, useRef, useState } from "react";
import { CircleHelp, Download, Film, Phone, Trash2, Upload, X } from "lucide-react";
import { api, ApiError, type HelpContent, type HelpFileKind } from "../api/client";
import { useApp } from "../state/appStore";

const mb = (n: number) => `${(n / (1 << 20)).toFixed(1)} MB`;
const errText = (e: unknown) => (e instanceof ApiError ? e.message : String(e));

/** "?" in the top-left corner of every screen: opens the help box (content written by the instructor). */
export function HelpButton() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        className="panel-clear pointer-events-auto fixed top-3 left-3 z-[70] grid size-11 place-items-center !rounded-full text-white/90 transition-transform hover:scale-105"
        aria-label="עזרה"
        title="עזרה ויצירת קשר"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        data-testid="help-button"
      >
        <CircleHelp className="size-5" />
      </button>
      {open && <HelpDialog onClose={() => setOpen(false)} />}
    </>
  );
}

function HelpDialog({ onClose }: { onClose: () => void }) {
  const [help, setHelp] = useState<HelpContent | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    api
      .getHelp()
      .then((h) => alive && setHelp(h))
      .catch((e) => alive && setError(errText(e)));
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      alive = false;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);
  const empty = help && !help.text && !help.contact && !help.presentation && !help.video;
  return (
    <div className="fixed inset-0 z-[80] grid place-items-center bg-black/55 p-4" onClick={onClose}>
      <section
        role="dialog"
        aria-modal="true"
        aria-label="עזרה"
        className="panel glass-strong animate-in flex max-h-[calc(100dvh-32px)] w-[min(560px,100%)] flex-col overflow-hidden !rounded-[28px]"
        onClick={(e) => e.stopPropagation()}
        data-testid="help-dialog"
      >
        <header className="flex items-center justify-between gap-2 px-5 pt-4 pb-3">
          <h2 className="flex items-center gap-2 text-[17px] font-semibold text-slate-50">
            <CircleHelp className="size-5 text-cyan-300" /> {help?.title || "עזרה"}
          </h2>
          <button className="icon-btn size-8" aria-label="סגירת העזרה" onClick={onClose} autoFocus>
            <X className="size-4" />
          </button>
        </header>
        <div className="space-y-4 overflow-y-auto px-5 pb-5 text-[13px] leading-relaxed text-slate-200">
          {error && <div className="text-rose-300" role="alert">{error}</div>}
          {!help && !error && <div className="text-slate-400">טוען…</div>}
          {empty && <p className="text-slate-400">עדיין לא הוזן תוכן לחלון העזרה. המדריך יכול להוסיף אותו במצב מדריך.</p>}
          {help?.text && <p className="whitespace-pre-wrap">{help.text}</p>}
          {help?.contact && (
            <div className="card space-y-1">
              <div className="label flex items-center gap-1.5">
                <Phone className="size-3.5" /> יצירת קשר
              </div>
              <p className="whitespace-pre-wrap text-slate-100">{help.contact}</p>
            </div>
          )}
          {help?.presentation && (
            <a className="btn btn-ghost w-full" href={api.helpFileUrl("presentation")} download={help.presentation.name}>
              <Download className="size-4" /> הורדת מצגת ההסבר ({mb(help.presentation.size)})
            </a>
          )}
          {help?.video && (
            <div className="space-y-1">
              <div className="label flex items-center gap-1.5">
                <Film className="size-3.5" /> סרטון הסבר
              </div>
              <video className="w-full rounded-xl bg-black" src={api.helpFileUrl("video")} controls preload="metadata" />
            </div>
          )}
        </div>
      </section>
    </div>
  );
}

/** Instructor: the help box's text, contact details, presentation and video. */
export function HelpEditor() {
  const notify = useApp((s) => s.notify);
  const [help, setHelp] = useState<HelpContent | null>(null);
  const [form, setForm] = useState({ title: "", text: "", contact: "" });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api
      .getHelp()
      .then((h) => {
        setHelp(h);
        setForm({ title: h.title, text: h.text, contact: h.contact });
      })
      .catch((e) => notify("error", errText(e)));
  }, [notify]);
  const run = async (fn: () => Promise<HelpContent>, done: string) => {
    setBusy(true);
    try {
      setHelp(await fn());
      notify("success", done);
    } catch (e) {
      notify("error", errText(e));
    } finally {
      setBusy(false);
    }
  };
  const changed = !!help && (form.title !== help.title || form.text !== help.text || form.contact !== help.contact);
  return (
    <details className="card" data-testid="help-editor">
      <summary className="cursor-pointer font-medium text-slate-200">חלון העזרה (?)</summary>
      {!help ? (
        <div className="mt-2 text-[12px] text-slate-400">טוען…</div>
      ) : (
        <form
          className="mt-2 space-y-2"
          onSubmit={(e) => {
            e.preventDefault();
            void run(() => api.adminPutHelp(form), "תוכן העזרה נשמר");
          }}
        >
          <p className="text-[12px] text-slate-400">מה שתכתבו כאן יוצג לכולם בלחיצה על "?" בפינה השמאלית העליונה של כל מסך.</p>
          <label className="block space-y-1">
            <span className="label block">כותרת</span>
            <input className="field w-full" value={form.title} placeholder="עזרה" onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </label>
          <label className="block space-y-1">
            <span className="label block">הסבר</span>
            <textarea className="field min-h-24 w-full" value={form.text} onChange={(e) => setForm({ ...form, text: e.target.value })} />
          </label>
          <label className="block space-y-1">
            <span className="label block">פרטי יצירת קשר</span>
            <textarea className="field min-h-16 w-full" value={form.contact} onChange={(e) => setForm({ ...form, contact: e.target.value })} />
          </label>
          <button className="btn btn-primary w-full" type="submit" disabled={busy || !changed}>
            שמירת הטקסט
          </button>
          <HelpFileRow kind="presentation" label="מצגת הסבר (PDF / PPTX)" accept=".pdf,.pptx,.ppt,.ppsx" help={help} busy={busy} run={run} />
          <HelpFileRow kind="video" label="סרטון הסבר (MP4 / WEBM)" accept="video/mp4,video/webm,video/ogg,.mp4,.m4v,.webm,.ogv" help={help} busy={busy} run={run} />
        </form>
      )}
    </details>
  );
}

function HelpFileRow({ kind, label, accept, help, busy, run }: {
  kind: HelpFileKind;
  label: string;
  accept: string;
  help: HelpContent;
  busy: boolean;
  run: (fn: () => Promise<HelpContent>, done: string) => Promise<void>;
}) {
  const input = useRef<HTMLInputElement>(null);
  const info = help[kind];
  return (
    <div className="space-y-1 rounded-lg border border-white/10 p-2">
      <div className="label">{label}</div>
      <div className="text-[12px] text-slate-300">{info ? `${info.name} · ${mb(info.size)}` : "לא הועלה קובץ"}</div>
      <div className="flex gap-1">
        <button type="button" className="btn btn-ghost flex-1 text-[12px]" disabled={busy} onClick={() => input.current?.click()}>
          <Upload className="size-3.5" /> {info ? "החלפה" : "העלאה"}
        </button>
        {info && (
          <button
            type="button"
            className="btn btn-ghost text-[12px]"
            disabled={busy}
            aria-label={`הסרת ${label}`}
            onClick={() => void run(() => api.adminDeleteHelpFile(kind), "הקובץ הוסר")}
          >
            <Trash2 className="size-3.5" />
          </button>
        )}
      </div>
      <input
        ref={input}
        type="file"
        accept={accept}
        className="hidden"
        aria-label={label}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) void run(() => api.adminUploadHelpFile(kind, f), "הקובץ הועלה");
        }}
      />
    </div>
  );
}
