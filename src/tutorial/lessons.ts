/**
 * Tutorial mode: one short lesson per tool – what it is for, how to use it (with the names the screen shows), and a
 * small practice task that is checked live against the app state (no React here). Practice drawings are marked
 * `properties.tutorial` and removed when the trainee leaves the tutorial, together with layers created meanwhile;
 * layer styles changed while practising are restored.
 */
import { useApp, type AppState } from "../state/appStore";
import { startTool } from "../tools/drawing/interaction";
import type { ToolKind } from "../tools/drawing/DrawingEngine";

/** State captured when a lesson opens, so a task checks what changed since then. */
export interface Baseline {
  height: number | null;
  lon: number | null;
  lat: number | null;
  points: number;
  lines: number;
  polygons: number;
  linePoints: number;
  layers: number;
  layerStyles: string;
  teleport: boolean;
  heights: number;
  /** layers that existed when the tutorial started, and how many objects were in layers created since */
  startLayerIds: string[];
  newLayerObjects: number;
}

export interface Lesson {
  id: string;
  title: string;
  /** what the tool is for */
  intro: string;
  /** how to use it */
  steps: string[];
  /** the practice task */
  task: string;
  /** what "לביצוע התרגול" opens: the tab / tool the task needs (the lesson itself never jumps away on its own) */
  go: () => void;
  done: (s: AppState, b: Baseline) => boolean;
}

/** Show the map (close the lesson panel); the task stays visible in the strip at the top. */
const toMap = () => useApp.getState().setPanel(null);
const toObjects = () => useApp.getState().setPanel("objects");
const toMeasure = () => {
  useApp.getState().setPanel("measure");
  useApp.getState().setTool("measure");
};
const toDraw = (tool: ToolKind) => () => {
  toMap();
  startTool(tool);
};

const practice = (s: AppState) => s.features.filter((f) => f.properties?.tutorial);
const ofType = (s: AppState, type: string) =>
  practice(s).filter((f) => f.geometry_type === type && f.properties?.kind !== "line_point").length;
const linePoints = (s: AppState) => practice(s).filter((f) => f.properties?.kind === "line_point").length;
const heights = (s: AppState) => s.measure.lines.reduce((n, l) => n + l.heights.filter((h) => h?.value != null).length, 0);
const styles = (s: AppState) => JSON.stringify(s.layers.map((l) => [l.id, l.style]));

/** Objects (practice drawings included) in layers created during the tutorial. */
const inNewLayers = (s: AppState, startLayerIds: string[]) =>
  s.features.filter((f) => {
    const id = f.properties?.layer_id;
    return typeof id === "string" && !startLayerIds.includes(id) && s.layers.some((l) => l.id === id);
  }).length;

export function baseline(s: AppState, startLayerIds: string[] = s.layers.map((l) => l.id)): Baseline {
  return {
    height: s.camera?.height ?? null,
    lon: s.camera?.lon ?? null,
    lat: s.camera?.lat ?? null,
    points: ofType(s, "Point"),
    lines: ofType(s, "LineString"),
    polygons: ofType(s, "Polygon"),
    linePoints: linePoints(s),
    layers: s.layers.length,
    layerStyles: styles(s),
    teleport: !!s.teleport,
    heights: heights(s),
    startLayerIds,
    newLayerObjects: inNewLayers(s, startLayerIds),
  };
}

