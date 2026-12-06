import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Attempt, Question } from "./types";

const putAnswer = vi.fn();
const getAttempt = vi.fn();
const submitAttempt = vi.fn();

vi.mock("../api/client", async () => {
  const actual = await vi.importActual<typeof import("../api/client")>("../api/client");
  return {
    ...actual,
    api: {
      ...actual.api,
      putAnswer: (...a: unknown[]) => putAnswer(...a),
      getAttempt: (...a: unknown[]) => getAttempt(...a),
      submitAttempt: (...a: unknown[]) => submitAttempt(...a),
      listAttempts: async () => [],
    },
  };
});

const { ApiError } = await import("../api/client");
const session = await import("./session");
const { featureEvents } = await import("../tools/drawing/instance");
const { useApp } = await import("../state/appStore");

const q = (key: string, type: Question["type"], extra: Partial<Question["config"]> = {}): Question => ({
  id: `id_${key}`,
  key,
  position: 0,
  type,
  title: key,
  prompt: "p",
  instructions: "",
  points: 1,
  config: {
    options: [
      { id: "a", label: "A" },
      { id: "b", label: "B" },
    ],
    point_feature_ids: [],
    line_feature_id: null,
    line_point_ids: [],
    allow_student_line_points: false,
    max_student_line_points: null,
    unit: null,
    measurement_kind: null,
    target: null,
    ...extra,
  },
});

const QUESTIONS = [q("t", "open_text"), q("pt", "select_point"), q("c", "classify_points", { point_feature_ids: ["p1", "p2"] })];

function attempt(): Attempt {
  return {
    id: "att1",
    exercise_id: "ex1",
    exercise_version_id: "v1",
    version: 1,
    participant_name: "נבחן",
    participant_number: "",
    status: "IN_PROGRESS",
    answered: 0,
    confirmed: 0,
    question_count: 3,
    started_at: "",
    updated_at: "",
    submitted_at: null,
    answers: [],
    exercise_version: {
      id: "v1",
      exercise_id: "ex1",
      version: 1,
      name: "ex",
      description: "",
      dataset_id: null,
      dataset_version: null,
      reference_feature_ids: [],
      initial_camera: null,
      questions: QUESTIONS,
      created_at: "",
    },
  };
}

let rev = 0;
beforeEach(async () => {
  vi.useFakeTimers();
  rev = 0;
  putAnswer.mockReset().mockImplementation(async (_a, qid, value, status) => ({
    id: "ans",
    question_id: qid,
    question_key: "",
    status,
    value,
    feature_ids: [],
    revision: ++rev,
    updated_at: new Date().toISOString(),
  }));
  getAttempt.mockReset().mockResolvedValue(attempt());
  await session.resumeAttempt("att1");
});

afterEach(() => {
  session.leaveAttempt();
  vi.useRealTimers();
});

