import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowRight,
  ChevronsDown,
  ChevronsUp,
  AlertCircle,
  BookOpen,
  Box,
  CheckCircle2,
  ClipboardList,
  Crosshair,
  FileDown,
  FolderOpen,
  GitCommitVertical,
  GraduationCap,
  Info,
  Layers,
  type LucideIcon,
  MapPin,
  Maximize,
  Minus,
  Mountain,
  MousePointer2,
  Navigation2,
  Pentagon,
  Plus,
  Redo2,
  Ruler,
  Sparkles,
  Spline,
  TriangleAlert,
  Undo2,
  Upload,
  X,
} from "lucide-react";
import { api, ApiError } from "../api/client";
import { downloadImportTemplate } from "../tools/templateDownload";
import { getMap } from "../map/mapInstance";
import { selectAreasLocked, useApp, type PanelId } from "../state/appStore";
import { formatLatLon } from "../tools/coordinates";
import { setViewMode } from "../tools/TeleportTool";
import { ExercisePanel } from "../exercises/ExercisePanel";
import { useExercise } from "../exercises/session";
import { startTool, stopTool } from "../tools/drawing/interaction";
import { drawingEngine } from "../tools/drawing/instance";
import type { ToolKind } from "../tools/drawing/DrawingEngine";
import { MeasurePanel, ObjectsPanel } from "./LayersPanel";
import { SaveStatus } from "./DrawingUI";
import { AdminPanel } from "../admin/AdminPanel";
import { goHome } from "../state/modes";
import { TutorialPanel } from "../tutorial/TutorialPanel";
import { BOTTOM_BAR_H, useCompact } from "../state/useCompact";

export const RAIL_W = 72;
export const PANEL_W = 380;
/** Phone bottom sheet heights (collapsed keeps the upper map usable for tapping while the panel is open). */
export const SHEET_H = { collapsed: "42dvh", expanded: `calc(100dvh - ${BOTTOM_BAR_H + 84}px)` } as const;

// --- navigation rail + side panel ---------------------------------------------------------

type RailItem = { id: PanelId; label: string; icon: LucideIcon };
// Measuring is opened from the map tool dock only ("מדידה" there switches the tool on and opens its panel).
const RAIL: Record<"free" | "exam" | "admin" | "tutorial", RailItem[]> = {
  tutorial: [
    { id: "tutorial", label: "הדרכה", icon: BookOpen },
    { id: "objects", label: "אובייקטים", icon: Layers },
  ],
  free: [{ id: "objects", label: "אובייקטים", icon: Layers }],
  exam: [{ id: "exercise", label: "מבחן", icon: GraduationCap }],
  admin: [
    { id: "admin", label: "מבחנים", icon: ClipboardList },
    { id: "objects", label: "אובייקטים", icon: Layers },
  ],
};
const MODE_LABEL = { free: "חופשי", exam: "מבחן", admin: "מדריך", tutorial: "הדרכה" } as const;

const PANEL_TITLE: Record<PanelId, string> = {
  exercise: "מבחן",
  admin: "ניהול מבחנים",
  objects: "אובייקטים בשטח",
  measure: "מדידה",
  tutorial: "הדרכה על הכלים",
};

