/**
 * Tutorial sounds, synthesized with Web Audio (no audio files – fully offline): a soft tick when a lesson opens, a
 * bright two-note chime when a practice task is done, and a short rising fanfare when every lesson is complete.
 * Muting is a per-computer preference (localStorage).
 */

const KEY = "ta.tutorial.sound";
let ctx: AudioContext | null = null;

export function soundOn(): boolean {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

export function setSoundOn(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    /* storage unavailable: the choice lasts for this page only */
  }
}

function audio(): AudioContext | null {
  if (!soundOn()) return null;
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

/** One soft bell-like note: sine + a quiet octave, quick attack, smooth exponential decay. */
function note(ac: AudioContext, freq: number, at: number, dur: number, gain: number) {
  const out = ac.createGain();
  out.gain.setValueAtTime(0.0001, at);
  out.gain.exponentialRampToValueAtTime(gain, at + 0.012);
  out.gain.exponentialRampToValueAtTime(0.0001, at + dur);
  out.connect(ac.destination);
  for (const [mult, g] of [
    [1, 1],
    [2, 0.18],
  ] as const) {
    const osc = ac.createOscillator();
    const og = ac.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq * mult, at);
    og.gain.value = g;
    osc.connect(og).connect(out);
    osc.start(at);
    osc.stop(at + dur + 0.05);
  }
}

/** Lesson opened: a short, quiet tick. */
export function playLesson() {
  const ac = audio();
  if (!ac) return;
  note(ac, 880, ac.currentTime, 0.12, 0.05);
}

/** Practice task completed: a bright rising two-note chime (E6 → B6). */
export function playSuccess() {
  const ac = audio();
  if (!ac) return;
  const t = ac.currentTime;
  note(ac, 1318.5, t, 0.35, 0.12);
  note(ac, 1975.5, t + 0.11, 0.55, 0.11);
}

/** Every lesson completed: a short rising arpeggio (C5 E5 G5 C6). */
export function playAllDone() {
  const ac = audio();
  if (!ac) return;
  const t = ac.currentTime;
  [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => note(ac, f, t + i * 0.12, i === 3 ? 0.9 : 0.4, 0.12));
}
