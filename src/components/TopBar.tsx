import { useState } from "react";
import { ChevronDown, Mountain, Search } from "lucide-react";
import { api, ApiError } from "../api/client";
import { getMap } from "../map/mapInstance";
import { selectAreasLocked, useApp } from "../state/appStore";
import { COORDINATE_FORMATS, parseLatLon, parseUtm, utmLabel, utmZoneOf, type CoordinateFormat } from "../tools/coordinates";
import { teleportTo } from "../tools/TeleportTool";
import { STATUS_CLASS, STATUS_LABEL } from "./labels";

/**
 * Floating top bar over the map: one glass capsule for the area (with data-quality status) on the start side and
 * the coordinate search / fly-to capsule in the centre. View controls (2D/3D, compass, zoom) live bottom-end;
 * import lives in the rail – so nothing in the bar competes for width.
 */
export function TopBar() {
  const { areas, activeArea, dataset, morphing } = useApp();
  const activateArea = useApp((s) => s.activateArea);
  const notify = useApp((s) => s.notify);
  const mode = useApp((s) => s.mode);
  const locked = useApp(selectAreasLocked);
  const status = dataset?.status ?? "NO_DATASET";

  return (
    <header className="pointer-events-none absolute top-3 start-3 end-[64px] z-20 flex items-start justify-between gap-3 max-md:flex-wrap max-md:gap-2">
      <div className="pointer-events-auto flex min-w-0 items-center gap-2">
        {/* one fixed area: its name and data status add nothing here (status lives in the "נתונים" panel) */}
        {!(locked && activeArea) && (
        <div className="panel-clear relative flex h-11 min-w-0 items-center gap-1.5 !rounded-full ps-4 pe-1.5">
          <label className="relative flex min-w-0 items-center gap-2">
            <span className="sr-only">אזור סימולציה פעיל</span>
            <Mountain className="size-4 shrink-0 text-white/80" />
            {locked && activeArea ? (
              <span className="max-w-[240px] truncate text-[13px] font-medium text-white" title="אזור הסימולציה הקבוע של המערכת" data-testid="fixed-area">
                {activeArea.name}
              </span>
            ) : (
            <select
              className="h-9 w-[clamp(120px,24vw,340px)] min-w-0 appearance-none truncate bg-transparent pe-5 text-[13px] font-medium text-white focus:outline-none"
              aria-label="אזור סימולציה פעיל"
              value={activeArea?.id ?? ""}
              disabled={!areas.length || morphing || mode === "exam"}
              onChange={(e) => activateArea(e.target.value).catch((err) => notify("error", String(err.message ?? err)))}
            >
              {!areas.length && <option value="">אין אזורים</option>}
              {areas.length > 0 && !activeArea && (
                <option value="" disabled>
                  בחרו אזור…
                </option>
              )}
              {areas.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name} · {formatCreated(a.created_at)}
                </option>
              ))}
            </select>
            )}
            {!(locked && activeArea) && <ChevronDown className="pointer-events-none absolute end-0 size-3.5 text-white/60" />}
          </label>
          <span className="flex h-8 shrink-0 items-center px-1">
            <span className={`badge ${STATUS_CLASS[status]}`} data-testid="dataset-status">
              {STATUS_LABEL[status]}
            </span>
          </span>
        </div>
        )}
        {activeArea?.is_demo && (
          <span
            className="panel-clear flex h-11 shrink-0 items-center !rounded-full px-4 text-[12px] font-medium text-fuchsia-200"
            role="note"
            data-testid="demo-banner"
            title="שטח ותצלום סינתטיים לבדיקות תוכנה בלבד. אינם מייצגים מיקום אמיתי."
          >
            DEMO – שטח סינתטי
          </span>
        )}
      </div>

      <CoordinateSearch disabled={!activeArea || morphing} />
    </header>
  );
}

/** Fly to a point by coordinates – WGS84 (lat, lon) or UTM (zone, E, N). Nothing else. */
function CoordinateSearch({ disabled }: { disabled: boolean }) {
  const [text, setText] = useState("");
  const [fmt, setFmt] = useState<CoordinateFormat>("wgs84-latlon");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const area = useApp((s) => s.activeArea);
  const areaZone = area ? utmZoneOf(area.representative_point[0], area.representative_point[1]) : null;
  const placeholder = fmt === "utm" ? `${areaZone ? utmLabel(areaZone) : "36N"} 712345 3612345` : COORDINATE_FORMATS[0].placeholder;

  const go = async () => {
    setError(null);
    const map = getMap();
    if (!map) return;
    let lon: number, lat: number;
    if (fmt === "wgs84-latlon") {
      const r = parseLatLon(text);
      if (!r.ok) return setError(r.error);
      ({ lon, lat } = r);
    } else {
      const r = parseUtm(text, areaZone);
      if (!r.ok) return setError(r.error);
      try {
        const t = await api.transform(r.crs, "EPSG:4326", [[r.e, r.n]]);
        [lon, lat] = t.coordinates[0];
      } catch (e) {
        return setError(e instanceof ApiError ? e.message : String(e));
      }
    }
    setBusy(true);
    try {
      await teleportTo(map, { lon, lat }, "oblique");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="pointer-events-auto relative shrink-0 max-md:w-full max-md:shrink">
      <form
        className={`panel-clear flex h-11 items-center gap-1 !rounded-full p-1 max-md:w-full ${error ? "ring-1 ring-rose-400/60" : ""}`}
        onSubmit={(e) => {
          e.preventDefault();
          void go();
        }}
      >
        <select
          className="h-9 rounded-full bg-white/[0.07] px-3 text-[12px] text-white/85 focus:outline-none"
          aria-label="פורמט קואורדינטות"
          value={fmt}
          onChange={(e) => {
            setFmt(e.target.value as CoordinateFormat);
            setError(null);
          }}
          title={COORDINATE_FORMATS.find((f) => f.id === fmt)!.label}
        >
          <option value="wgs84-latlon">WGS84</option>
          <option value="utm">UTM</option>
        </select>
        <input
          className="ltr h-9 w-[clamp(150px,18vw,240px)] min-w-0 rounded-full max-md:w-auto max-md:flex-1 bg-transparent px-3 text-[13px] text-white placeholder:text-white/45 focus:bg-white/[0.06] focus:outline-none"
          aria-label="קואורדינטות יעד"
          placeholder={placeholder}
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setError(null);
          }}
          title={error ?? (fmt === "wgs84-latlon" ? "רוחב, אורך" : "אזור, E, N")}
        />
        <button
          className="btn btn-primary !h-9 !w-9 !px-0"
          type="submit"
          disabled={disabled || busy || !text.trim()}
          aria-label="טלפורט"
          title="מעבר לנקודה"
        >
          <Search className="size-4" />
        </button>
      </form>
      {error && (
        <div className="panel animate-in absolute top-12 inset-x-0 !rounded-[18px] px-3 py-2 text-[12px] text-rose-200" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}

function formatCreated(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(d.getDate())}/${p(d.getMonth() + 1)} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