export function Rail() {
  const mode = useApp((s) => s.mode);
  const areasLocked = useApp(selectAreasLocked);
  const panel = useApp((s) => s.panel);
  const setPanel = useApp((s) => s.setPanel);
  const setImportOpen = useApp((s) => s.setImportOpen);
  const backend = useApp((s) => s.backend);
  const compact = useCompact();
  const [askHome, setAskHome] = useState(false);
  const item = compact
    ? "flex min-w-0 flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl py-1.5 text-[10.5px] font-medium"
    : "flex w-[52px] flex-col items-center gap-1 rounded-xl py-2 text-[10.5px] font-medium";
  return (
    <>
    <nav
      className={`panel lens-panel pointer-events-auto absolute z-30 flex items-center gap-1 ${
        compact ? "inset-x-2 bottom-2 flex-row !rounded-[26px] px-2" : "top-3 bottom-3 start-3 flex-col !rounded-[30px] py-3"
      }`}
      style={compact ? { height: BOTTOM_BAR_H - 12 } : { width: RAIL_W - 12 }}
      aria-label="ניווט ראשי"
      data-layout={compact ? "bottom-bar" : "rail"}
    >
      {mode !== "home" && !compact && (
        <div className="mb-2 text-center text-[10px] font-semibold text-cyan-300" data-testid="mode-label">
          {MODE_LABEL[mode]}
        </div>
      )}
      <button
        aria-label="מסך הבית"
        title={mode === "exam" ? "חזרה למסך הבית – התשובות נשמרות ואפשר להמשיך מאוחר יותר" : "חזרה למסך הבית"}
        // leaving the tutorial deletes the practice drawings and the lesson progress: ask first
        onClick={() => (mode === "tutorial" ? setAskHome(true) : void goHome())}
        className={`${item} bg-white/[0.06] text-slate-200 ring-1 ring-white/10 transition-colors hover:bg-white/[0.12] hover:text-white`}
      >
        <ArrowRight className="size-5" strokeWidth={2} />
        {compact ? "בית" : "מסך הבית"}
      </button>
      <div className={compact ? "mx-0.5 h-8 w-px bg-white/10" : "my-1.5 h-px w-8 bg-white/10"} aria-hidden />
      {(mode === "home" ? [] : RAIL[mode]).map(({ id, label, icon: Icon }) => {
        const active = panel === id;
        return (
          <button
            key={id}
            aria-label={label}
            aria-pressed={active}
            title={label}
            onClick={() => setPanel(active ? null : id)}
            className={`group ${item} transition-colors ${
              active ? "bg-[var(--color-accent)]/14 text-cyan-300" : `${compact ? "text-slate-100" : "text-slate-400"} hover:bg-white/[0.06] hover:text-slate-100`
            }`}
          >
            <Icon className="size-5" strokeWidth={active ? 2.3 : 1.9} />
            {label}
          </button>
        );
      })}
      {!compact && <div className="flex-1" />}
      {mode !== "exam" && mode !== "tutorial" && !areasLocked && (
      <button
        aria-label="ייבוא נתונים"
        title="ייבוא נתונים מקובץ Excel"
        disabled={backend !== "ok"}
        onClick={() => setImportOpen(true)}
        className={`${item} text-slate-400 hover:bg-white/[0.06] hover:text-slate-100 disabled:opacity-35`}
      >
        <Upload className="size-5" />
        ייבוא
      </button>
      )}
    </nav>
    {askHome && <LeaveTutorialDialog onStay={() => setAskHome(false)} onLeave={() => { setAskHome(false); void goHome(); }} />}
    </>
  );
}

/** "Are you sure?" before the home button ends the tutorial. */
function LeaveTutorialDialog({ onStay, onLeave }: { onStay: () => void; onLeave: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onStay();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onStay]);
  // rendered at the page root: the rail and the side panel are stacking contexts of their own
  return createPortal(
    <div className="fixed inset-0 z-[80] grid place-items-center bg-black/55 p-4" onClick={onStay}>
      <section
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="leave-tutorial-title"
        className="panel glass-strong animate-in w-[min(420px,100%)] space-y-3 !rounded-[24px] p-5 text-[13px]"
        onClick={(e) => e.stopPropagation()}
        data-testid="leave-tutorial"
      >
        <h2 id="leave-tutorial-title" className="flex items-center gap-2 text-[16px] font-semibold text-slate-50">
          <TriangleAlert className="size-5 text-amber-300" /> לצאת מההדרכה?
        </h2>
        <p className="leading-relaxed text-slate-300">
          האם אתם בטוחים? השרטוטים והשכבות שיצרתם בתרגול יימחקו, וההתקדמות בשיעורים לא נשמרת.
        </p>
        <div className="flex gap-2">
          <button className="btn btn-primary flex-1" onClick={onStay} autoFocus>
            המשך ההדרכה
          </button>
          <button className="btn btn-ghost flex-1" onClick={onLeave}>
            יציאה למסך הבית
          </button>
        </div>
      </section>
    </div>,
    document.body,
  );
}

