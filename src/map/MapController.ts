/**
 * Thin imperative wrapper around a CesiumJS Viewer.
 *
 * Offline rules enforced here:
 *  - No Cesium ion, no default base layer, no geocoder, no online terrain.
 *  - Terrain/imagery come only from the local backend (`/api/v1/datasets/...`).
 * The renderer is NEVER used as a source of authoritative measurements.
 */
import {
  BoundingSphere,
  CallbackPositionProperty,
  CallbackProperty,
  Cartesian2,
  Cartesian3,
  Cartographic,
  ClassificationType,
  Color,
  CustomHeightmapTerrainProvider,
  EllipsoidTerrainProvider,
  Entity,
  GeographicProjection,
  GeographicTilingScheme,
  HeadingPitchRange,
  HeightReference,
  ImageryLayer,
  Ion,
  JulianDate,
  KeyboardEventModifier,
  Label,
  LabelStyle,
  ImageMaterialProperty,
  Matrix4,
  Math as CMath,
  PolygonHierarchy,
  PolylineDashMaterialProperty,
  Rectangle,
  SingleTileImageryProvider,
  SceneMode,
  ScreenSpaceEventHandler,
  ScreenSpaceEventType,
  UrlTemplateImageryProvider,
  VerticalOrigin,
  Viewer,
  defined,
} from "cesium";
import "cesium/Build/Cesium/Widgets/widgets.css";
import { tileUrls } from "../api/client";
import type { BBox, Containment, Dataset, Feature, GeoJsonGeometry, LonLat, Position, SimulationArea, LayerStyle } from "../api/types";
import { bboxIntersects, geographicTileBounds } from "./tiling";
import { fetchTerrainTile } from "./terrainFetch";
import { patternTile } from "./patterns";

/** Must match backend services/datasets/raster.py SURROUND_EXPAND. */
const SURROUND_EXPAND = 1.5;
import { FlyController, type FlyState } from "./FlyController";
import type { CameraPreset, MeasureLine, ViewMode } from "../state/appStore";
import { SLOPE_CLASSES, slopeRuns } from "../tools/slopeClasses";

// Make absolutely sure nothing tries to reach Cesium ion.
Ion.defaultAccessToken = "";
// Cesium draws labels glyph-by-glyph; enable its bidi handling so Hebrew reads correctly.
Label.enableRightToLeftDetection = true;

const HEIGHTMAP_SIZE = 65;
/** Late-morning sun over the eastern Mediterranean (display only). */
const SUN_TIME_UTC = "2026-10-23T08:30:00Z";
const BOUNDARY_COLOR = Color.fromCssColorString("#ffffff").withAlpha(0.92);
const SELECT_COLOR = Color.fromCssColorString("#ffffff");
const CONTAINMENT_COLOR: Record<Containment, Color> = {
  INSIDE: Color.fromCssColorString("#8cc8ff"),
  TOUCHES_BOUNDARY: Color.fromCssColorString("#fb923c"),
  PARTIALLY_OUTSIDE: Color.fromCssColorString("#f97316"),
  OUTSIDE: Color.fromCssColorString("#ef4444"),
  UNKNOWN: Color.fromCssColorString("#a3a3a3"),
};

export type HandleHit = { type: "v" | "m"; index: number } | null;
export interface MapHit {
  featureId: string | null;
  /** Ctrl (or ⌘) held: add to / remove from a multi-selection */
  toggle?: boolean;
  handle: HandleHit;
  position: LonLat | null;
  /** Approximate metres per screen pixel at the event location (hit-testing tolerances). */
  metersPerPixel: number | null;
}

export type NavMode = "orbit" | "fly";
export interface CameraInfo {
  heading: number; // degrees, 0 = north
  pitch: number; // degrees
  height: number; // m above ellipsoid
  lon: number;
  lat: number;
}

export interface MapCallbacks {
  onClick: (hit: MapHit) => void;
  onDoubleClick: (hit: MapHit) => void;
  onRightClick: (hit: MapHit) => void;
  /** Return true to start dragging the given vertex handle (camera input is suspended meanwhile). */
  onDragStart: (handle: NonNullable<HandleHit>) => boolean;
  onDrag: (index: number, position: LonLat) => void;
  onDragEnd: () => void;
  onCamera?: (c: CameraInfo) => void;
  /** Map tiles still waiting to load (0 = everything in view is at its best available resolution). */
  onTiles?: (pending: number) => void;
  onFly?: (s: FlyState) => void;
  onCursor: (c: { lon: number; lat: number; displayHeight: number | null } | null) => void;
  onScale: (s: { meters: number; pixels: number } | null) => void;
  onTerrainError: (message: string) => void;
}

export class MapController {
  readonly viewer: Viewer;
  private handler: ScreenSpaceEventHandler;
  private featureEntities = new Map<string, Entity[]>();
  private featureById = new Map<string, Feature>();
  private boundaryEntities: Entity[] = [];
  private measureEntities: Entity[] = [];
  private teleportMarker: Entity | null = null;
  private imageryLayer: ImageryLayer | null = null;
  /** Blurred continuation of the imagery beyond its edges – display only (never a data source). */
  private surroundLayer: ImageryLayer | null = null;
  private datasetId: string | null = null;
  private dragIndex: number | null = null;
  private dragEndedAt = -Infinity;
  private fly: FlyController;
  private lastCam = "";
  private draw: { kind: "Point" | "LineString" | "Polygon" | null; vertices: Position[]; cursor: Position | null; editing: boolean } = {
    kind: null,
    vertices: [],
    cursor: null,
    editing: false,
  };
  private drawEntities: Entity[] = [];
  private drawSig = "";
  private hiddenFeatureId: string | null = null;
  private overlayEntities: Entity[] = [];
  private terrainErrorReported = false;
  private destroyed = false;

