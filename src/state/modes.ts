/**
 * Mode transitions: start screen → free analysis / exam (trainee) / admin (instructor).
 * No React here – components call these functions.
 */
import { api, ApiError, setAdminToken } from "../api/client";
import type { Exercise } from "../exercises/types";
import { leaveAttempt, showAttempt, useExercise } from "../exercises/session";
import { stopTool } from "../tools/drawing/interaction";
import { useApp } from "./appStore";

const msg = (e: unknown) => (e instanceof ApiError ? e.message : String(e));

/** Back to the start screen. Ends the instructor session (the next user must log in again). */
export async function goHome(): Promise<void> {
  stopTool();
  leaveAttempt({ keepStored: true });
  useExercise.setState({ results: null, verify: null });
  const wasAdmin = useApp.getState().mode === "admin";
  if (useApp.getState().mode === "tutorial") {
    const { endTutorial } = await import("../tutorial/session");
    await endTutorial();
  }
  useApp.setState({ referenceOverlay: null, examVisibleIds: null, activeAttemptId: null, drawContext: null });
  useApp.getState().setMode("home");
  if (wasAdmin) {
    const { resetAdmin } = await import("../admin/adminStore");
    resetAdmin();
    await logoutAdmin();
  }
}

export function enterFree() {
  useApp.getState().setMode("free");
}

export async function enterTutorial() {
  const { startTutorial } = await import("../tutorial/session");
  startTutorial();
}

async function ensureArea(areaId: string) {
  const st = useApp.getState();
  if (st.activeArea?.id !== areaId) await st.activateArea(areaId);
}

/** Trainee enters an exam. The personal number identifies them: an open attempt of that number is continued (the
 *  server returns it), otherwise a new one starts. A locked exam needs its password. */
export async function enterExam(exam: Exercise, name: string, number: string, password?: string): Promise<string | null> {
  const n = name.trim();
  const id = number.trim();
  if (!n || !id) return "יש להזין שם ומספר אישי";
  try {
    // the server checks the password / personal number first – only an accepted entry leaves the start screen
    const at = await api.startAttempt(exam.id, n, id, password);
    await ensureArea(exam.simulation_area_id);
    useApp.getState().setMode("exam");
    showAttempt(at);
    if (!at.resumed && exam.intro_video) useExercise.setState({ introVideoFor: exam.id });
    if (at.resumed) useApp.getState().notify("info", "נמצא מבחן פתוח עם המספר האישי שלך – ממשיכים מאותה נקודה");
    return null;
  } catch (e) {
    return msg(e);
  }
}

// --- instructor session -------------------------------------------------------------------------

export async function adminStatus(): Promise<{ configured: boolean }> {
  return api.adminStatus();
}

export async function adminSignIn(password: string, firstTime: boolean): Promise<string | null> {
  try {
    const { token } = firstTime ? await api.adminSetup(password) : await api.adminLogin(password);
    setAdminToken(token);
    useApp.getState().setMode("admin");
    // drafts are only listed for the instructor: reload the area's exams with the token
    const area = useApp.getState().activeArea;
    if (area) await reloadExams(area.id);
    return null;
  } catch (e) {
    return msg(e);
  }
}

export async function logoutAdmin(): Promise<void> {
  try {
    await api.adminLogout();
  } catch {
    /* already logged out */
  }
  setAdminToken(null);
}

async function reloadExams(areaId: string) {
  const { loadForArea } = await import("../exercises/session");
  await loadForArea(areaId);
}