export function SidePanel() {
  const panel = useApp((s) => s.panel);
  const setPanel = useApp((s) => s.setPanel);
  const expanded = useApp((s) => s.sheetExpanded);
  const compact = useCompact();
  if (!panel) return null;
  return (
    <aside
      key={panel}
      className={`panel lens-none animate-in pointer-events-auto absolute z-20 flex flex-col overflow-hidden ${
        compact ? "inset-x-2 !rounded-[26px] transition-[height] duration-200" : "top-3 bottom-3 !rounded-[30px]"
      }`}
      style={
        compact
          ? { bottom: BOTTOM_BAR_H, height: expanded ? SHEET_H.expanded : SHEET_H.collapsed }
          : { insetInlineStart: RAIL_W + 6, width: PANEL_W }
      }
      aria-label={PANEL_TITLE[panel]}
      data-layout={compact ? "sheet" : "side"}
    >
      <header className={`flex items-center justify-between gap-2 ${compact ? "px-4 pt-2.5 pb-2" : "px-5 pt-4 pb-3"}`}>
        <h2 className={`font-semibold tracking-tight text-slate-50 ${compact ? "text-[15px]" : "text-[17px]"}`}>{PANEL_TITLE[panel]}</h2>
        <span className="flex items-center gap-1">
          {compact && (
            <button
              className="icon-btn size-8"
              aria-label={expanded ? "הקטנת הלוח" : "הגדלת הלוח"}
              aria-expanded={expanded}
              onClick={() => useApp.setState({ sheetExpanded: !expanded })}
            >
              {expanded ? <ChevronsDown className="size-4" /> : <ChevronsUp className="size-4" />}
            </button>
          )}
          <button className="icon-btn size-8" aria-label="סגירת הלוח" onClick={() => setPanel(null)}>
            <X className="size-4" />
          </button>
        </span>
      </header>
      <div className={`flex min-h-0 flex-1 flex-col overflow-y-auto ${compact ? "px-4 pb-4" : "px-5 pb-5"}`}>
        {panel === "exercise" && <ExerciseSection />}
        {panel === "admin" && <AdminPanel />}
        {panel === "objects" && <ObjectsPanel />}
        {panel === "measure" && <MeasurePanel />}
        {panel === "tutorial" && <TutorialPanel />}
      </div>
    </aside>
  );
}

function ExerciseSection() {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4 text-[13px]">
      <ExercisePanel />
    </div>
  );
}

// --- tool dock (map edge) --------------------------------------------------------------

function DockButton({ label, icon: Icon, active, disabled, onClick, kbd }: {
  label: string;
  icon: LucideIcon;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  kbd?: string;
}) {
  return (
    <button
      aria-label={label}
      aria-pressed={active}
      title={kbd ? `${label} (${kbd})` : label}
      disabled={disabled}
      onClick={onClick}
      className={`icon-btn size-9 ${active ? "icon-btn-active" : ""}`}
    >
      <Icon className="size-[17px]" />
    </button>
  );
}

const DRAW_TOOLS: { id: ToolKind; label: string; icon: LucideIcon }[] = [
  { id: "Point", label: "נקודה", icon: MapPin },
  { id: "LineString", label: "קו", icon: Spline },
  { id: "Polygon", label: "פוליגון", icon: Pentagon },
  { id: "LinePoint", label: "נקודה על קו", icon: GitCommitVertical },
];

