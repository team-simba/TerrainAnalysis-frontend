// Mirrors backend/app/api/exercises.py and services/exercises/definitions.py

export type QuestionType =
  | "open_text"
  | "dropdown"
  | "select_point"
  | "point_on_line"
  | "draw_line"
  | "draw_polygon"
  | "classify_points"
  | "classify_line_points"
  | "numeric_measurement"
  | "draw_mixed"
  | "line_point_questions";

/** line_point_questions: the question asked on one point of the line. */
export interface PointQuestion {
  point_id: string;
  prompt: string;
  options: Option[];
}

export interface Option {
  id: string;
  label: string;
}

export interface QuestionConfig {
  options: Option[];
  point_feature_ids: string[];
  line_feature_id: string | null;
  line_point_ids: string[];
  allow_student_line_points: boolean;
  max_student_line_points: number | null;
  unit: "m" | "percent" | "degrees" | null;
  measurement_kind: string | null;
  target: { lon: number; lat: number; label?: string | null } | null;
  /** select_point / draw_line / draw_polygon / point_on_line: the answer may consist of several objects */
  multiple?: boolean;
  /** objects of the area shown with the question – the question asks about them */
  given_feature_ids?: string[];
  /** line_point_questions only */
  point_questions?: PointQuestion[];
}

export interface Question {
  id: string;
  key: string;
  position: number;
  type: QuestionType;
  title: string;
  prompt: string;
  instructions: string;
  config: QuestionConfig;
  points: number;
  /** Grading definition – only present in instructor (authoring) responses. */
  grading?: Record<string, unknown> | null;
}

export interface ExerciseVersion {
  id: string;
  exercise_id: string;
  version: number;
  name: string;
  description: string;
  dataset_id: string | null;
  dataset_version: string | null;
  reference_feature_ids: string[];
  initial_camera: Record<string, unknown> | null;
  /** trainees may use the measuring tool (false: no measuring tool at all in this exam) */
  allow_measure?: boolean;
  questions: Question[];
  created_at: string;
}

export interface IntroVideoInfo {
  name: string;
  content_type: string;
  size: number;
}

export interface Exercise {
  id: string;
  name: string;
  description: string;
  simulation_area_id: string;
  dataset_id: string | null;
  status: string;
  current_version: number;
  question_count: number;
  results_policy: "immediate" | "after_release";
  results_released: boolean;
  /** video shown to trainees at the start of the exam */
  intro_video?: IntroVideoInfo | null;
  /** trainees need the exam password to start / resume it */
  locked?: boolean;
  /** the exam password – instructor only (null for exams locked before it was kept) */
  access_password?: string | null;
  created_at: string;
  updated_at: string;
}

export type AnswerStatus = "DRAFT" | "CONFIRMED";

export interface Answer {
  id: string;
  question_id: string;
  question_key: string;
  status: AnswerStatus;
  value: AnswerValue;
  feature_ids: string[];
  revision: number;
  updated_at: string;
}

export type AnswerValue = {
  text?: string;
  option_id?: string;
  feature_id?: string;
  /** answer made of several objects (question config "multiple", draw_mixed) */
  feature_ids?: string[];
  /** line_point_questions: chosen option per point */
  answers?: Record<string, string>;
  classifications?: Record<string, string>;
  value?: number;
  unit?: string;
  source?: Record<string, unknown>;
};

export interface AttemptSummary {
  id: string;
  exercise_id: string;
  exercise_version_id: string;
  version: number;
  participant_name: string;
  participant_number: string;
  status: "IN_PROGRESS" | "SUBMITTED";
  answered: number;
  confirmed: number;
  question_count: number;
  started_at: string;
  updated_at: string;
  submitted_at: string | null;
}

export interface Attempt extends AttemptSummary {
  exercise_version: ExerciseVersion;
  answers: Answer[];
  /** the open attempt of the same personal number was continued */
  resumed?: boolean;
}

export const QUESTION_TYPE_LABEL: Record<QuestionType, string> = {
  open_text: "תשובה פתוחה",
  dropdown: "שאלה אמריקאית",
  select_point: "סימון נקודה",
  point_on_line: "סימון נקודה על קו",
  draw_line: "שרטוט קו",
  draw_polygon: "שרטוט פוליגון",
  classify_points: "סיווג נקודות",
  classify_line_points: "סיווג נקודות על קו",
  numeric_measurement: "תשובה מספרית (מדידה)",
  draw_mixed: "שרטוט משולב",
  line_point_questions: "שאלה על כל נקודה בקו",
};

/** One-line explanation of each question type (question-type picker). */
export const QUESTION_TYPE_HINT: Record<QuestionType, string> = {
  dropdown: "בחירת תשובה מרשימה",
  open_text: "תשובה במילים",
  select_point: "סימון נקודה (או כמה) במפה",
  point_on_line: "סימון נקודה על קו נתון",
  draw_line: "שרטוט קו (או כמה) במפה",
  draw_polygon: "שרטוט שטח (או כמה) במפה",
  classify_points: "בחירת קטגוריה לכל נקודה",
  classify_line_points: "קטגוריה לכל נקודה על קו",
  line_point_questions: "שאלה ותשובות לכל נקודה בקו",
  draw_mixed: "נקודות, קווים ופוליגונים יחד",
  numeric_measurement: "ערך מספרי ממדידה",
};

export const UNIT_LABEL: Record<string, string> = { m: "מטר", percent: "אחוז", degrees: "מעלות" };

export type ResultStatus = "CORRECT" | "PARTIAL" | "INCORRECT" | "PENDING_MANUAL" | "UNANSWERED" | "NOT_GRADABLE" | "REVIEWED";

export interface QuestionResult {
  question_id: string;
  key: string;
  position: number;
  title: string;
  type: QuestionType;
  status: ResultStatus;
  score: number;
  max_score: number;
  method: string;
  message: string;
  details: Record<string, unknown>;
  auto_status: ResultStatus;
  review: { score: number; comment: string; reviewer: string; at: string } | null;
  answer_status: AnswerStatus | null;
  answer_value: AnswerValue | null;
  reference: { grading: Record<string, unknown>; resolved: Record<string, unknown> };
}

export interface Results {
  attempt: AttemptSummary;
  /** False: submitted, but the instructor has not released the results to trainees yet. */
  results_visible: boolean;
  score: number | null;
  max_score: number | null;
  grading_status: "COMPLETE" | "PENDING_REVIEW" | "HIDDEN";
  engine_version: string;
  graded_at: string;
  dataset: { id?: string | null; version?: string | null };
  questions: QuestionResult[];
}

export interface VerifyResult {
  reproducible: boolean;
  engine_version_at_submission: string;
  engine_version_now: string;
  different_question_ids: string[];
}

export const RESULT_LABEL: Record<ResultStatus, [string, string]> = {
  CORRECT: ["נכון", "bg-emerald-400/15 text-emerald-200"],
  PARTIAL: ["נכון חלקית", "bg-sky-400/15 text-sky-200"],
  INCORRECT: ["שגוי", "bg-rose-400/15 text-rose-200"],
  PENDING_MANUAL: ["ממתין לבדיקה ידנית", "bg-amber-400/15 text-amber-200"],
  UNANSWERED: ["לא נענה", "bg-slate-700 text-slate-200"],
  NOT_GRADABLE: ["לא ניתן לבדיקה אוטומטית", "bg-slate-600 text-slate-100"],
  REVIEWED: ["נבדק ידנית", "bg-sky-400/15 text-sky-200"],
};
