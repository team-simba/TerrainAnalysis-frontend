import { useEffect, useRef, useState } from "react";

/**
 * Start-screen backdrop: a real NASA time-lapse from the International Space Station (night → sunrise → day),
 * served locally (public/media, public domain – see SOURCE.md). Shown flipped (Earth below, like a sunrise over
 * the horizon) and cropped so the station's structure is out of frame. Two players cross-fade at the loop
 * point so the day → night jump is soft. Decorative only.
 */

export const HOME_VIDEO_URL = "/media/iss-sunrise.webm";
const FADE_S = 2.2;
/** Still frame shown when the viewer prefers reduced motion (the sunrise). */
const STILL_AT_S = 9.5;

export function HomeVideo() {
  const a = useRef<HTMLVideoElement>(null);
  const b = useRef<HTMLVideoElement>(null);
  const [front, setFront] = useState<0 | 1>(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const players = [a.current, b.current];
    if (!players[0] || !players[1]) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce) {
      const v = players[0];
      const still = () => {
        v.currentTime = Math.min(STILL_AT_S, v.duration || STILL_AT_S);
      };
      v.addEventListener("loadedmetadata", still, { once: true });
      return;
    }
    let current = 0;
    let handing = false;
    const onTime = () => {
      const v = players[current]!;
      if (handing || !v.duration || v.currentTime < v.duration - FADE_S) return;
      handing = true;
      const next = players[1 - current]!;
      next.currentTime = 0;
      void next.play().catch(() => undefined);
      current = 1 - current;
      setFront(current as 0 | 1);
      window.setTimeout(() => {
        v.pause();
        handing = false;
      }, FADE_S * 1000);
    };
    players.forEach((p) => p!.addEventListener("timeupdate", onTime));
    void players[0].play().catch(() => undefined);
    return () => players.forEach((p) => p?.removeEventListener("timeupdate", onTime));
  }, []);

  if (failed) return null; // the static contour backdrop underneath stays visible
  return (
    <div className="absolute inset-0 overflow-hidden bg-black" aria-hidden="true" data-testid="home-video">
      {[a, b].map((ref, i) => (
        <video
          key={i}
          ref={ref}
          className="home-video absolute inset-x-0 bottom-0 h-[160%] w-full object-cover transition-opacity ease-in-out"
          style={{ opacity: front === i ? 1 : 0, transitionDuration: `${FADE_S}s`, objectPosition: "18% 50%" }}
          src={HOME_VIDEO_URL}
          muted
          playsInline
          preload="auto"
          disablePictureInPicture
          onError={() => setFailed(true)}
        />
      ))}
      {/* readability: darker top and centre, soft vignette */}
      <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(0,0,0,0.55)_0%,rgba(0,0,0,0.25)_45%,rgba(0,0,0,0.1)_70%,rgba(0,0,0,0.45)_100%)]" />
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_45%,rgba(0,0,0,0.55)_100%)]" />
      <div className="absolute bottom-3 start-4 text-[10px] tracking-wide text-white/35">צילום: NASA · תחנת החלל הבינלאומית</div>
    </div>
  );
}