export function ToolDock() {
  const { activeTool, activeArea, morphing, drawing, mode } = useApp();
  const setTool = useApp((s) => s.setTool);
  const setPanel = useApp((s) => s.setPanel);
  const disabled = !activeArea || morphing;
  const drawingTool = drawing?.mode === "drawing" ? drawing.tool : null;
  const measureAllowed = useExercise((s) => mode !== "exam" || s.attempt?.exercise_version.allow_measure !== false);
  return (
    <div
      className="panel-clear lens-panel-clear pointer-events-auto absolute top-[var(--top-ui)] end-3 z-20 flex max-h-[calc(100%-var(--top-ui)-var(--bottom-ui)-8px)] flex-col items-center gap-0.5 overflow-y-auto !rounded-[26px] p-1.5 py-2.5 [scrollbar-width:none] [&_*]:shrink-0"
      role="toolbar"
      aria-label="כלי מפה"
    >
      <DockButton
        label="ניווט ובחירה"
        icon={MousePointer2}
        active={activeTool === "none" && !drawingTool}
        onClick={() => {
          stopTool();
          setTool("none");
        }}
      />
      <DockButton
        label="בחירת יעד טלפורט"
        icon={Crosshair}
        active={activeTool === "teleport-pick"}
        disabled={disabled}
        onClick={() => {
          stopTool();
          setTool(activeTool === "teleport-pick" ? "none" : "teleport-pick");
        }}
      />
      {measureAllowed && <DockButton
        label="מדידה"
        icon={Ruler}
        active={activeTool === "measure"}
        disabled={disabled}
        onClick={() => {
          stopTool();
          const on = activeTool !== "measure";
          setTool(on ? "measure" : "none");
          if (on) setPanel("measure");
        }}
      />}
      {mode !== "exam" && <div className="my-1 h-px w-7 bg-white/10" />}
      {/* In an exam, drawing happens only through the question's own tool. */}
      {mode !== "exam" && (
      <div role="group" aria-label="כלי שרטוט" className="flex flex-col items-center gap-1">
        {DRAW_TOOLS.map((t) => (
          <DockButton
            key={t.id}
            label={t.label}
            icon={t.icon}
            active={drawingTool === t.id}
            disabled={disabled}
            onClick={() => {
              if (drawingTool === t.id) return stopTool();
              useApp.setState({ drawContext: null }); // dock drawings are annotations, not answers
              startTool(t.id);
            }}
          />
        ))}
        <div className="my-1 h-px w-7 bg-white/10" />
        <DockButton
          label={drawing?.undoLabel ? `ביטול: ${drawing.undoLabel}` : "ביטול"}
          icon={Undo2}
          kbd="Ctrl+Z"
          disabled={disabled || !(drawing?.canUndo || (drawing?.mode === "drawing" && drawing.vertices.length))}
          onClick={() => void drawingEngine.undo()}
        />
        <DockButton
          label={drawing?.redoLabel ? `חזרה: ${drawing.redoLabel}` : "חזרה"}
          icon={Redo2}
          kbd="Ctrl+Y"
          disabled={disabled || !drawing?.canRedo || drawing.mode === "editing"}
          onClick={() => void drawingEngine.redo()}
        />
      </div>
      )}
    </div>
  );
}

// --- map controls (compass, zoom, tilt, 2D/3D, fly) --------------------------------------