describe("exercise session", () => {
  it("opens an attempt with empty drafts and sets the visible attempt", () => {
    expect(session.useExercise.getState().attempt?.id).toBe("att1");
    expect(useApp.getState().activeAttemptId).toBe("att1");
    expect(session.progress()).toEqual({ total: 3, confirmed: 0, started: 0 });
  });

  it("debounces autosave into a single DRAFT request", async () => {
    session.setDraftValue("id_t", { text: "a" });
    session.setDraftValue("id_t", { text: "ab" });
    session.setDraftValue("id_t", { text: "abc" });
    expect(putAnswer).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(session.AUTOSAVE_MS + 10);
    expect(putAnswer).toHaveBeenCalledTimes(1);
    expect(putAnswer).toHaveBeenCalledWith("att1", "id_t", { text: "abc" }, "DRAFT", 0);
    const d = session.useExercise.getState().drafts["id_t"];
    expect(d.status).toBe("DRAFT");
    expect(d.dirty).toBe(false);
    expect(d.revision).toBe(1);
  });

  it("confirm flushes, locks, and reopen unlocks", async () => {
    session.setDraftValue("id_t", { text: "final" });
    expect(await session.confirm("id_t")).toBe(true);
    expect(putAnswer).toHaveBeenLastCalledWith("att1", "id_t", { text: "final" }, "CONFIRMED", 0);
    expect(session.isLocked("id_t")).toBe(true);
    session.setDraftValue("id_t", { text: "ignored" });
    expect(session.useExercise.getState().drafts["id_t"].value).toEqual({ text: "final" });
    await session.reopen("id_t");
    expect(session.useExercise.getState().drafts["id_t"].status).toBe("DRAFT");
    expect(session.progress().confirmed).toBe(0);
  });

  it("keeps the server's validation error and stays editable", async () => {
    putAnswer.mockRejectedValueOnce(new ApiError(422, "invalid_answer", "יש לסווג את כל הנקודות"));
    expect(await session.confirm("id_c")).toBe(false);
    const d = session.useExercise.getState().drafts["id_c"];
    expect(d.error).toBe("יש לסווג את כל הנקודות");
    expect(session.isLocked("id_c")).toBe(false);
  });

  it("navigation flushes the pending draft immediately", async () => {
    session.useExercise.setState({ index: 1 });
    session.setDraftValue("id_pt", { feature_id: "x" });
    session.goTo(0); // going back is always allowed
    await vi.advanceTimersByTimeAsync(0);
    expect(putAnswer).toHaveBeenCalledTimes(1);
    expect(session.useExercise.getState().index).toBe(0);
  });

  it("no moving ahead before the open question is confirmed", async () => {
    session.setDraftValue("id_t", { text: "x" });
    expect(session.canGoTo(1)).toBe(false);
    session.goTo(1);
    expect(session.useExercise.getState().index).toBe(0);
    expect(await session.confirm("id_t")).toBe(true);
    expect(session.canGoTo(1)).toBe(true);
    expect(session.canGoTo(2)).toBe(false); // question 2 is not confirmed yet
    session.goTo(1);
    expect(session.useExercise.getState().index).toBe(1);
  });

  it("confirming an answer moves on to the next question (failed confirmation stays)", async () => {
    putAnswer.mockRejectedValueOnce(new ApiError(422, "incomplete", "חסרה תשובה"));
    expect(await session.confirmAndNext("id_t")).toBe(false);
    expect(session.useExercise.getState().index).toBe(0);
    session.setDraftValue("id_t", { text: "x" });
    expect(await session.confirmAndNext("id_t")).toBe(true);
    expect(session.useExercise.getState().index).toBe(1);
  });

  it("a student feature drawn for the active question becomes its answer", async () => {
    session.useExercise.setState({ drawFor: "pt" });
    const feature = { id: "f1", role: "student_answer", properties: { attempt_id: "att1", question_key: "pt" } };
    featureEvents.forEach((l) => l({ type: "upsert", feature: feature as never, created: true }));
    expect(session.useExercise.getState().drafts["id_pt"].value).toEqual({ feature_id: "f1" });
    expect(session.useExercise.getState().drawFor).toBeNull(); // tool stopped after one point
    // deleting it (e.g. undo) clears the answer
    featureEvents.forEach((l) => l({ type: "remove", id: "f1" }));
    expect(session.useExercise.getState().drafts["id_pt"].value).toEqual({});
  });

  it("removing a classified point drops its classification", () => {
    session.setDraftValue("id_c", { classifications: { p1: "a", p2: "b" } });
    featureEvents.forEach((l) => l({ type: "remove", id: "p2" }));
    expect(session.useExercise.getState().drafts["id_c"].value).toEqual({ classifications: { p1: "a" } });
  });

  it("submit flushes pending drafts, then shows results and closes the attempt", async () => {
    session.setDraftValue("id_t", { text: "pending" });
    expect(session.unconfirmedQuestions()).toHaveLength(3);
    submitAttempt.mockResolvedValueOnce({ attempt: { id: "att1" }, score: 1, max_score: 3, questions: [] });
    expect(await session.submit(true)).toBe(true);
    expect(putAnswer).toHaveBeenCalledWith("att1", "id_t", { text: "pending" }, "DRAFT", 0); // flushed first
    expect(submitAttempt).toHaveBeenCalledWith("att1", true);
    const st = session.useExercise.getState();
    expect(st.attempt).toBeNull();
    expect(st.results?.score).toBe(1);
    expect(useApp.getState().activeAttemptId).toBe("att1"); // answer geometries stay visible with the results
  });

  it("a refused submission keeps the attempt open", async () => {
    submitAttempt.mockRejectedValueOnce(new ApiError(409, "unconfirmed_answers", "3 שאלות טרם אושרו"));
    expect(await session.submit(false)).toBe(false);
    expect(session.useExercise.getState().attempt?.id).toBe("att1");
    expect(session.useExercise.getState().results).toBeNull();
  });

  it("confirming while an autosave is in flight still ends CONFIRMED", async () => {
    let release: () => void = () => undefined;
    putAnswer.mockImplementationOnce(
      (_a, qid, value, status) =>
        new Promise((res) => {
          release = () => res({ id: "a", question_id: qid, question_key: "", status, value, feature_ids: [], revision: ++rev, updated_at: "" });
        }),
    );
    session.setDraftValue("id_t", { text: "x" });
    await vi.advanceTimersByTimeAsync(session.AUTOSAVE_MS + 5); // autosave starts and is pending
    expect(session.useExercise.getState().drafts["id_t"].saving).toBe(true);
    const done = session.confirm("id_t"); // user clicks during the save
    release();
    expect(await done).toBe(true);
    expect(putAnswer).toHaveBeenLastCalledWith("att1", "id_t", { text: "x" }, "CONFIRMED", 1);
    expect(session.useExercise.getState().drafts["id_t"].status).toBe("CONFIRMED");
  });
});
