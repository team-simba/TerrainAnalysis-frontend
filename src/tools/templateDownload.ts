/** Download the example import workbook, verifying it really is an XLSX (never save a web page as "Excel"). */
import { importTemplateUrl } from "../api/client";

const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
export const TEMPLATE_FILE_NAME = "דוגמה_ייבוא_אזור_סימולציה.xlsx";

/** True if the bytes are a ZIP container (XLSX) and the server declared a spreadsheet. */
export function isXlsxResponse(contentType: string | null, head: Uint8Array): boolean {
  return !!contentType?.startsWith(XLSX_TYPE) && head.length >= 2 && head[0] === 0x50 && head[1] === 0x4b;
}

export async function downloadImportTemplate(areaId?: string | null): Promise<void> {
  let res: Response;
  try {
    res = await fetch(importTemplateUrl(areaId));
  } catch {
    throw new Error("השרת המקומי אינו זמין – לא ניתן להוריד את קובץ הדוגמה");
  }
  const buf = new Uint8Array(await res.arrayBuffer());
  if (!res.ok || !isXlsxResponse(res.headers.get("content-type"), buf.subarray(0, 4))) {
    throw new Error(
      "השרת המקומי לא החזיר קובץ Excel – כנראה שהוא פועל בגרסה ישנה. סגרו את האפליקציה והפעילו אותה מחדש, ואז נסו שוב.",
    );
  }
  const url = URL.createObjectURL(new Blob([buf], { type: XLSX_TYPE }));
  try {
    const a = document.createElement("a");
    a.href = url;
    a.download = TEMPLATE_FILE_NAME;
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
}