export function MapControls() {
  const { viewMode, morphing, activeArea, camera } = useApp();
  const heading = camera?.heading ?? 0;
  const map = getMap();
  return (
    <div className="pointer-events-auto absolute bottom-3 end-3 z-20 flex items-center gap-2 max-md:start-3 max-md:justify-between max-md:gap-1.5" role="toolbar" aria-label="שליטה במפה">
      {/* 2D / 3D segmented control with a sliding white pill */}
      <div className="panel-clear relative grid h-11 grid-cols-2 items-center !rounded-full p-1" role="group" aria-label="מצב תצוגה">
        <span
          aria-hidden="true"
          className="absolute inset-y-1 w-[calc(50%-4px)] rounded-full bg-white shadow-[0_2px_10px_rgba(0,0,0,0.3),inset_0_1px_0_#fff] transition-[inset-inline-start] duration-300 ease-[cubic-bezier(0.3,1.3,0.5,1)]"
          style={{ insetInlineStart: viewMode === "2D" ? 4 : "calc(50%)" }}
        />
        {(["2D", "3D"] as const).map((m) => (
          <button
            key={m}
            className={`relative z-10 h-9 w-11 rounded-full text-[13px] font-semibold transition-colors ${viewMode === m ? "text-[#0b0d10]" : "text-white/80 hover:text-white"}`}
            disabled={morphing || !activeArea}
            aria-pressed={viewMode === m}
            onClick={() => map && void setViewMode(map, m)}
          >
            {m}
          </button>
        ))}
      </div>
      <button
        className="panel-clear grid size-11 place-items-center !rounded-full transition-transform hover:scale-105"
        aria-label="צפון למעלה"
        title="צפון למעלה (N)"
        onClick={() => map?.resetNorth()}
      >
        <div className="relative size-8" style={{ transform: `rotate(${-heading}deg)` }}>
          <span className="absolute top-0 left-1/2 -translate-x-1/2 text-[8px] font-bold text-white">N</span>
          <Navigation2 className="absolute top-1/2 left-1/2 size-[18px] -translate-x-1/2 -translate-y-1/2 fill-white/85 text-white" />
        </div>
      </button>
      <div className="panel-clear flex h-11 items-center !rounded-full p-1">
        <button className="icon-btn size-9" aria-label="התרחקות" title="התרחקות" onClick={() => map?.zoomBy(-0.8)}>
          <Minus className="size-4" />
        </button>
        <div className="h-5 w-px bg-white/15" />
        <button className="icon-btn size-9" aria-label="התקרבות" title="התקרבות" onClick={() => map?.zoomBy(0.45)}>
          <Plus className="size-4" />
        </button>
      </div>
      <div className="panel-clear flex h-11 items-center gap-0.5 !rounded-full p-1">
        <button
          className="icon-btn size-9"
          aria-label="הטיית מבט"
          title="מבט אלכסוני / מלמעלה"
          disabled={viewMode !== "3D" || morphing}
          onClick={() => map?.toggleTilt()}
        >
          <Box className="size-4" />
        </button>
        <button
          className="icon-btn size-9"
          aria-label="מסגור האזור"
          title="מסגור האזור (H)"
          disabled={!activeArea || morphing}
          onClick={() => activeArea && map?.frameBBox(activeArea.bbox)}
        >
          <Maximize className="size-4" />
        </button>
      </div>
    </div>
  );
}

// --- HUD (bottom status) ---------------------------------------------------------------