  constructor(container: HTMLElement, private cb: MapCallbacks) {
    this.viewer = new Viewer(container, {
      baseLayer: false,
      terrainProvider: new EllipsoidTerrainProvider(),
      mapProjection: new GeographicProjection(),
      // One 3D scene for both views: "2D" is a north-up, top-down camera with tilt locked, so switching views is a
      // smooth camera rotation instead of Cesium's scene morph (which jumps and re-projects the globe).
      sceneMode: SceneMode.SCENE3D,
      scene3DOnly: true,
      geocoder: false,
      baseLayerPicker: false,
      homeButton: false,
      sceneModePicker: false,
      navigationHelpButton: false,
      animation: false,
      timeline: false,
      fullscreenButton: false,
      infoBox: false,
      selectionIndicator: false,
      projectionPicker: false,
      vrButton: false,
    });
    const scene = this.viewer.scene;
    scene.globe.baseColor = Color.fromCssColorString("#1d3440"); // sea-like tone outside imagery coverage
    scene.globe.depthTestAgainstTerrain = true;
    // Realistic look: sun lighting at a fixed time (no day/night changes), atmosphere and distance fog.
    this.viewer.clock.shouldAnimate = false;
    this.viewer.clock.currentTime = JulianDate.fromIso8601(SUN_TIME_UTC);
    scene.globe.enableLighting = true;
    scene.globe.dynamicAtmosphereLighting = true;
    scene.globe.dynamicAtmosphereLightingFromSun = true;
    scene.globe.showGroundAtmosphere = true;
    scene.globe.maximumScreenSpaceError = 1.5;
    scene.fog.enabled = true;
    scene.fog.density = 1.2e-4;
    if (scene.skyAtmosphere) scene.skyAtmosphere.show = true;
    scene.screenSpaceCameraController.enableCollisionDetection = true;
    scene.screenSpaceCameraController.minimumZoomDistance = 2;
    (this.viewer.cesiumWidget.creditContainer as HTMLElement).style.display = "none";

    // Remove Cesium's default double-click "track entity" behaviour.
    this.viewer.cesiumWidget.screenSpaceEventHandler.removeInputAction(ScreenSpaceEventType.LEFT_DOUBLE_CLICK);
    this.handler = new ScreenSpaceEventHandler(scene.canvas);
    this.handler.setInputAction((e: { position: Cartesian2 }) => {
      // Ignore the click Cesium may emit right after a vertex drag ends.
      if (performance.now() - this.dragEndedAt < 250) return;
      this.cb.onClick(this.hitAt(e.position));
    }, ScreenSpaceEventType.LEFT_CLICK);
    for (const modifier of [KeyboardEventModifier.CTRL, KeyboardEventModifier.ALT]) {
      this.handler.setInputAction(
        (e: { position: Cartesian2 }) => this.cb.onClick({ ...this.hitAt(e.position), toggle: true }),
        ScreenSpaceEventType.LEFT_CLICK,
        modifier,
      );
    }
    this.handler.setInputAction(
      (e: { position: Cartesian2 }) => this.cb.onDoubleClick(this.hitAt(e.position)),
      ScreenSpaceEventType.LEFT_DOUBLE_CLICK,
    );
    this.handler.setInputAction((e: { position: Cartesian2 }) => {
      if (this.fly.enabled && this.fly.wasLookDrag()) return; // right button was used to look around
      this.cb.onRightClick(this.hitAt(e.position));
    }, ScreenSpaceEventType.RIGHT_CLICK);
    this.handler.setInputAction((e: { position: Cartesian2 }) => {
      const h = this.pickHandle(e.position);
      if (h?.type === "v" && this.cb.onDragStart(h)) {
        this.dragIndex = h.index;
        scene.screenSpaceCameraController.enableInputs = false;
      }
    }, ScreenSpaceEventType.LEFT_DOWN);
    this.handler.setInputAction(() => {
      if (this.dragIndex === null) return;
      this.dragIndex = null;
      this.dragEndedAt = performance.now();
      scene.screenSpaceCameraController.enableInputs = true;
      this.cb.onDragEnd();
    }, ScreenSpaceEventType.LEFT_UP);
    let pending = false;
    let last: Cartesian2 | null = null;
    this.handler.setInputAction((e: { endPosition: Cartesian2 }) => {
      last = Cartesian2.clone(e.endPosition);
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => {
        pending = false;
        if (!this.destroyed && last) this.handleMove(last);
      });
    }, ScreenSpaceEventType.MOUSE_MOVE);
    this.fly = new FlyController(this.viewer, (s) => this.cb.onFly?.(s));
    this.configureOrbit();
    // 3D uses the Unity-style navigator on top of the default controls; 2D keeps map controls (no tilt / look).
    this.applyViewConstraints();
    scene.postRender.addEventListener(() => this.emitCamera());
    let lastPending = -1;
    scene.globe.tileLoadProgressEvent.addEventListener((n: number) => {
      if (n !== lastPending) {
        lastPending = n;
        this.cb.onTiles?.(n);
      }
    });
    this.viewer.camera.percentageChanged = 0.05;
    this.viewer.camera.changed.addEventListener(() => this.updateScale());
  }

  destroy() {
    this.destroyed = true;
    this.fly.disable();
    this.handler.destroy();
    this.viewer.destroy();
  }

  private view: ViewMode = "2D";
  private orbitAnim: number | null = null;
  /** Point the last 2D→3D switch rotated around, and where the camera ended – reused on the way back. */
  private lastSwitch: { target: Cartesian3; camera: Cartesian3 } | null = null;

  get mode(): ViewMode {
    return this.view;
  }

  /** 2D: top-down map controls only (no tilt, no free look, no WASD). 3D: everything. */
  private applyViewConstraints() {
    const ssc = this.viewer.scene.screenSpaceCameraController;
    const is3D = this.view === "3D";
    ssc.enableTilt = is3D;
    ssc.enableLook = is3D;
    this.syncNavigator();
  }

  /** Ground point under the centre of the view (rendered terrain, else the ellipsoid). */
  private centreTarget(): Cartesian3 | undefined {
    const scene = this.viewer.scene;
    const canvas = scene.canvas;
    const pos = new Cartesian2(canvas.clientWidth / 2, canvas.clientHeight / 2);
    const ray = this.viewer.camera.getPickRay(pos);
    return (ray && scene.globe.pick(ray, scene)) ?? this.viewer.camera.pickEllipsoid(pos, scene.globe.ellipsoid) ?? undefined;
  }

  /**
   * Smoothly orbit the camera around ``target`` to a new heading / pitch at the same distance (ease-in-out).
   * Used for 2D⇄3D, north-up and tilt: the view rotates in place – no zoom-out "flight" and no jump.
   */
  private animateOrbit(target: Cartesian3, heading: number, pitch: number, ms: number): Promise<void> {
    const camera = this.viewer.camera;
    if (this.orbitAnim !== null) cancelAnimationFrame(this.orbitAnim);
    const range = Cartesian3.distance(camera.positionWC, target);
    const h0 = camera.heading;
    const p0 = camera.pitch;
    let dh = heading - h0;
    dh = Math.atan2(Math.sin(dh), Math.cos(dh)); // shortest way round
    const start = performance.now();
    const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    if (typeof document !== "undefined" && document.hidden) {
      // no animation frames while the window is hidden: go straight to the end
      camera.lookAt(target, new HeadingPitchRange(h0 + dh, pitch, range));
      camera.lookAtTransform(Matrix4.IDENTITY);
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const step = (now: number) => {
        if (this.destroyed) return resolve();
        const t = Math.min(1, (now - start) / ms);
        const k = ease(t);
        camera.lookAt(target, new HeadingPitchRange(h0 + dh * k, p0 + (pitch - p0) * k, range));
        camera.lookAtTransform(Matrix4.IDENTITY);
        this.viewer.scene.requestRender();
        if (t < 1) this.orbitAnim = requestAnimationFrame(step);
        else {
          this.orbitAnim = null;
          resolve();
        }
      };
      this.orbitAnim = requestAnimationFrame(step);
    });
  }

  get canvas(): HTMLCanvasElement {
    return this.viewer.scene.canvas;
  }

  // --- orbit driven by our own pointer handling (middle-drag that started in 2D) ---------------

  private orbitTarget: Cartesian3 | null = null;

  /**
   * Middle-button drag that started in 2D: the view becomes 3D on the spot and the same drag tilts / rotates it
   * (no animation, no switch delay).
   */
  beginOrbit(): boolean {
    const scene = this.viewer.scene;
    if (this.orbitAnim !== null) cancelAnimationFrame(this.orbitAnim);
    this.orbitAnim = null;
    if (this.view !== "3D") {
      this.view = "3D";
      this.applyViewConstraints();
    }
    this.orbitTarget = this.centreTarget() ?? null;
    // Cesium saw the button go down too: keep its own tilt out of this drag
    if (this.orbitTarget) scene.screenSpaceCameraController.enableTilt = false;
    return !!this.orbitTarget;
  }

  /** Mouse movement → heading (x) and tilt (y; up = towards the horizon), like Cesium's own middle-drag. */
  orbitBy(dxPx: number, dyPx: number) {
    const target = this.orbitTarget;
    if (!target) return;
    const camera = this.viewer.camera;
    const range = Cartesian3.distance(camera.positionWC, target);
    const heading = camera.heading + dxPx * 0.005;
    const pitch = CMath.clamp(camera.pitch - dyPx * 0.005, -CMath.PI_OVER_TWO + 0.001, -0.05);
    camera.lookAt(target, new HeadingPitchRange(heading, pitch, range));
    camera.lookAtTransform(Matrix4.IDENTITY);
    this.viewer.scene.requestRender();
  }

  endOrbit() {
    this.orbitTarget = null;
    this.viewer.scene.screenSpaceCameraController.enableTilt = true;
  }

  // --- navigation -------------------------------------------------------------------

  /** Google-Earth-like orbit: left-drag pan, right-drag/wheel zoom (to cursor), Ctrl/middle-drag tilt, Shift-drag look. */
  private configureOrbit() {
    const ssc = this.viewer.scene.screenSpaceCameraController;
    ssc.enableCollisionDetection = true;
    ssc.minimumZoomDistance = 5;
    ssc.maximumZoomDistance = 2.0e7;
    ssc.inertiaSpin = 0.85;
    ssc.inertiaTranslate = 0.85;
    ssc.inertiaZoom = 0.75;
  }

  private syncNavigator() {
    if (this.view === "3D") this.fly.enable();
    else this.fly.disable();
  }

  /** "fly" when the 3D navigator (RMB look + WASD/QE) is active, otherwise "orbit" (2D map controls). */
  get navigationMode(): NavMode {
    return this.fly.enabled ? "fly" : "orbit";
  }

  setFlySpeedFactor(f: number) {
    this.fly.speedFactor = f;
  }

  private emitCamera() {
    // Never throw from a render callback: an exception here would stop Cesium's render loop.
    if (!this.cb.onCamera || this.viewer.scene.mode === SceneMode.MORPHING) return;
    const c = this.viewer.camera;
    const p = c.positionCartographic;
    if (!p || !Number.isFinite(p.height)) return;
    const info: CameraInfo = {
      heading: (CMath.toDegrees(c.heading) + 360) % 360,
      pitch: CMath.toDegrees(c.pitch),
      height: p.height,
      lon: CMath.toDegrees(p.longitude),
      lat: CMath.toDegrees(p.latitude),
    };
    const key = `${info.heading.toFixed(0)}|${info.pitch.toFixed(0)}|${Math.round(info.height / 5)}`;
    if (key === this.lastCam) return;
    this.lastCam = key;
    this.cb.onCamera(info);
  }

  /** Zoom towards the screen centre by a fraction of the current distance (positive = in). */
  /** Stop drawing frames while the map is hidden (start screen) – saves GPU/CPU; nothing else changes. */
  setRenderingPaused(paused: boolean) {
    this.viewer.useDefaultRenderLoop = !paused;
    if (!paused) this.viewer.scene.requestRender();
  }

  zoomBy(fraction: number) {
    const scene = this.viewer.scene;
    const camera = this.viewer.camera;
    if (scene.mode !== SceneMode.SCENE3D) {
      if (fraction > 0) camera.zoomIn(camera.positionCartographic.height * fraction);
      else camera.zoomOut(camera.positionCartographic.height * -fraction);
      return;
    }
    const canvas = scene.canvas;
    const centre = new Cartesian2(canvas.clientWidth / 2, canvas.clientHeight / 2);
    const ray = camera.getPickRay(centre);
    const target = ray ? scene.globe.pick(ray, scene) : undefined;
    const dist = target ? Cartesian3.distance(camera.positionWC, target) : camera.positionCartographic.height;
    camera.move(camera.direction, dist * fraction);
    this.keepCameraAboveTerrain(3);
  }

  /** Rotate the view so north is up, keeping the point under the screen centre. */
  resetNorth() {
    this.orbitTo({ heading: 0 });
  }

  /** Toggle between a top-down view and a 45° oblique view around the screen centre. */
  toggleTilt() {
    const pitch = CMath.toDegrees(this.viewer.camera.pitch);
    this.orbitTo({ pitch: pitch < -70 ? -40 : -90 });
  }

  private orbitTo(o: { heading?: number; pitch?: number }) {
    const camera = this.viewer.camera;
    const heading = o.heading !== undefined ? CMath.toRadians(o.heading) : camera.heading;
    const pitch = o.pitch !== undefined ? CMath.toRadians(o.pitch) : camera.pitch;
    const target = this.centreTarget();
    if (!target) {
      camera.setView({ orientation: { heading, pitch, roll: 0 } });
      return;
    }
    void this.animateOrbit(target, heading, pitch, 600);
  }

  /** Smooth fly to a geographic point, keeping heading/pitch (Google Earth double-click). */
  flyToPoint(p: LonLat) {
    const camera = this.viewer.camera;
    if (this.viewer.scene.mode !== SceneMode.SCENE3D) {
      camera.flyTo({ destination: Cartesian3.fromDegrees(p.lon, p.lat, camera.positionCartographic.height * 0.5), duration: 0.8 });
      return;
    }
    const ground = this.renderedHeight(p.lon, p.lat) ?? 0;
    const target = Cartesian3.fromDegrees(p.lon, p.lat, ground);
    const range = Math.max(Cartesian3.distance(camera.positionWC, target) * 0.45, 60);
    camera.flyToBoundingSphere(new BoundingSphere(target, 1), {
      offset: new HeadingPitchRange(camera.heading, Math.min(camera.pitch, CMath.toRadians(-20)), range),
      duration: 0.9,
    });
  }

  // --- data sources -----------------------------------------------------------

  setDataset(ds: Dataset | null, coverage: BBox | null) {
    const v = this.viewer;
    this.datasetId = ds?.id ?? null;
    if (this.surroundLayer) {
      v.imageryLayers.remove(this.surroundLayer, true);
      this.surroundLayer = null;
    }
    if (this.imageryLayer) {
      v.imageryLayers.remove(this.imageryLayer, true);
      this.imageryLayer = null;
    }
    this.terrainErrorReported = false;
    if (!ds || !ds.has_elevation || !coverage) {
      v.terrainProvider = new EllipsoidTerrainProvider();
    } else {
      const cov = ds.coverage_bbox ?? coverage;
      const size = HEIGHTMAP_SIZE;
      v.terrainProvider = new CustomHeightmapTerrainProvider({
        width: size,
        height: size,
        tilingScheme: new GeographicTilingScheme(),
        callback: (x: number, y: number, level: number) => {
          // The backend fades heights to 0 within ~3 km outside the DEM; request those tiles too (0.05° margin).
          if (!bboxIntersects(geographicTileBounds(level, x, y), [cov[0] - 0.05, cov[1] - 0.05, cov[2] + 0.05, cov[3] + 0.05]))
            return new Float32Array(size * size);
          return fetchTerrainTile(tileUrls.terrain(ds.id, ds.version, level, x, y, size)).catch((err) => {
            // never "flat at 0" (that drew black walls into the hills): the tile fails and Cesium shows its parent
            // tile's heights instead – coarser, but the real surface
            if (!this.terrainErrorReported) {
              this.terrainErrorReported = true;
              this.cb.onTerrainError(`טעינת אריחי גובה נכשלה: ${err}`);
            }
            throw err;
          });
        },
      });
    }
    if (ds && ds.has_imagery) {
      // No `rectangle` limit on purpose: a non-tile-aligned rectangle makes Cesium clamp the edge pixels
      // across neighbouring terrain tiles (stretched stripes). Outside the imagery the server returns
      // transparent tiles, so the globe base colour shows instead.
      const provider = new UrlTemplateImageryProvider({
        url: tileUrls.imageryTemplate(ds.id, ds.version),
        tilingScheme: new GeographicTilingScheme(),
        // deeper levels add no detail (the imagery's own resolution): Cesium enlarges this level instead of
        // asking the server for more tiles
        maximumLevel: ds.imagery_max_level ?? 19,
        tileWidth: 256,
        tileHeight: 256,
        credit: ds.status === "DEMO" ? "DEMO – synthetic" : ds.name,
      });
      this.imageryLayer = v.imageryLayers.addImageryProvider(provider);
      if (ds.imagery_kind === "raster" && ds.coverage_bbox) {
        // the frame around the real data: a blurred continuation of its edges, under the real imagery
        const [w, s, e, n] = ds.coverage_bbox;
        const dx = (e - w) * SURROUND_EXPAND;
        const dy = (n - s) * SURROUND_EXPAND;
        const rect = Rectangle.fromDegrees(Math.max(-180, w - dx), Math.max(-90, s - dy), Math.min(180, e + dx), Math.min(90, n + dy));
        const forDataset = ds.id;
        void SingleTileImageryProvider.fromUrl(tileUrls.surround(ds.id, ds.version), { rectangle: rect })
          .then((p) => {
            if (this.destroyed || this.datasetId !== forDataset || this.surroundLayer) return;
            this.surroundLayer = v.imageryLayers.addImageryProvider(p, 0);
            this.surroundLayer.alpha = 0.95;
          })
          .catch(() => undefined); // no surround: the globe colour shows, as before
      }
    }
  }

  showArea(area: SimulationArea | null) {
    for (const e of this.boundaryEntities) this.viewer.entities.remove(e);
    this.boundaryEntities = [];
    if (!area) return;
    const g = area.geometry_geojson;
    if (g.type !== "Polygon") return;
    for (const ring of g.coordinates) {
      this.boundaryEntities.push(
        this.viewer.entities.add({
          id: `boundary:${area.id}:${this.boundaryEntities.length}`,
          polyline: { positions: toCartesians(ring), width: 3, material: BOUNDARY_COLOR, clampToGround: true },
        }),
      );
    }
  }

  private layerStyles = new Map<string, LayerStyle>();

  /** Styles of the open area's layers; objects in a layer are drawn in its colour, fill pattern and line. */
  setLayerStyles(styles: Record<string, LayerStyle>) {
    this.layerStyles = new Map(Object.entries(styles));
    this.showFeatures([...this.featureById.values()]);
  }

  private styleOf(f: Feature): LayerStyle | null {
    const id = f.properties?.layer_id;
    if (typeof id !== "string" || f.role === "simulation_boundary" || f.role === "student_answer") return null;
    return this.layerStyles.get(id) ?? null;
  }

  /** Fill of a polygon in a layer: solid colour, or a repeating pattern sized to the polygon (~12 tiles across). */
  private fillMaterial(style: LayerStyle, ring: Position[]) {
    const color = Color.fromCssColorString(style.color);
    if (style.fill === "none") return Color.TRANSPARENT;
    if (style.fill === "solid") return color.withAlpha(style.opacity);
    if (!Entity.supportsMaterialsforEntitiesOnTerrain(this.viewer.scene)) return color.withAlpha(style.opacity * 0.6);
    const lons = ring.map((p) => p[0]);
    const lats = ring.map((p) => p[1]);
    const lat = (Math.min(...lats) + Math.max(...lats)) / 2;
    const w = (Math.max(...lons) - Math.min(...lons)) * 111_320 * Math.cos((lat * Math.PI) / 180);
    const h = (Math.max(...lats) - Math.min(...lats)) * 111_320;
    const tile = Math.max(18, Math.min(w, h) / 12);
    return new ImageMaterialProperty({
      image: patternTile(style),
      repeat: new Cartesian2(Math.max(1, w / tile), Math.max(1, h / tile)),
      transparent: true,
    });
  }

  showFeatures(features: Feature[]) {
    for (const list of this.featureEntities.values()) for (const e of list) this.viewer.entities.remove(e);
    this.featureEntities.clear();
    this.featureById.clear();
    for (const f of features) {
      if (!f.geometry_geojson) continue;
      this.featureById.set(f.id, f);
      this.featureEntities.set(f.id, this.buildEntities(f, f.geometry_geojson, this.selectedIds.has(f.id)));
    }
    if (this.hiddenFeatureId) for (const e of this.featureEntities.get(this.hiddenFeatureId) ?? []) e.show = false;
  }

  private buildEntities(f: Feature, g: GeoJsonGeometry, selected = false): Entity[] {
    const out: Entity[] = [];
    const isBoundary = f.role === "simulation_boundary";
    const style = this.styleOf(f);
    const base = isBoundary
      ? BOUNDARY_COLOR
      : style
        ? Color.fromCssColorString(style.color)
        : (CONTAINMENT_COLOR[f.containment] ?? CONTAINMENT_COLOR.UNKNOWN);
    const color = selected ? SELECT_COLOR : base;
    const width = (style?.width ?? 3) + (selected ? 2 : 0);
    const add = (opts: Entity.ConstructorOptions) => {
      const e = this.viewer.entities.add({ ...opts, id: `feature:${f.id}:${out.length}` });
      out.push(e);
    };
    const isLinePoint = f.properties?.kind === "line_point";
    const point = (p: Position, withLabel: boolean) =>
      add({
        position: Cartesian3.fromDegrees(p[0], p[1]),
        point: {
          pixelSize: (isLinePoint ? 9 : 10) + (selected ? 4 : 0),
          color: isLinePoint && !selected ? Color.fromCssColorString("#f0abfc") : color,
          outlineColor: isLinePoint ? Color.fromCssColorString("#701a75") : Color.BLACK,
          outlineWidth: isLinePoint ? 2.5 : 1.5,
          heightReference: HeightReference.CLAMP_TO_GROUND,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
        label: withLabel
          ? {
              text: isLinePoint && f.properties.sequence != null ? `${f.properties.sequence}. ${f.label}` : f.label,
              font: "600 14px Heebo, 'Segoe UI', Arial, sans-serif",
              style: LabelStyle.FILL_AND_OUTLINE,
              outlineWidth: 3,
              outlineColor: Color.BLACK,
              fillColor: Color.WHITE,
              verticalOrigin: VerticalOrigin.BOTTOM,
              pixelOffset: new Cartesian2(0, -12),
              heightReference: HeightReference.CLAMP_TO_GROUND,
              disableDepthTestDistance: Number.POSITIVE_INFINITY,
            }
          : undefined,
      });
    const line = (coords: Position[]) =>
      add({
        polyline: {
          positions: toCartesians(coords),
          width,
          material: style?.line === "dashed" ? new PolylineDashMaterialProperty({ color, dashLength: 16 }) : color,
          clampToGround: true,
        },
      });
    const polygon = (rings: Position[][]) => {
      if (!isBoundary) add({
        polygon: {
          hierarchy: new PolygonHierarchy(
            toCartesians(rings[0]),
            rings.slice(1).map((h) => new PolygonHierarchy(toCartesians(h))),
          ),
          material: style ? this.fillMaterial(style, rings[0]) : color.withAlpha(selected ? 0.3 : 0.13),
          classificationType: ClassificationType.BOTH,
        },
      });
      for (const r of rings) line(r);
    };
    switch (g.type) {
      case "Point":
        point(g.coordinates, true);
        break;
      case "MultiPoint":
        g.coordinates.forEach((p, i) => point(p, i === 0));
        break;
      case "LineString":
        line(g.coordinates);
        break;
      case "MultiLineString":
        g.coordinates.forEach(line);
        break;
      case "Polygon":
        polygon(g.coordinates);
        break;
      case "MultiPolygon":
        g.coordinates.forEach(polygon);
        break;
    }
    return out;
  }

  // --- drawing / editing layer -------------------------------------------------------

  /** Render the draft (drawing) or working geometry with handles (editing). */
  setDrawing(d: {
    kind: "Point" | "LineString" | "Polygon" | null;
    vertices: Position[];
    cursor: Position | null;
    editing: boolean;
    editingFeatureId: string | null;
  }) {
    this.draw = { kind: d.kind, vertices: d.vertices, cursor: d.cursor, editing: d.editing };
    if (d.editingFeatureId !== this.hiddenFeatureId) {
      if (this.hiddenFeatureId) for (const e of this.featureEntities.get(this.hiddenFeatureId) ?? []) e.show = true;
      this.hiddenFeatureId = d.editingFeatureId;
      if (d.editingFeatureId) for (const e of this.featureEntities.get(d.editingFeatureId) ?? []) e.show = false;
    }
    const sig = `${d.kind}:${d.editing}:${d.vertices.length}`;
    if (sig === this.drawSig) {
      this.viewer.scene.requestRender();
      return;
    }
    this.drawSig = sig;
    for (const e of this.drawEntities) this.viewer.entities.remove(e);
    this.drawEntities = [];
    if (!d.kind) return;
    const ents = this.viewer.entities;
    const DRAW = Color.fromCssColorString("#22d3ee");
    if (d.kind !== "Point") {
      this.drawEntities.push(
        ents.add({
          id: "draw:outline",
          polyline: {
            positions: new CallbackProperty(() => {
              const v = [...this.draw.vertices];
              if (!this.draw.editing && this.draw.cursor) v.push(this.draw.cursor);
              if (this.draw.kind === "Polygon" && v.length > 2) v.push(v[0]);
              return v.length >= 2 ? toCartesians(v) : [];
            }, false),
            width: 2.5,
            material: DRAW,
            clampToGround: true,
          },
        }),
      );
    }
    const handle = (id: string, at: () => Position, size: number, color: Color) =>
      this.drawEntities.push(
        ents.add({
          id,
          position: new CallbackPositionProperty(() => {
            const p = at();
            return Cartesian3.fromDegrees(p[0], p[1]);
          }, false),
          point: {
            pixelSize: size,
            color,
            outlineColor: Color.BLACK,
            outlineWidth: 1.5,
            heightReference: HeightReference.CLAMP_TO_GROUND,
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
          },
        }),
      );
    const n = d.vertices.length;
    for (let i = 0; i < n; i++) handle(`handle:v:${i}`, () => this.draw.vertices[i] ?? [0, 0], d.editing ? 12 : 8, Color.WHITE);
    if (d.editing && d.kind !== "Point") {
      const segs = d.kind === "Polygon" ? n : n - 1;
      for (let i = 0; i < segs; i++)
        handle(
          `handle:m:${i}`,
          () => {
            const a = this.draw.vertices[i] ?? [0, 0];
            const b = this.draw.vertices[(i + 1) % this.draw.vertices.length] ?? a;
            return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
          },
          8,
          DRAW.withAlpha(0.7),
        );
    }
  }

  /** Dashed green reference geometry (accepted answer) – display only. */
  setOverlay(geoms: GeoJsonGeometry[] | null) {
    for (const e of this.overlayEntities) this.viewer.entities.remove(e);
    this.overlayEntities = [];
    const color = Color.fromCssColorString("#4ade80");
    for (const [gi, g] of (geoms ?? []).entries()) {
      const id = `overlay:${gi}`;
      if (g.type === "Point") {
        this.overlayEntities.push(this.viewer.entities.add({
          id, position: Cartesian3.fromDegrees(g.coordinates[0], g.coordinates[1]),
          point: { pixelSize: 14, color: color.withAlpha(0.35), outlineColor: color, outlineWidth: 3,
                   heightReference: HeightReference.CLAMP_TO_GROUND, disableDepthTestDistance: Number.POSITIVE_INFINITY },
        }));
      } else {
        const rings = g.type === "LineString" ? [g.coordinates] : g.type === "Polygon" ? g.coordinates : [];
        rings.forEach((r, i) =>
          this.overlayEntities.push(this.viewer.entities.add({
            id: `${id}:${i}`,
            polyline: { positions: toCartesians(r), width: 4, clampToGround: true,
                        material: new PolylineDashMaterialProperty({ color, dashLength: 14 }) },
          })),
        );
      }
    }
  }

  private selectedIds = new Set<string>();

  /** Highlight the selected object(s) (several when multi-selecting). */
  setSelection(ids: string | string[] | null) {
    const next = new Set(ids === null ? [] : Array.isArray(ids) ? ids : [ids]);
    const changed = new Set([...this.selectedIds, ...next].filter((x) => this.selectedIds.has(x) !== next.has(x)));
    this.selectedIds = next;

    for (const id of changed) {
      const f = this.featureById.get(id);
      if (!f?.geometry_geojson) continue;
      for (const e of this.featureEntities.get(id) ?? []) this.viewer.entities.remove(e);
      const ents = this.buildEntities(f, f.geometry_geojson, next.has(id));
      if (this.hiddenFeatureId === id) ents.forEach((e) => (e.show = false));
      this.featureEntities.set(id, ents);
    }
  }

  // --- camera -----------------------------------------------------------------

  /** Screen fraction covered by UI on the east (right) side, so framing keeps targets visible. */
  coveredRight = 0;

  frameBBox(b: BBox, padFraction = 0.08, duration = 1.0) {
    const dx = (b[2] - b[0]) * padFraction;
    const dy = (b[3] - b[1]) * padFraction;
    const w = b[2] - b[0] + 2 * dx;
    const extraEast = this.coveredRight > 0 && this.coveredRight < 0.8 ? (w * this.coveredRight) / (1 - this.coveredRight) : 0;
    this.viewer.camera.flyTo({
      destination: Rectangle.fromDegrees(b[0] - dx, b[1] - dy, b[2] + dx + extraEast, b[3] + dy),
      duration,
    });
  }

  flyToFeature(f: Feature) {
    const g = f.geometry_geojson;
    if (!g) return;
    const pts = flatten(g);
    const b: BBox = [
      Math.min(...pts.map((p) => p[0])),
      Math.min(...pts.map((p) => p[1])),
      Math.max(...pts.map((p) => p[0])),
      Math.max(...pts.map((p) => p[1])),
    ];
    const minSpan = 0.004;
    const cx = (b[0] + b[2]) / 2;
    const cy = (b[1] + b[3]) / 2;
    const hx = Math.max((b[2] - b[0]) / 2, minSpan);
    const hy = Math.max((b[3] - b[1]) / 2, minSpan);
    this.frameBBox([cx - hx, cy - hy, cx + hx, cy + hy], 0.1, 0.8);
  }

  /** Current visible rectangle (works in 2D and 3D). */
  viewRectangle(): Rectangle | undefined {
    return this.viewer.camera.computeViewRectangle(this.viewer.scene.globe.ellipsoid);
  }

  /** Zooming out stops at about three area widths: the area and the blurred surround around it stay in view, never a
   * whole-globe view (where the surround would be stretched over half the earth). */
  setZoomOutLimit(b: BBox | null) {
    const ssc = this.viewer.scene.screenSpaceCameraController;
    if (!b) {
      ssc.maximumZoomDistance = 2.0e7;
      return;
    }
    const widthM = (b[2] - b[0]) * 111_320 * Math.cos(CMath.toRadians((b[1] + b[3]) / 2));
    ssc.maximumZoomDistance = Math.min(Math.max(3 * widthM, 50_000), 2.0e7);
  }

  /** The default view on entering a mode: 2D (north-up, straight down) framing the whole area. */
  resetView(b: BBox, data: BBox | null = null) {
    if (this.orbitAnim !== null) cancelAnimationFrame(this.orbitAnim);
    this.orbitAnim = null;
    this.lastSwitch = null;
    const camera = this.viewer.camera;
    camera.cancelFlight();
    if (this.view !== "2D") {
      this.view = "2D";
      this.applyViewConstraints();
    }
    camera.setView({ destination: Rectangle.fromDegrees(b[0], b[1], b[2], b[3]) });
    if (data) this.fitInside(data);
  }

  /** The opening view shows only real data: zoom in / slide until the whole screen lies inside ``data``
   * (zooming out and panning stay free afterwards – this is only how the map opens). */
  private fitInside(data: BBox) {
    const camera = this.viewer.camera;
    const r = camera.computeViewRectangle(this.viewer.scene.globe.ellipsoid);
    if (!r) return;
    const [w, s, e, n] = [r.west, r.south, r.east, r.north].map((v) => CMath.toDegrees(v));
    const c = camera.positionCartographic;
    let lon = CMath.toDegrees(c.longitude);
    let lat = CMath.toDegrees(c.latitude);
    // a little inside the edge, so no sliver of the surround shows
    const lim: BBox = [data[0] + 0.01, data[1] + 0.01, data[2] - 0.01, data[3] - 0.01];
    const scale = Math.max((e - w) / (lim[2] - lim[0]), (n - s) / (lim[3] - lim[1]), 1);
    const hw = (e - w) / 2 / scale;
    const hh = (n - s) / 2 / scale;
    lon = Math.min(Math.max(lon, lim[0] + hw), lim[2] - hw);
    lat = Math.min(Math.max(lat, lim[1] + hh), lim[3] - hh);
    camera.setView({
      destination: Cartesian3.fromDegrees(lon, lat, c.height / scale),
      orientation: { heading: 0, pitch: -CMath.PI_OVER_TWO, roll: 0 },
    });
  }

  /** Switch to 3D controls without moving the camera (a flight that follows sets the view, e.g. teleport). */
  enter3D() {
    if (this.view === "3D") return;
    this.view = "3D";
    this.applyViewConstraints();
  }

  /**
   * 2D ⇄ 3D as one smooth camera rotation around the point at the centre of the view: 3D tilts to an oblique 45°
   * view, 2D returns to north-up, straight down. The place on the map never changes.
   */
  async morphTo(mode: ViewMode): Promise<void> {
    if (this.view === mode) return;
    const camera = this.viewer.camera;
    const to3D = mode === "3D";
    const heading = to3D ? camera.heading : 0;
    const pitch = CMath.toRadians(to3D ? -45 : -90);
    if (to3D) {
      this.view = "3D";
      this.applyViewConstraints();
    }
    // Back to 2D without having moved: rotate around the same point, so 2D→3D→2D lands exactly where it started
    // (re-picking from the oblique view could hit a hill in front of that point).
    const same = !to3D && this.lastSwitch && Cartesian3.equalsEpsilon(camera.positionWC, this.lastSwitch.camera, 0, 0.5);
    const target = same ? this.lastSwitch!.target : this.centreTarget();
    if (target) await this.animateOrbit(target, heading, pitch, 900);
    else camera.setView({ orientation: { heading, pitch, roll: 0 } });
    this.lastSwitch = to3D && target ? { target, camera: Cartesian3.clone(camera.positionWC) } : null;
    if (!to3D) {
      this.view = "2D";
      this.applyViewConstraints();
    }
  }

  /** Rendered (visualization) terrain height – NOT authoritative. */
  renderedHeight(lon: number, lat: number): number | null {
    const h = this.viewer.scene.globe.getHeight(Cartographic.fromDegrees(lon, lat));
    return defined(h) ? (h as number) : null;
  }

  async teleport(target: LonLat, targetHeight: number, preset: CameraPreset): Promise<void> {
    const camera = this.viewer.camera;
    const range = preset === "oblique" ? 1500 : 150;
    const pitch = CMath.toRadians(preset === "oblique" ? -35 : -8);
    const center = Cartesian3.fromDegrees(target.lon, target.lat, targetHeight);
    this.setTeleportMarker(target, targetHeight);
    await new Promise<void>((resolve) =>
      camera.flyToBoundingSphere(new BoundingSphere(center, 1), {
        offset: new HeadingPitchRange(0, pitch, range),
        duration: 1.6,
        complete: () => resolve(),
        cancel: () => resolve(),
      }),
    );
    await this.waitForTiles(4000);
  }

  private waitForTiles(timeoutMs: number): Promise<void> {
    const globe = this.viewer.scene.globe;
    if (globe.tilesLoaded) return Promise.resolve();
    return new Promise((resolve) => {
      const t = setTimeout(done, timeoutMs);
      const remove = globe.tileLoadProgressEvent.addEventListener((n: number) => {
        if (n === 0) done();
      });
      function done() {
        clearTimeout(t);
        remove();
        resolve();
      }
    });
  }

  cameraLonLat(): LonLat {
    const c = this.viewer.camera.positionCartographic;
    return { lon: CMath.toDegrees(c.longitude), lat: CMath.toDegrees(c.latitude) };
  }

  /**
   * Never leave the camera below (or too close to) the terrain. Uses the highest of
   * the supplied (authoritative) ground height and the rendered surface height.
   * Returns true when the camera had to be raised.
   */
  keepCameraAboveTerrain(clearance: number, authoritativeGround: number | null = null): boolean {
    const camera = this.viewer.camera;
    const c = camera.positionCartographic;
    const rendered = this.viewer.scene.globe.getHeight(c);
    const candidates = [authoritativeGround, defined(rendered) ? (rendered as number) : null].filter(
      (v): v is number => v !== null && Number.isFinite(v),
    );
    if (!candidates.length) return false;
    const ground = Math.max(...candidates);
    if (c.height >= ground + clearance) return false;
    camera.setView({
      destination: Cartesian3.fromRadians(c.longitude, c.latitude, ground + clearance),
      orientation: { heading: camera.heading, pitch: camera.pitch, roll: 0 },
    });
    return true;
  }

  setTeleportMarker(target: LonLat | null, height = 0) {
    if (this.teleportMarker) this.viewer.entities.remove(this.teleportMarker);
    this.teleportMarker = null;
    if (!target) return;
    this.teleportMarker = this.viewer.entities.add({
      id: "teleport-target",
      position: Cartesian3.fromDegrees(target.lon, target.lat, height),
      point: {
        pixelSize: 16,
        color: Color.fromCssColorString("#e11d48"),
        outlineColor: Color.WHITE,
        outlineWidth: 3,
        heightReference: HeightReference.CLAMP_TO_GROUND,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
      },
    });
  }

  /** Measurement lines: numbered points (line.point when there are several lines), a white line, and the
   *  slope-coloured profile once computed (it replaces the white line). */
  setMeasureLines(lines: MeasureLine[]) {
    for (const e of this.measureEntities) this.viewer.entities.remove(e);
    this.measureEntities = [];
    const several = lines.length > 1;
    lines.forEach((line, li) => {
      line.points.forEach((p, i) =>
        this.measureEntities.push(
          this.viewer.entities.add({
            id: `measure:${li}:${i}`,
            position: Cartesian3.fromDegrees(p.lon, p.lat),
            point: {
              pixelSize: 9,
              color: Color.fromCssColorString("#ffffff"),
              outlineColor: Color.BLACK,
              outlineWidth: 1,
              heightReference: HeightReference.CLAMP_TO_GROUND,
              disableDepthTestDistance: Number.POSITIVE_INFINITY,
            },
            label: {
              text: several ? `${li + 1}.${i + 1}` : String(i + 1),
              font: "600 13px Heebo, Arial, sans-serif",
              fillColor: Color.WHITE,
              outlineColor: Color.BLACK,
              outlineWidth: 3,
              style: LabelStyle.FILL_AND_OUTLINE,
              pixelOffset: new Cartesian2(0, -14),
              heightReference: HeightReference.CLAMP_TO_GROUND,
              disableDepthTestDistance: Number.POSITIVE_INFINITY,
            },
          }),
        ),
      );
      const profile = line.profile;
      if (profile && profile.samples.length >= 2) {
        slopeRuns(profile.slopes).forEach((run, i) => {
          const pts = profile.samples.slice(run.from, run.to + 1);
          this.measureEntities.push(
            this.viewer.entities.add({
              id: `measure:slope:${li}:${i}`,
              polyline: {
                positions: toCartesians(pts.map((p) => [p.lon, p.lat] as Position)),
                width: 5,
                material: Color.fromCssColorString(SLOPE_CLASSES[run.classIndex].color),
                clampToGround: true,
              },
            }),
          );
        });
      } else if (line.points.length >= 2) {
        this.measureEntities.push(
          this.viewer.entities.add({
            id: `measure:line:${li}`,
            polyline: {
              positions: toCartesians(line.points.map((p) => [p.lon, p.lat] as Position)),
              width: 2,
              material: Color.fromCssColorString("#ffffff"),
              clampToGround: true,
            },
          }),
        );
      }
    });
  }

  // --- picking ------------------------------------------------------------------

  pickLonLat(pos: Cartesian2): LonLat | null {
    const scene = this.viewer.scene;
    let cart: Cartesian3 | undefined;
    if (scene.mode === SceneMode.SCENE3D) {
      const ray = this.viewer.camera.getPickRay(pos);
      if (ray) cart = scene.globe.pick(ray, scene);
    }
    cart ??= this.viewer.camera.pickEllipsoid(pos, scene.globe.ellipsoid);
    if (!cart) return null;
    const c = Cartographic.fromCartesian(cart);
    return { lon: CMath.toDegrees(c.longitude), lat: CMath.toDegrees(c.latitude) };
  }

  private pickHandle(pos: Cartesian2): HandleHit {
    const picked = this.viewer.scene.pick(pos);
    const id = picked?.id instanceof Entity ? picked.id.id : undefined;
    if (typeof id !== "string" || !id.startsWith("handle:")) return null;
    const [, type, index] = id.split(":");
    return { type: type as "v" | "m", index: Number(index) };
  }

  private hitAt(pos: Cartesian2): MapHit {
    const picked = this.viewer.scene.pick(pos);
    const id = picked?.id instanceof Entity ? picked.id.id : undefined;
    let featureId: string | null = null;
    if (typeof id === "string" && id.startsWith("feature:")) featureId = id.split(":")[1];
    const handle = this.pickHandle(pos);
    const position = this.pickLonLat(pos);
    let metersPerPixel: number | null = null;
    const b = this.pickLonLat(new Cartesian2(pos.x + 10, pos.y));
    if (position && b) {
      metersPerPixel =
        Cartesian3.distance(Cartesian3.fromDegrees(position.lon, position.lat), Cartesian3.fromDegrees(b.lon, b.lat)) / 10;
    }
    return { featureId, handle, position, metersPerPixel };
  }

  private handleMove(pos: Cartesian2) {
    const ll = this.pickLonLat(pos);
    if (this.dragIndex !== null && ll) this.cb.onDrag(this.dragIndex, ll);
    this.cb.onCursor(ll ? { ...ll, displayHeight: this.renderedHeight(ll.lon, ll.lat) } : null);
  }

  private updateScale() {
    const canvas = this.viewer.scene.canvas;
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    const pixels = 100;
    const a = this.pickLonLat(new Cartesian2(w / 2 - pixels / 2, h - 30));
    const b = this.pickLonLat(new Cartesian2(w / 2 + pixels / 2, h - 30));
    if (!a || !b) return this.cb.onScale(null);
    const ca = Cartographic.fromDegrees(a.lon, a.lat);
    const cbb = Cartographic.fromDegrees(b.lon, b.lat);
    const meters = Cartesian3.distance(Cartographic.toCartesian(ca), Cartographic.toCartesian(cbb));
    this.cb.onScale({ meters, pixels });
  }
}

function toCartesians(coords: Position[]): Cartesian3[] {
  return Cartesian3.fromDegreesArray(coords.flatMap((c) => [c[0], c[1]]));
}

function flatten(g: GeoJsonGeometry): Position[] {
  switch (g.type) {
    case "Point":
      return [g.coordinates];
    case "MultiPoint":
    case "LineString":
      return g.coordinates;
    case "MultiLineString":
    case "Polygon":
      return g.coordinates.flat();
    case "MultiPolygon":
      return g.coordinates.flat(2);
  }
}
