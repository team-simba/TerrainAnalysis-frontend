import { useState } from "react";
import { api, ApiError, type GeometryRow, type RowsRequest } from "../api/client";

const CRS_OPTIONS = [
  { id: "EPSG:4326", label: "WGS84 – מעלות (EPSG:4326)" },
  { id: "EPSG:2039", label: "רשת ישראל ITM (EPSG:2039)" },
];

/**
 * Upload a workbook, confirm its coordinate system explicitly and get its validated rows.
 * ``onRows`` receives the parsed rows and the request that produced them.
 */
export function ExcelRowsLoader({ onRows, label = "העלאת קובץ Excel" }: {
  onRows: (rows: GeometryRow[], req: RowsRequest, fileName: string) => void;
  label?: string;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [crs, setCrs] = useState("EPSG:4326");
  const [confirmed, setConfirmed] = useState(false);
  const [nameCol, setNameCol] = useState("B");
  const [geomCol, setGeomCol] = useState("C");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-2.5 rounded-2xl bg-white/[0.04] p-2.5" data-testid="excel-rows">
      <div className="space-y-1 text-[12px]">
        <span className="label block">{label}</span>
        <label className="flex cursor-pointer items-center gap-2">
          <span className="btn btn-ghost !min-h-8 shrink-0 px-3.5 text-[12px]">בחירת קובץ</span>
          <span className={`min-w-0 truncate ${file ? "ltr text-slate-200" : "text-slate-500"}`}>{file?.name ?? "לא נבחר קובץ"}</span>
          <input type="file" accept=".xlsx" className="sr-only" aria-label="קובץ Excel לתשובה" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-[12px]">
        <select className="field" value={crs} onChange={(e) => { setCrs(e.target.value); setConfirmed(false); }} aria-label="מערכת קואורדינטות">
          {CRS_OPTIONS.map((c) => (
            <option key={c.id} value={c.id}>{c.label}</option>
          ))}
        </select>
        <label className="flex items-center gap-1">
          עמודת שם
          <input className="field ltr w-12" value={nameCol} onChange={(e) => setNameCol(e.target.value.toUpperCase())} aria-label="עמודת שם" />
        </label>
        <label className="flex items-center gap-1">
          עמודת WKT
          <input className="field ltr w-12" value={geomCol} onChange={(e) => setGeomCol(e.target.value.toUpperCase())} aria-label="עמודת גאומטריה" />
        </label>
      </div>
      <label className="flex items-center gap-2 text-[12px]">
        <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
        <span>
          אני מאשר/ת שהקואורדינטות בקובץ הן ב-<span className="ltr inline-block">{crs}</span>
        </span>
      </label>
      {error && <div className="text-[12px] text-rose-300" role="alert">{error}</div>}
      <button
        className="btn btn-ghost w-full text-[12px]"
        disabled={!file || !confirmed || busy}
        onClick={async () => {
          if (!file) return;
          setBusy(true);
          setError(null);
          try {
            const up = await api.upload(file);
            const req: RowsRequest = { token: up.token, source_crs: crs, crs_confirmed: true, name_column: nameCol, geometry_column: geomCol };
            onRows(await api.adminReferenceRows(req), req, file.name);
          } catch (e) {
            setError(e instanceof ApiError ? e.message : String(e));
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? "קורא…" : "קריאת השורות"}
      </button>
    </div>
  );
}