/** ``lowered``: the map controls are hidden (phone with the sheet open), so the bar keeps the bottom edge. */
export function Hud({ lowered = false }: { lowered?: boolean }) {
  const { cursor, scale, viewMode, morphing, activeTool, camera, fly, drawing } = useApp();
  const is3D = viewMode === "3D" && !morphing;
  const toolLabel =
    drawing?.mode === "editing" ? "עריכה" : drawing?.mode === "drawing" ? "שרטוט" : { none: "ניווט", measure: "מדידה", "teleport-pick": "בחירת יעד", draw: "שרטוט" }[activeTool];
  const sep = <span className="h-4 w-px shrink-0 bg-white/10" />;
  // Status (view, map loading, saving, server) never shrinks; position info gives way first when space is short –
  // the loading bar must stay visible in 3D, where the flight info makes the bar longer.
  return (
    <footer
      className={`panel-clear pointer-events-auto absolute start-3 z-20 flex h-11 min-w-0 items-center gap-3 overflow-hidden !rounded-full px-4 text-[12px] whitespace-nowrap text-white/75 max-md:h-9 max-md:gap-2 max-md:px-3 max-md:text-[11px] ${
        // a narrow map stage (phone, or a small window with the side panel open): above the map controls, full width
        lowered ? "bottom-3 max-w-[calc(100%-24px)]" : "bottom-3 max-w-[calc(100%-430px)] @max-[760px]:bottom-[60px] @max-[760px]:max-w-[calc(100%-24px)]"
      }`}
      data-testid="status-bar"
    >
      <span className="flex shrink-0 items-center gap-1.5">
        <span className="size-1.5 rounded-full bg-white" />
        <strong className="font-semibold text-slate-100" data-testid="view-mode">
          {morphing ? "מעבר…" : viewMode}
        </strong>
        <span className="text-slate-400 max-md:hidden">· {toolLabel}</span>
      </span>
      <span className="flex min-w-0 shrink items-center gap-3 overflow-hidden max-md:gap-2">
        <span className="contents max-md:hidden">
          {sep}
          <span className="ltr tabular font-mono text-slate-200" data-testid="cursor">
            {cursor ? `${cursor.lat.toFixed(5)}, ${cursor.lon.toFixed(5)}` : "—"}
          </span>
          {cursor?.displayHeight != null && (
            <span title="גובה רשת התצוגה בלבד – למדידה מוסמכת השתמשו בכלי המדידה" className="tabular">
              <span className="ltr">{cursor.displayHeight.toFixed(0)} m</span>
            </span>
          )}
        </span>
        {is3D ? (
          <>
            {sep}
            <span className="ltr tabular" data-testid="fly-info">
              {fly?.agl != null ? `AGL ${fly.agl.toFixed(0)} m` : camera ? `alt ${(camera.height / 1000).toFixed(1)} km` : ""}
              {fly && fly.speed > 0.5 ? ` · ${(fly.speed * 3.6).toFixed(0)} km/h` : ""}
              {fly && Math.abs(fly.speedFactor - 1) > 0.01 ? ` · ×${fly.speedFactor.toFixed(2)}` : ""}
            </span>
            <span
              className="hidden items-center gap-1 2xl:flex"
              title="ימני+גרירה מבט · שמאלי+גרירה הזזה · גלגלת+גרירה הטיה · ימני+גלילה זום"
            >
              <span className="kbd">W</span>
              <span className="kbd">A</span>
              <span className="kbd">S</span>
              <span className="kbd">D</span>
              <span className="kbd">Q</span>
              <span className="kbd">E</span>
            </span>
          </>
        ) : (
          camera && (
            <>
              {sep}
              <span className="ltr tabular text-slate-400">
                alt {camera.height >= 10000 ? `${(camera.height / 1000).toFixed(1)} km` : `${camera.height.toFixed(0)} m`}
                <span className="max-md:hidden"> · {camera.heading.toFixed(0)}°</span>
              </span>
            </>
          )
        )}
        {scale && (
          <>
            {sep}
            <ScaleBar meters={scale.meters} pixels={scale.pixels} />
          </>
        )}
      </span>
      {sep}
      <span className="flex shrink-0 items-center gap-3 max-md:gap-2">
        <MapLoading />
        {sep}
        <SaveStatus />
        <BackendDot />
      </span>
    </footer>
  );
}

/** How far the map is from its best available resolution: tiles still loading in view, as a bar. */
function MapLoading() {
  const pending = useApp((s) => s.tilesPending);
  const [peak, setPeak] = useState(0);
  useEffect(() => {
    if (pending === 0) setPeak(0);
    else if (pending > peak) setPeak(pending);
  }, [pending, peak]);
  if (pending === 0)
    return (
      <span className="flex items-center gap-1.5 text-emerald-300/90" data-testid="map-loading" title="כל מה שבתצוגה נטען ברזולוציה הגבוהה ביותר שיש">
        <CheckCircle2 className="size-3.5" />
        <span className="max-md:hidden">רזולוציה מלאה</span>
      </span>
    );
  const done = peak > 0 ? Math.max(0, Math.min(1, 1 - pending / peak)) : 0;
  return (
    <span className="flex items-center gap-2" data-testid="map-loading" title={`${pending} אריחי מפה בטעינה`}>
      <span className="text-slate-300 max-md:hidden">טוען מפה</span>
      <span className="relative h-1.5 w-16 max-md:w-10 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-label="טעינת המפה"
        aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(done * 100)}>
        <span className="absolute inset-y-0 start-0 rounded-full bg-cyan-300/80 transition-[width] duration-300" style={{ width: `${Math.max(6, done * 100)}%` }} />
      </span>
      <span className="ltr tabular text-slate-400">{pending}</span>
    </span>
  );
}

