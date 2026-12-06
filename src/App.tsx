import { useEffect } from "react";
import { ImportWizard } from "./components/ImportWizard";
import { FeatureCard } from "./components/LayersPanel";
import {
  EmptyState,
  Hud,
  MapControls,
  Notices,
  PANEL_W,
  RAIL_W,
  Rail,
  SHEET_H,
  SidePanel,
  TeleportCard,
  ToolDock,
} from "./components/Panels";
import { TopBar } from "./components/TopBar";
import { IntroVideoOverlay } from "./exercises/IntroVideo";
import { TutorialTaskChip } from "./tutorial/TutorialPanel";
import { HomeScreen } from "./components/HomeScreen";
import { LiquidGlassFilters } from "./components/LiquidGlass";
import { startLiquidGlass } from "./glass/liquidGlass";
import { DrawingHint } from "./components/DrawingUI";
import { HelpButton } from "./components/Help";
import { handleDrawKey } from "./tools/drawing/interaction";
import { MapView } from "./map/MapView";
import { getMap } from "./map/mapInstance";
import { useApp } from "./state/appStore";
import { BOTTOM_BAR_H, useCompact } from "./state/useCompact";

function isTyping(e: KeyboardEvent) {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
}

export default function App() {
  const init = useApp((s) => s.init);
  const activeArea = useApp((s) => s.activeArea);
  const backend = useApp((s) => s.backend);
  const importOpen = useApp((s) => s.importOpen);
  const morphing = useApp((s) => s.morphing);
  const mode = useApp((s) => s.mode);
  const panel = useApp((s) => mode === "home" ? null : s.panel);
  const compact = useCompact();
  const sheetExpanded = useApp((s) => s.sheetExpanded);
  const tutorialStrip = mode === "tutorial" && panel !== "tutorial";
  // The map stage (where floating map UI lives) excludes the rail and the open side panel – on a phone, the bottom
  // bar and the bottom sheet.
  const stageStart = compact ? 0 : RAIL_W + (panel ? PANEL_W + 6 : 0);
  const stageBottom =
    compact && mode !== "home"
      ? panel
        ? `calc(${BOTTOM_BAR_H}px + ${sheetExpanded ? SHEET_H.expanded : SHEET_H.collapsed})`
        : `${BOTTOM_BAR_H}px`
      : "0px";
  useEffect(() => {
    const map = getMap();
    if (map) map.coveredRight = stageStart / Math.max(window.innerWidth, 1);
  }, [stageStart]);

  useEffect(() => {
    void init();
  }, [init]);

  // lens refraction sized to every glass surface (see glass/liquidGlass.ts)
  useEffect(() => startLiquidGlass(), []);

  // The start screen has its own globe; the map underneath does not need to render meanwhile.
  useEffect(() => {
    getMap()?.setRenderingPaused(mode === "home");
  }, [mode]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (handleDrawKey(e)) {
        e.preventDefault();
        return;
      }
      if (isTyping(e) || e.ctrlKey || e.metaKey || e.altKey) return;
      const map = getMap();
      const st = useApp.getState();
      if (e.key === "Escape") {
        st.setTool("none");
      } else if (e.code === "KeyH" && st.activeArea) {
        map?.frameBBox(st.activeArea.bbox);
      } else if (e.code === "KeyN") {
        map?.resetNorth();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <div className="relative h-full w-full overflow-hidden bg-slate-950">
      <LiquidGlassFilters />
      <main className="absolute inset-0" aria-busy={morphing}>
        <MapView />
      </main>

      {mode !== "home" && <Rail />}
      {mode !== "home" && <SidePanel />}

      {/* Floating map UI keeps clear of itself at every size: --top-ui is where the side columns start (below the
          top bar, and below the tutorial strip while it shows); --bottom-ui is how high the bottom controls reach
          (one row on a wide map; status bar above the map buttons on a narrow one – see Hud). */}
      <div
        className="@container pointer-events-none absolute top-0 end-0 transition-[inset] duration-200"
        style={{ insetInlineStart: stageStart, bottom: stageBottom }}
        data-testid="map-stage"
      >
        {/* the variables live one level down: a container query applies to the container's descendants only */}
        <div
          className={`contents [--bottom-ui:56px] ${compact && panel ? "" : "@max-[760px]:[--bottom-ui:106px]"}`}
          style={{ ["--top-ui" as string]: tutorialStrip ? "116px" : "72px" }}
        >
        {mode !== "home" && <TopBar />}
        {activeArea && mode !== "home" && <ToolDock />}
        <div className="pointer-events-none absolute top-[var(--top-ui)] bottom-[calc(var(--bottom-ui)+8px)] end-[68px] z-10 flex min-h-0 flex-col gap-3 max-md:start-3">
          <FeatureCard />
          <TeleportCard />
        </div>
        {activeArea && mode !== "home" && !(compact && panel) && <MapControls />}
        <DrawingHint />
        <Hud lowered={compact && !!panel} />
        <Notices />
        <TutorialTaskChip />
        {backend !== "connecting" && !activeArea && (mode === "free" || mode === "admin") && (
          <div className="pointer-events-auto">
            <EmptyState />
          </div>
        )}
        </div>
      </div>

      {mode === "home" && <HomeScreen />}
      <IntroVideoOverlay />
      {importOpen && <ImportWizard />}
      <HelpButton />
    </div>
  );
}
