import { useState } from "react";
import { api, ApiError } from "../api/client";
import { downloadImportTemplate } from "../tools/templateDownload";
import type { ImportOptions, Preview, UploadResult } from "../api/types";
import { useApp } from "../state/appStore";
import { CONTAINMENT_CLASS, CONTAINMENT_LABEL, GEOMETRY_LABEL, SEVERITY_CLASS } from "./labels";

const DEFAULT_BOUNDARY = "תיחום גדול לדוגמא";
const CRS_OPTIONS = [
  { id: "EPSG:4326", label: "WGS84 גאוגרפי (EPSG:4326) – x=אורך, y=רוחב" },
  { id: "EPSG:2039", label: "רשת ישראל החדשה ITM (EPSG:2039)" },
  { id: "EPSG:32636", label: "UTM 36N (EPSG:32636)" },
];

type Step = "file" | "mapping" | "preview";

export function ImportWizard() {
  const close = () => useApp.getState().setImportOpen(false);
  const reloadAreas = useApp((s) => s.reloadAreas);
  const activeAreaId = useApp((s) => s.activeArea?.id);
  const notify = useApp((s) => s.notify);
  const [step, setStep] = useState<Step>("file");
  const [upload, setUpload] = useState<UploadResult | null>(null);
  const [opts, setOpts] = useState<Omit<ImportOptions, "token">>({
    sheet: null,
    name_column: "B",
    geometry_column: "C",
    header_rows: null,
    source_crs: "EPSG:4326",
    crs_confirmed: false,
    boundary_name: DEFAULT_BOUNDARY,
  });
  const [buffer, setBuffer] = useState(2000);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const onFile = (file: File | undefined) =>
    file &&
    run(async () => {
      const u = await api.upload(file);
      setUpload(u);
      setOpts((o) => ({ ...o, sheet: u.sheets[0]?.name ?? null }));
      setStep("mapping");
    });

  const doPreview = () =>
    run(async () => {
      setPreview(await api.preview({ ...opts, token: upload!.token }));
      setStep("preview");
    });

  const doCommit = () =>
    run(async () => {
      const r = await api.commit({ ...opts, token: upload!.token, coverage_buffer_m: buffer });
      notify("success", `יובאו ${r.feature_count} אובייקטים לאזור "${r.simulation_area.name}"`);
      await reloadAreas(r.simulation_area.id);
      close();
    });

  const sheet = upload?.sheets.find((s) => s.name === opts.sheet);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60" role="dialog" aria-modal="true" aria-label="ייבוא Excel">
      <div className="panel glass-strong flex max-h-[92vh] w-[min(1100px,96vw)] flex-col overflow-hidden !rounded-[28px]">
        <header className="flex items-center justify-between border-b border-white/10 px-5 py-3">
          <h2 className="font-semibold">ייבוא אזור סימולציה ואובייקטים מ-Excel</h2>
          <button className="btn btn-ghost" onClick={close} aria-label="סגירה">
            ✕
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto p-4 text-sm">
          {error && (
            <div className="mb-3 rounded bg-rose-950 p-2 text-rose-200" role="alert">
              {error}
            </div>
          )}

          {step === "file" && (
            <div className="space-y-3">
              <p>בחרו קובץ XLSX. כברירת מחדל: עמודה B – שם האובייקט, עמודה C – גאומטריה בפורמט WKT.</p>
              <label className="flex cursor-pointer items-center gap-2">
                <span className="btn btn-ghost !min-h-8 shrink-0 px-3.5 text-[12px]">בחירת קובץ Excel</span>
                <input type="file" accept=".xlsx" className="sr-only" aria-label="קובץ Excel" disabled={busy} onChange={(e) => onFile(e.target.files?.[0])} />
              </label>
              <p className="text-[12px] text-slate-400">
                אין לכם קובץ במבנה הנכון?{" "}
                <button
                  type="button"
                  className="text-cyan-300 underline underline-offset-2"
                  onClick={() => downloadImportTemplate(activeAreaId).catch((e) => setError(String(e.message ?? e)))}
                >
                  הורדת קובץ Excel לדוגמה{activeAreaId ? " (על תיחום האזור הפתוח)" : ""}
                </button>
              </p>
            </div>
          )}

          {step === "mapping" && upload && (
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-3">
                <div className="text-xs text-slate-400">
                  קובץ: <span className="ltr">{upload.file_name}</span>
                </div>
                <Field label="גיליון">
                  <select className="field w-full" value={opts.sheet ?? ""} onChange={(e) => setOpts({ ...opts, sheet: e.target.value })}>
                    {upload.sheets.map((s) => (
                      <option key={s.name} value={s.name}>
                        {s.name} ({s.max_row} שורות)
                      </option>
                    ))}
                  </select>
                </Field>
                <div className="grid grid-cols-3 gap-2">
                  <Field label="עמודת שם">
                    <input className="field ltr w-full" value={opts.name_column} onChange={(e) => setOpts({ ...opts, name_column: e.target.value })} />
                  </Field>
                  <Field label="עמודת WKT">
                    <input className="field ltr w-full" value={opts.geometry_column} onChange={(e) => setOpts({ ...opts, geometry_column: e.target.value })} />
                  </Field>
                  <Field label="שורות כותרת (ריק = זיהוי)">
                    <input
                      className="field ltr w-full"
                      type="number"
                      min={0}
                      value={opts.header_rows ?? ""}
                      onChange={(e) => setOpts({ ...opts, header_rows: e.target.value === "" ? null : Number(e.target.value) })}
                    />
                  </Field>
                </div>
                <Field label="שם שורת תיחום אזור הסימולציה">
                  <input className="field w-full" value={opts.boundary_name ?? ""} onChange={(e) => setOpts({ ...opts, boundary_name: e.target.value })} />
                </Field>
                <Field label="מערכת קואורדינטות של קובץ המקור">
                  <select
                    className="field w-full"
                    value={opts.source_crs}
                    onChange={(e) => setOpts({ ...opts, source_crs: e.target.value, crs_confirmed: false })}
                  >
                    {CRS_OPTIONS.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.label}
                      </option>
                    ))}
                  </select>
                </Field>
                <label className="flex items-start gap-2 rounded border border-amber-700 bg-amber-950/40 p-2">
                  <input type="checkbox" checked={opts.crs_confirmed} onChange={(e) => setOpts({ ...opts, crs_confirmed: e.target.checked })} />
                  <span>
                    אני מאשר/ת שהקואורדינטות בקובץ מבוטאות ב-<span className="ltr">{opts.source_crs}</span>. המערכת אינה מנחשת מערכת קואורדינטות.
                  </span>
                </label>
                <Field label="מרווח כיסוי סביב התיחום (מטרים) – לתצוגת שטח בלבד">
                  <input className="field ltr w-32" type="number" min={0} max={50000} value={buffer} onChange={(e) => setBuffer(Number(e.target.value))} />
                </Field>
              </div>
              <div>
                <div className="label mb-1">תצוגה מקדימה של הגיליון</div>
                <div className="overflow-auto rounded border border-slate-700">
                  <table className="w-full text-xs">
                    <tbody>
                      {sheet?.sample.map((row, i) => (
                        <tr key={i} className="border-b border-slate-800">
                          <td className="px-1 text-slate-500">{i + 1}</td>
                          {row.map((c, j) => (
                            <td key={j} className="max-w-48 truncate px-1" dir="auto">
                              {c ?? ""}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {step === "preview" && preview && <PreviewView p={preview} />}
        </div>
        <footer className="flex items-center justify-between gap-2 border-t border-slate-700 px-4 py-2">
          <div className="text-xs text-slate-400">{busy && "מעבד…"}</div>
          <div className="flex gap-2">
            {step === "preview" && (
              <button className="btn btn-ghost" onClick={() => setStep("mapping")} disabled={busy}>
                חזרה להגדרות
              </button>
            )}
            {step === "mapping" && (
              <button className="btn btn-primary" onClick={doPreview} disabled={busy || !opts.crs_confirmed}>
                בדיקה ותצוגה מקדימה
              </button>
            )}
            {step === "preview" && (
              <button className="btn btn-primary" onClick={doCommit} disabled={busy || !preview?.can_commit}>
                אישור וייבוא
              </button>
            )}
          </div>
        </footer>
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="label block">{label}</span>
      {children}
    </label>
  );
}

function PreviewView({ p }: { p: Preview }) {
  const issues = [...p.file_issues, ...p.boundary_issues];
  return (
    <div className="space-y-3" data-testid="import-preview">
      <div className={`rounded p-2 ${p.can_commit ? "bg-emerald-950 text-emerald-200" : "bg-rose-950 text-rose-200"}`}>
        {p.can_commit
          ? `תיחום "${p.boundary_name}" תקין${p.boundary_converted_from_linestring ? " (קו סגור הומר לפוליגון)" : ""}. ניתן לייבא.`
          : `לא ניתן לייבא: תיחום "${p.boundary_name}" חסר או אינו תקין.`}
      </div>
      {issues.length > 0 && (
        <ul className="space-y-0.5 text-xs">
          {issues.map((i, k) => (
            <li key={k} className={SEVERITY_CLASS[i.severity]}>
              • {i.message}
            </li>
          ))}
        </ul>
      )}
      <div className="text-xs text-slate-300">
        {p.summary.total_rows} שורות · {p.summary.valid} תקינות · {p.summary.invalid} לא תקינות (יישמרו ויסומנו) · גיליון "{p.sheet}" · שורות
        כותרת: {p.header_rows}
      </div>
      <table className="w-full text-xs">
        <thead className="text-slate-400">
          <tr className="border-b border-slate-700 text-start">
            <th className="px-1 text-start">שורה</th>
            <th className="px-1 text-start">שם</th>
            <th className="px-1 text-start">סוג</th>
            <th className="px-1 text-start">קודקודים</th>
            <th className="px-1 text-start">סטטוס</th>
            <th className="px-1 text-start">הערות</th>
          </tr>
        </thead>
        <tbody>
          {p.rows.map((r) => (
            <tr key={r.row_number} className={`border-b border-slate-800 ${r.is_boundary ? "bg-yellow-950/40" : ""}`}>
              <td className="px-1">{r.row_number}</td>
              <td className="px-1">{r.name}{r.is_boundary && <span className="badge ms-1 bg-yellow-700 text-yellow-50">תיחום</span>}</td>
              <td className="px-1">{r.geometry_type ? (GEOMETRY_LABEL[r.geometry_type] ?? r.geometry_type) : "—"}</td>
              <td className="px-1">{r.vertex_count ?? "—"}</td>
              <td className="px-1">
                {r.validity === "INVALID" ? (
                  <span className="badge bg-rose-800 text-rose-100">לא תקין</span>
                ) : r.is_boundary ? (
                  "—"
                ) : (
                  <span className={`badge ${CONTAINMENT_CLASS[r.containment]}`}>{CONTAINMENT_LABEL[r.containment]}</span>
                )}
              </td>
              <td className="px-1">
                {r.issues.map((i, k) => (
                  <div key={k} className={SEVERITY_CLASS[i.severity]}>
                    {i.message}
                  </div>
                ))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