function BackendDot() {
  const backend = useApp((s) => s.backend);
  const label = backend === "ok" ? "שרת מקומי מחובר" : backend === "error" ? "שרת מקומי לא זמין" : "מתחבר…";
  return (
    <span className="flex items-center gap-1.5" title={label}>
      <span className={`size-2 rounded-full ${backend === "ok" ? "bg-emerald-400" : backend === "error" ? "bg-rose-400" : "bg-amber-300"}`} />
      <span className="sr-only" data-testid="backend-status">
        {label}
      </span>
    </span>
  );
}

function ScaleBar({ meters, pixels }: { meters: number; pixels: number }) {
  const nice = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000, 100000, 200000, 500000, 1e6, 2e6, 5e6];
  const target = nice.reduce((best, n) => (n <= meters ? n : best), nice[0]);
  const w = Math.max(10, (target / meters) * pixels);
  return (
    <span className="flex items-center gap-1.5" dir="ltr" data-testid="scale">
      <span className="inline-block h-1.5 border-x-2 border-b-2 border-slate-300/80" style={{ width: w * 0.6 }} />
      <span className="tabular">{target >= 1000 ? `${target / 1000} km` : `${target} m`}</span>
    </span>
  );
}

// --- teleport card -------------------------------------------------------------------------

export function TeleportCard() {
  const teleport = useApp((s) => s.teleport);
  const setTeleport = useApp((s) => s.setTeleport);
  if (!teleport) return null;
  return (
    <section className="panel animate-in pointer-events-auto w-[min(340px,calc(100vw-92px))] space-y-2 p-4 text-[13px]" data-testid="teleport-info">
      <div className="flex items-center justify-between">
        <h3 className="flex items-center gap-2 font-semibold text-slate-50">
          <Crosshair className="size-4 text-cyan-300" /> יעד טלפורט
        </h3>
        <button className="icon-btn size-7" aria-label="ניקוי סמן" onClick={() => setTeleport(null)}>
          <X className="size-4" />
        </button>
      </div>
      <div className="text-slate-300">
        רוחב, אורך: <span className="ltr tabular font-mono text-slate-100">{formatLatLon(teleport.target.lon, teleport.target.lat)}</span>
      </div>
      <div className="text-slate-300">
        גובה: <span className="ltr tabular text-slate-100">{teleport.elevation !== null ? `${teleport.elevation.toFixed(2)} m` : "—"}</span>{" "}
        <span className="text-slate-500">
          ({teleport.elevationSource === "dataset" ? "ממודל הגובה" : teleport.elevationSource === "render-mesh-fallback" ? "רשת תצוגה – לא מוסמך" : "אין נתון"})
        </span>
      </div>
      {teleport.warnings.map((w) => (
        <div key={w} className="text-[12px] text-amber-300">
          • {w}
        </div>
      ))}
      <button
        className="btn btn-ghost w-full"
        onClick={() => {
          const map = getMap();
          if (!map) return;
          void setViewMode(map, "2D");
        }}
      >
        חזרה לתצוגת 2D
      </button>
    </section>
  );
}

// --- notices ---------------------------------------------------------------------------

export function Notices() {
  const notices = useApp((s) => s.notices);
  const dismiss = useApp((s) => s.dismiss);
  const icon = { info: Info, success: CheckCircle2, warning: TriangleAlert, error: AlertCircle };
  const tint = { info: "text-sky-300", success: "text-cyan-300", warning: "text-amber-300", error: "text-rose-300" };
  return (
    <div className="pointer-events-none absolute top-[var(--top-ui)] left-1/2 z-40 flex w-[min(520px,calc(100%-152px))] -translate-x-1/2 flex-col gap-2 max-md:w-[calc(100%-24px)]" aria-live="polite">
      {notices.map((n) => {
        const Icon = icon[n.kind];
        return (
          <div
            key={n.id}
            className="panel animate-in pointer-events-auto flex items-start gap-3 !rounded-[22px] px-4 py-3 text-[13px]"
            role={n.kind === "error" ? "alert" : "status"}
          >
            <Icon className={`mt-0.5 size-4 shrink-0 ${tint[n.kind]}`} />
            <span className="flex-1 leading-relaxed text-slate-100">{n.text}</span>
            <button className="text-slate-400 hover:text-white" onClick={() => dismiss(n.id)} aria-label="סגירת הודעה">
              <X className="size-4" />
            </button>
          </div>
        );
      })}
    </div>
  );
}

