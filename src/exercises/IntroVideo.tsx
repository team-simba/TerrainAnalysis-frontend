import { useEffect, useRef, useState } from "react";
import { Film, Trash2, Upload } from "lucide-react";
import { api, ApiError } from "../api/client";
import { useApp } from "../state/appStore";
import { useExercise } from "./session";
import type { IntroVideoInfo } from "./types";

/** Full-screen intro video shown when a trainee starts an exam; the exam opens when it ends. */
export function IntroVideoOverlay() {
  const exerciseId = useExercise((s) => s.introVideoFor);
  const [done, setDone] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setDone(false);
    setFailed(false);
  }, [exerciseId]);
  if (!exerciseId) return null;
  const close = () => useExercise.setState({ introVideoFor: null });
  return (
    <div className="fixed inset-0 z-[60] grid place-items-center bg-black/85 p-4" role="dialog" aria-modal="true" aria-label="סרטון פתיחה" data-testid="intro-video">
      <div className="flex max-h-full w-[min(1100px,100%)] flex-col gap-3">
        <div className="text-[15px] font-semibold text-white">סרטון פתיחה למבחן</div>
        <video
          className="max-h-[calc(100dvh-140px)] w-full rounded-2xl bg-black"
          src={api.introVideoUrl(exerciseId)}
          controls
          autoPlay
          playsInline
          onEnded={() => setDone(true)}
          onError={() => setFailed(true)}
        />
        {failed && <div className="text-[13px] text-amber-300">לא ניתן להציג את הסרטון במחשב זה. אפשר להמשיך למבחן.</div>}
        <div className="flex items-center justify-between gap-3">
          <span className="text-[12px] text-white/60">{done || failed ? "" : "המבחן ייפתח בסיום הסרטון"}</span>
          <button className="lg-primary h-11 px-6" disabled={!done && !failed} onClick={close}>
            המשך למבחן
          </button>
        </div>
      </div>
    </div>
  );
}

/** Instructor: add / replace / remove the intro video of a saved exam. */
export function IntroVideoEditor({ exerciseId }: { exerciseId: string | null }) {
  const notify = useApp((s) => s.notify);
  const [info, setInfo] = useState<IntroVideoInfo | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (!exerciseId) return;
    let alive = true;
    api
      .getExercise(exerciseId)
      .then((e) => alive && setInfo(e.intro_video ?? null))
      .catch(() => alive && setInfo(null));
    return () => {
      alive = false;
    };
  }, [exerciseId]);
  const err = (e: unknown) => notify("error", e instanceof ApiError ? e.message : String(e));
  return (
    <fieldset className="space-y-2 rounded-lg border border-white/10 p-2" data-testid="intro-video-editor">
      <legend className="label flex items-center gap-1 px-1">
        <Film className="size-3.5" /> סרטון פתיחה (רשות)
      </legend>
      {!exerciseId ? (
        <div className="text-[12px] text-slate-400">ניתן להוסיף סרטון לאחר השמירה הראשונה של המבחן.</div>
      ) : info === undefined ? (
        <div className="text-[12px] text-slate-400">טוען…</div>
      ) : (
        <>
          <div className="text-[12px] text-slate-300">
            {info ? (
              <>
                {info.name} · {(info.size / (1 << 20)).toFixed(1)} MB – יוצג לחניך בתחילת המבחן
              </>
            ) : (
              "לא הוגדר סרטון. החניך יראה אותו מיד בכניסה למבחן, לפני השאלות."
            )}
          </div>
          <div className="flex gap-1">
            <button className="btn btn-ghost flex-1 text-[12px]" disabled={busy} onClick={() => input.current?.click()}>
              <Upload className="size-3.5" /> {busy ? "מעלה…" : info ? "החלפת הסרטון" : "הוספת סרטון"}
            </button>
            {info && (
              <button
                className="btn btn-ghost text-[12px]"
                disabled={busy}
                aria-label="הסרת סרטון הפתיחה"
                onClick={() => {
                  setBusy(true);
                  api
                    .deleteIntroVideo(exerciseId)
                    .then(() => setInfo(null))
                    .catch(err)
                    .finally(() => setBusy(false));
                }}
              >
                <Trash2 className="size-3.5" /> הסרה
              </button>
            )}
          </div>
          <input
            ref={input}
            type="file"
            accept="video/mp4,video/webm,video/ogg,.mp4,.m4v,.webm,.ogv,.ogg"
            className="hidden"
            aria-label="קובץ סרטון פתיחה"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (!file) return;
              setBusy(true);
              api
                .uploadIntroVideo(exerciseId, file)
                .then((v) => {
                  setInfo(v);
                  notify("success", "סרטון הפתיחה נשמר");
                })
                .catch(err)
                .finally(() => setBusy(false));
            }}
          />
        </>
      )}
    </fieldset>
  );
}