export const LESSONS: Lesson[] = [
  {
    id: "navigate",
    title: "תנועה במפה",
    intro:
      "המפה מציגה את השטח האמיתי: תצלום לוויין על גבי תבליט הקרקע. מסביב לאזור מופיעה תמונה מטושטשת, שנועדה רק להתמצאות.",
    steps: [
      "כדי להזיז את המפה – גררו אותה עם הלחצן השמאלי של העכבר.",
      "כדי להתקרב או להתרחק – גללו בגלגלת. ההתקרבות היא לכיוון המקום שעליו מצביע העכבר.",
      "בפינה התחתונה יש כפתורים: + ו־− להתקרבות ולהתרחקות, המצפן מחזיר את הצפון למעלה (מקש N), וכפתור המסגרת מציג שוב את כל האזור (מקש H).",
    ],
    task: "התקרבו או הזיזו את המפה.",
    go: toMap,
    done: (s, b) => {
      const c = s.camera;
      if (!c || b.height === null || b.lon === null || b.lat === null) return false;
      return Math.abs(c.height - b.height) / Math.max(b.height, 1) > 0.15 || Math.hypot(c.lon - b.lon, c.lat - b.lat) > 0.003;
    },
  },
  {
    id: "3d",
    title: "מבט תלת-ממדי",
    intro: "בתלת-ממד רואים את התבליט – רכסים, עמקים ומדרונות – מכל זווית.",
    steps: [
      "לחצו על \"3D\" בפינה התחתונה כדי להטות את המבט. \"2D\" מחזיר למבט ישר מלמעלה.",
      "לחיצה על הגלגלת וגרירה – הטיה וסיבוב של המבט.",
      "החזקת הלחצן הימני וגרירה – הסתכלות לצדדים מאותו מקום.",
      "מקשי W A S D – תנועה קדימה, אחורה ולצדדים; E ו־Q – עלייה וירידה. החזקת Shift מאיצה.",
    ],
    task: "עברו למבט תלת-ממדי.",
    go: toMap,
    done: (s) => s.viewMode === "3D",
  },
  {
    id: "teleport",
    title: "מעבר לנקודה לפי נ\"צ",
    intro: "אפשר לקפוץ ישירות לכל נקודה בשטח לפי נקודת ציון (נ\"צ), ולהסתכל ממנה על הסביבה.",
    steps: [
      "בשורת החיפוש שבראש המסך בחרו את סוג הנ\"צ: WGS84 – קו רוחב וקו אורך (לדוגמה 32.62, 35.00), או UTM – אזור, מזרח וצפון (לדוגמה 36N 688500 3610500). אם לא כותבים אזור UTM, המערכת משתמשת באזור של השטח.",
      "הקלידו את הנ\"צ ולחצו Enter או על כפתור החיפוש.",
      "דרך נוספת: בחרו בסרגל הכלים \"בחירת יעד טלפורט\" ולחצו על המקום הרצוי במפה.",
    ],
    task: "עברו לנקודה כלשהי בתוך השטח.",
    go: toMap,
    done: (s, b) => !b.teleport && !!s.teleport,
  },
  {
    id: "elevation",
    title: "גובה בנקודה",
    intro: "כדי לדעת מה גובה הקרקע במקום מסוים, מספיקה לחיצה אחת עם כלי המדידה.",
    steps: [
      "בחרו \"מדידה\" בסרגל הכלים (סמל הסרגל).",
      "לחצו פעם אחת על המקום במפה שאת הגובה שלו רוצים לדעת.",
      "הגובה, במטרים מעל פני הים, מופיע בחלון \"מדידה\" ברשימת הנקודות – בצד שמאל של השורה, ליד הנ\"צ.",
      "כל לחיצה נוספת מוסיפה נקודה עם הגובה שלה.",
    ],
    task: "בדקו את הגובה של נקודה כלשהי.",
    go: toMeasure,
    done: (s, b) => heights(s) > b.heights,
  },
  {
    id: "measure",
    title: "מדידת מרחק ושיפוע",
    intro:
      "כדי למדוד מרחק מסמנים שתי נקודות או יותר עם כלי המדידה ומבקשים חישוב. המרחק נמדד לאורך פני הקרקע (כולל העליות והירידות), ומחושב גם השיפוע.",
    steps: [
      "בחרו \"מדידה\" בסרגל הכלים.",
      "לחצו על נקודת ההתחלה ואחר כך על נקודת הסיום. אפשר להוסיף נקודות ביניים – המרחק נמדד דרך כל הנקודות לפי הסדר.",
      "לחצו \"חישוב מרחקים ושיפוע\" (מתחת לרשימת הנקודות). המרחק מופיע ב\"מרחק בין הנקודות\" והשיפוע ב\"שיפוע ממוצע\", והקו במפה נצבע לפי השיפוע.",
      "למדידה נוספת שלא תתחבר לנקודות הקודמות – לחצו \"קו חדש\".",
      "נקודה במקום הלא נכון? \"ביטול\" (או Ctrl+Z) מבטל את הפעולה האחרונה במדידה.",
    ],
    task: "מדדו מרחק בין שתי נקודות לפחות.",
    go: toMeasure,
    done: (s) => s.measure.lines.some((l) => l.points.length >= 2 && l.results.length > 0),
  },
  {
    id: "point",
    title: "שרטוט נקודה",
    intro:
      "נקודה מסמנת מיקום – למשל תצפית, מעיין או מטרה. כל מה שמשרטטים נכנס לשכבה הפעילה (בהתחלה \"שכבה 1\"). השרטוטים בהדרכה הם לתרגול בלבד, והם נמחקים כשיוצאים ממנה.",
    steps: [
      "בחרו \"נקודה\" בסרגל הכלים.",
      "לחצו על המפה במקום הרצוי. אפשר גם להקליד רוחב ואורך בחלון הכלי וללחוץ \"הצבה\".",
    ],
    task: "שרטטו נקודה.",
    go: toDraw("Point"),
    done: (s, b) => ofType(s, "Point") > b.points,
  },
  {
    id: "polygon",
    title: "שרטוט פוליגון",
    intro: "פוליגון מסמן שטח סגור – למשל חורשה, מתחם או גזרה.",
    steps: [
      "בחרו \"פוליגון\" בסרגל הכלים.",
      "לחצו על המפה לפחות שלוש נקודות סביב השטח.",
      "לחצו \"סיום\" (או לחיצה כפולה, או Enter). אין צורך לחזור לנקודה הראשונה – הצורה נסגרת לבד.",
    ],
    task: "שרטטו פוליגון.",
    go: toDraw("Polygon"),
    done: (s, b) => ofType(s, "Polygon") > b.polygons,
  },
  {
    id: "line",
    title: "שרטוט קו",
    intro: "קו מסמן ציר – למשל דרך, ערוץ או קו רכס.",
    steps: [
      "בחרו \"קו\" בסרגל הכלים.",
      "לחצו על המפה כדי להוסיף נקודות לאורך הקו.",
      "לסיום לחצו \"סיום\" (או לחיצה כפולה, או Enter). \"הסרת קודקוד אחרון\" (או לחיצה ימנית, או Backspace) מבטלת את הנקודה האחרונה.",
    ],
    task: "שרטטו קו עם שתי נקודות לפחות.",
    go: toDraw("LineString"),
    done: (s, b) => ofType(s, "LineString") > b.lines,
  },
  {
    id: "line-point",
    title: "נקודה על קו",
    intro:
      "נקודה על קו מסמנת מקום מסוים לאורך קו קיים – למשל נקודות ציון לאורך ציר תנועה. גם אם לוחצים מעט ליד הקו, הנקודה תוצב עליו בדיוק.",
    steps: [
      "שרטטו קו, או בחרו קו קיים ברשימת \"אובייקטים\".",
      "בחרו \"נקודה על קו\" בסרגל הכלים (או, בפרטי הקו, \"הוספת נקודה על הקו\").",
      "לחצו על הקו או לידו. הנקודות ממוספרות לפי הסדר לאורך הקו.",
    ],
    task: "הוסיפו נקודה על קו.",
    go: toDraw("LinePoint"),
    done: (s, b) => linePoints(s) > b.linePoints,
  },
  {
    id: "edit",
    title: "עריכה ומחיקה",
    intro: "אפשר לשנות שם של כל אובייקט, לשנות את הצורה שלו או למחוק אותו.",
    steps: [
      "לחצו על אובייקט במפה או ברשימת האובייקטים. ייפתח כרטיס עם הפרטים שלו.",
      "בכרטיס בחרו: \"שינוי שם\", \"עריכת גאומטריה\" (גוררים את נקודות הצורה למקום חדש) או \"מחיקה\".",
      "טעיתם? \"ביטול\" בסרגל הכלים (או Ctrl+Z) מחזיר את הפעולה האחרונה.",
    ],
    task: "שנו שם של אובייקט, ערכו אותו או מחקו אותו.",
    go: toObjects,
    // the last action on the undo stack is a rename / geometry edit / delete
    done: (s) => /^(שינוי שם|עריכת גאומטריה|מחיקת)/.test(s.drawing?.undoLabel ?? ""),
  },
  {
    id: "layers",
    title: "שכבות",
    intro:
      "שכבות מקבצות אובייקטים לפי נושא – למשל דרכים, מקורות מים או תצפיות. לכל שכבה צבע וסגנון משלה, וכל האובייקטים שבה מוצגים כך במפה.",
    steps: [
      "בחלון \"אובייקטים\", בחלק \"שכבות\", הקלידו שם לשכבה חדשה ולחצו \"הוספה\". השכבה החדשה הופכת לשכבה הפעילה – כל מה שתשרטטו מעכשיו ייכנס אליה.",
      "לחצו על ריבוע הצבע שליד השכבה כדי לשנות צבע, מילוי, שקיפות וסוג קו.",
      "לחיצה על סמל העין מסתירה את השכבה או מציגה אותה שוב.",
    ],
    task: "צרו שכבה חדשה ושנו את העיצוב שלה.",
    go: toObjects,
    done: (s, b) => s.layers.length > b.layers && styles(s) !== b.layerStyles,
  },
  {
    id: "layer-objects",
    title: "הוספת אובייקטים לשכבה",
    intro: "אחרי שיצרתם שכבה, אפשר להכניס אליה אובייקטים – חדשים או קיימים.",
    steps: [
      "אובייקט חדש: בחלק \"שכבות\" לחצו על שם השכבה, כך שיופיע לידה \"פעילה\". כל מה שתשרטטו מעכשיו ייכנס אליה.",
      "אובייקט קיים: לחצו עליו, ובכרטיס הפרטים שלו בחרו את השכבה ברשימה \"שכבה\".",
      "ברשימת האובייקטים כל אובייקט מופיע תחת השכבה שלו, בצבע שלה.",
    ],
    task: "הכניסו אובייקט אחד לפחות לשכבה שיצרתם.",
    go: toObjects,
    done: (s, b) => inNewLayers(s, b.startLayerIds) > b.newLayerObjects,
  },
  {
    id: "multi",
    title: "בחירת כמה אובייקטים",
    intro: "אפשר לבחור כמה אובייקטים יחד ולבצע על כולם פעולה אחת – למשל להעביר אותם לשכבה שיצרתם.",
    steps: [
      "החזיקו Ctrl ולחצו על אובייקטים במפה או ברשימה. כל לחיצה מוסיפה אובייקט לבחירה, ולחיצה נוספת מוציאה אותו.",
      "בחלון שנפתח בחרו \"העברה לשכבה\" – לשכבה קיימת, או ל\"שכבה חדשה…\" שתיצרו באותו רגע. אפשר גם למחוק את כל הנבחרים.",
      "כל פעולה כזו נחשבת לפעולה אחת, ו\"ביטול\" (Ctrl+Z) מחזיר אותה.",
    ],
    task: "בחרו שני אובייקטים לפחות יחד.",
    go: toObjects,
    done: (s) => s.multiSelectedIds.length >= 2,
  },
];