// --- empty state -----------------------------------------------------------------------

export function EmptyState() {
  const setImportOpen = useApp((s) => s.setImportOpen);
  const reloadAreas = useApp((s) => s.reloadAreas);
  const activateArea = useApp((s) => s.activateArea);
  const areas = useApp((s) => s.areas);
  const notify = useApp((s) => s.notify);
  const backend = useApp((s) => s.backend);
  const [busy, setBusy] = useState(false);
  const recent = [...areas].sort((a, b) => (b.created_at ?? "").localeCompare(a.created_at ?? "")).slice(0, 5);
  return (
    <div className="absolute inset-0 z-30 grid place-items-center bg-[radial-gradient(ellipse_at_center,rgba(12,16,14,0.55),rgba(12,16,14,0.92))]">
      <div className="panel animate-in w-[min(520px,92vw)] space-y-5 p-8 text-center">
        <div className="mx-auto grid size-14 place-items-center rounded-2xl bg-[var(--color-accent)] text-[var(--color-accent-ink)]">
          <Mountain className="size-7" strokeWidth={2.2} />
        </div>
        <div className="space-y-2">
          <h2 className="text-[22px] font-semibold tracking-tight text-slate-50">
            {areas.length ? "בחרו אזור סימולציה" : "לא הוגדר אזור סימולציה"}
          </h2>
          <p className="text-[14px] leading-relaxed text-slate-400">
            אזור הסימולציה נקבע לפי שורת התיחום ("תיחום גדול לדוגמא") בקובץ ה-Excel. ייבאו את הקובץ כדי להגדיר את האזור והאובייקטים.
          </p>
        </div>
        <div className="flex justify-center gap-2">
          <button className="btn btn-primary h-10 px-5" disabled={backend !== "ok"} onClick={() => setImportOpen(true)}>
            <Upload className="size-4" /> ייבוא קובץ Excel
          </button>
          <button
            className="btn btn-ghost h-10 px-5"
            disabled={backend !== "ok" || busy}
            onClick={async () => {
              setBusy(true);
              try {
                const r = await api.demoSetup();
                await reloadAreas(r.simulation_area.id);
                notify("info", "נטענה סביבת DEMO סינתטית – אינה מייצגת שטח אמיתי");
              } catch (e) {
                notify("error", e instanceof ApiError ? e.message : String(e));
              } finally {
                setBusy(false);
              }
            }}
          >
            <Sparkles className="size-4" />
            {busy ? "יוצר…" : "טעינת סביבת DEMO (סינתטית)"}
          </button>
        </div>
        <button
          type="button"
          className="mx-auto inline-flex items-center gap-1.5 text-[13px] text-cyan-300 underline underline-offset-2"
          onClick={() => downloadImportTemplate().catch((e) => notify("error", String(e.message ?? e)))}
        >
          <FileDown className="size-4" /> הורדת קובץ Excel לדוגמה (מבנה הייבוא)
        </button>
        {recent.length > 0 && (
          <div className="space-y-2 text-start">
            <div className="text-[12px] font-medium text-slate-400">אזורים קיימים</div>
            <ul className="space-y-1" aria-label="אזורים קיימים">
              {recent.map((a) => (
                <li key={a.id}>
                  <button
                    className="btn btn-ghost h-9 w-full justify-start gap-2 px-3 text-[13px]"
                    disabled={backend !== "ok"}
                    onClick={() => activateArea(a.id).catch((e) => notify("error", e instanceof ApiError ? e.message : String(e)))}
                  >
                    <FolderOpen className="size-4 shrink-0 text-slate-400" />
                    <span className="truncate">{a.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        <p className="text-[12px] text-slate-500">סביבת ה-DEMO ממוקמת באוקיינוס סמוך ל-0°,0° ומשמשת לבדיקות תוכנה בלבד.</p>
      </div>
    </div>
  );
}

