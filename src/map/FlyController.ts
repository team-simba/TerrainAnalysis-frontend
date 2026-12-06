/**
 * Unity-style "scene view" flight for the Cesium camera.
 *
 *   Right mouse button (hold) + move  → look around (pointer lock while held)
 *   W / S  or ↑ / ↓                    → forward / back (along view direction)
 *   A / D  or ← / →                    → strafe left / right
 *   E / Q                              → up / down (world up)
 *   Shift                              → ×4 speed     Ctrl → ×0.25 speed
 *   Right button held + mouse wheel    → zoom in/out along the view direction
 *   Left button drag                   → pan (Cesium)
 *   Middle button (wheel) held + drag  → orbit / tilt around the point under the cursor (Cesium)
 *
 * Speed scales with height above the terrain, motion is smoothed (acceleration/damping) and the
 * camera never goes below the rendered surface. Left clicks stay available for tools/selection.
 */
import {
  CameraEventType,
  Cartesian3,
  Cartographic,
  KeyboardEventModifier,
  Math as CMath,
  defined,
  type Viewer,
} from "cesium";

export interface FlyState {
  speed: number; // m/s (current)
  speedFactor: number;
  agl: number | null; // metres above rendered ground
}

const MOUSE_SENSITIVITY = 0.0022; // rad / px
const MIN_CLEARANCE = 2; // m above ground
const KEYMAP: Record<string, "f" | "b" | "l" | "r" | "u" | "d"> = {
  KeyW: "f", ArrowUp: "f", KeyS: "b", ArrowDown: "b",
  KeyA: "l", ArrowLeft: "l", KeyD: "r", ArrowRight: "r",
  KeyE: "u", PageUp: "u", KeyQ: "d", PageDown: "d",
};

function isTyping(e: Event): boolean {
  const t = e.target as HTMLElement | null;
  return !!t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable);
}

export class FlyController {
  private active = new Set<string>();
  private shift = false;
  private ctrl = false;
  private looking = false;
  private lookMoved = false;
  private panning = false;
  private velocity = new Cartesian3(0, 0, 0);
  private removeTick: (() => void) | null = null;
  private lastTime = 0;
  private lastEmit = 0;
  speedFactor = 1;
  enabled = false;

  constructor(
    private viewer: Viewer,
    private onState: (s: FlyState) => void,
  ) {}

  /**
   * Default 3D navigation. Cesium keeps left-drag pan, wheel zoom-to-cursor and middle/Ctrl-drag tilt;
   * this controller adds right-button look (pointer lock) and WASD/QE flight on top.
   */
  enable() {
    if (this.enabled) return;
    this.enabled = true;
    const canvas = this.viewer.scene.canvas;
    const ssc = this.viewer.scene.screenSpaceCameraController;
    this.savedZoom = ssc.zoomEventTypes;
    this.savedTilt = ssc.tiltEventTypes;
    this.savedRotate = ssc.rotateEventTypes;
    ssc.rotateEventTypes = [CameraEventType.LEFT_DRAG];
    ssc.zoomEventTypes = [CameraEventType.WHEEL, CameraEventType.PINCH]; // right-drag is ours (look)
    ssc.tiltEventTypes = [
      CameraEventType.MIDDLE_DRAG, // orbit / tilt
      CameraEventType.PINCH,
      { eventType: CameraEventType.LEFT_DRAG, modifier: KeyboardEventModifier.CTRL },
    ];
    canvas.addEventListener("pointerdown", this.onDown);
    window.addEventListener("pointerup", this.onUp);
    window.addEventListener("pointermove", this.onMove);
    canvas.addEventListener("contextmenu", this.onContext);
    // capture: runs before Cesium's wheel handler so the wheel can change speed while looking
    canvas.addEventListener("wheel", this.onWheel, { passive: false, capture: true });
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
    this.lastTime = performance.now();
    this.removeTick = this.viewer.scene.preUpdate.addEventListener(() => this.tick());
    this.viewer.scene.requestRender();
  }

  disable() {
    if (!this.enabled) return;
    this.enabled = false;
    const canvas = this.viewer.scene.canvas;
    canvas.removeEventListener("pointerdown", this.onDown);
    window.removeEventListener("pointerup", this.onUp);
    window.removeEventListener("pointermove", this.onMove);
    canvas.removeEventListener("contextmenu", this.onContext);
    canvas.removeEventListener("wheel", this.onWheel, { capture: true });
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
    this.removeTick?.();
    this.removeTick = null;
    this.active.clear();
    this.looking = this.panning = false;
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    Cartesian3.ZERO.clone(this.velocity);
    const ssc = this.viewer.scene.screenSpaceCameraController;
    if (this.savedZoom) ssc.zoomEventTypes = this.savedZoom;
    if (this.savedTilt) ssc.tiltEventTypes = this.savedTilt;
    if (this.savedRotate) ssc.rotateEventTypes = this.savedRotate;
  }

  private savedZoom: typeof this.viewer.scene.screenSpaceCameraController.zoomEventTypes | null = null;
  private savedTilt: typeof this.viewer.scene.screenSpaceCameraController.tiltEventTypes | null = null;
  private savedRotate: typeof this.viewer.scene.screenSpaceCameraController.rotateEventTypes | null = null;

  // --- input ------------------------------------------------------------------------

  private onContext = (e: Event) => e.preventDefault();

  private onDown = (e: PointerEvent) => {
    if (e.button === 2) {
      this.looking = true;
      this.lookMoved = false;
      const canvas = this.viewer.scene.canvas;
      canvas.requestPointerLock?.()?.catch?.(() => undefined);
      e.preventDefault();
    }
  };

  private onUp = (e: PointerEvent) => {
    if (e.button === 2) {
      this.looking = false;
      if (document.pointerLockElement === this.viewer.scene.canvas) document.exitPointerLock();
    } else if (e.button === 1) this.panning = false;
  };

  private onMove = (e: PointerEvent) => {
    const camera = this.viewer.camera;
    if (this.looking) {
      if (Math.abs(e.movementX) + Math.abs(e.movementY) > 2) this.lookMoved = true;
      const heading = camera.heading + e.movementX * MOUSE_SENSITIVITY;
      const pitch = CMath.clamp(camera.pitch - e.movementY * MOUSE_SENSITIVITY, -CMath.PI_OVER_TWO + 0.01, CMath.PI_OVER_TWO - 0.01);
      camera.setView({ orientation: { heading, pitch, roll: 0 } });
    } else if (this.panning) {
      const step = this.baseSpeed() * 0.004;
      camera.moveLeft(e.movementX * step);
      camera.moveUp(e.movementY * step);
      this.clampToGround();
    }
  };

  private onWheel = (e: WheelEvent) => {
    if (!this.looking) return; // normal wheel = Cesium zoom to cursor
    // While looking (right button held): zoom in/out along the current view direction.
    e.preventDefault();
    e.stopImmediatePropagation();
    const notches = CMath.clamp(-e.deltaY / 100, -5, 5);
    const step = Math.max(this.agl() ?? this.viewer.camera.positionCartographic.height, 10) * 0.15;
    this.viewer.camera.move(this.viewer.camera.directionWC, notches * step);
    this.clampToGround();
    this.emit(true);
  };

  private onKeyDown = (e: KeyboardEvent) => {
    if (isTyping(e) || e.ctrlKey && e.code === "KeyZ") return;
    this.shift = e.shiftKey;
    this.ctrl = e.ctrlKey;
    if (KEYMAP[e.code]) {
      this.active.add(e.code);
      e.preventDefault();
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.shift = e.shiftKey;
    this.ctrl = e.ctrlKey;
    this.active.delete(e.code);
  };

  private onBlur = () => {
    this.active.clear();
    this.looking = this.panning = false;
  };

  /** True when the last right-button press was used to look around (not a click). */
  wasLookDrag(): boolean {
    return this.lookMoved;
  }

  // --- motion -----------------------------------------------------------------------

  private groundHeight(c: Cartographic): number | null {
    const h = this.viewer.scene.globe.getHeight(c);
    return defined(h) ? (h as number) : null;
  }

  agl(): number | null {
    const c = this.viewer.camera.positionCartographic;
    const g = this.groundHeight(c);
    return g === null ? null : c.height - g;
  }

  /** Base speed in m/s: proportional to height above ground (fast high up, precise near the ground). */
  baseSpeed(): number {
    const agl = this.agl() ?? this.viewer.camera.positionCartographic.height;
    // about ×1.7 of the first tuning (users found it slow), at least 15 m/s near the ground
    return CMath.clamp(Math.max(agl, 1) * 1.5, 15, 10000) * this.speedFactor;
  }

  private tick() {
    const now = performance.now();
    const dt = Math.min((now - this.lastTime) / 1000, 0.1);
    this.lastTime = now;
    const camera = this.viewer.camera;
    const dir = { f: 0, r: 0, u: 0 };
    for (const code of this.active) {
      const k = KEYMAP[code];
      if (k === "f") dir.f += 1;
      if (k === "b") dir.f -= 1;
      if (k === "r") dir.r += 1;
      if (k === "l") dir.r -= 1;
      if (k === "u") dir.u += 1;
      if (k === "d") dir.u -= 1;
    }
    const speed = this.baseSpeed() * (this.shift ? 4 : 1) * (this.ctrl ? 0.25 : 1);
    const up = this.viewer.scene.globe.ellipsoid.geodeticSurfaceNormal(camera.positionWC, new Cartesian3());
    const target = new Cartesian3(0, 0, 0);
    const tmp = new Cartesian3();
    Cartesian3.add(target, Cartesian3.multiplyByScalar(camera.directionWC, dir.f, tmp), target);
    Cartesian3.add(target, Cartesian3.multiplyByScalar(camera.rightWC, dir.r, tmp), target);
    Cartesian3.add(target, Cartesian3.multiplyByScalar(up, dir.u, tmp), target);
    const len = Cartesian3.magnitude(target);
    if (len > 0) Cartesian3.multiplyByScalar(target, speed / len, target);
    // exponential smoothing → acceleration on start, gentle braking on release
    const k = 1 - Math.exp(-dt * (len > 0 ? 6 : 9));
    Cartesian3.lerp(this.velocity, target, k, this.velocity);
    const moving = Cartesian3.magnitude(this.velocity);
    if (moving > 0.01) {
      const delta = Cartesian3.multiplyByScalar(this.velocity, dt, new Cartesian3());
      camera.position = Cartesian3.add(camera.position, delta, new Cartesian3());
    } else if (moving > 0) {
      Cartesian3.ZERO.clone(this.velocity);
    }
    // Every frame (not only while moving): finer terrain tiles keep loading and may raise the surface.
    this.clampToGround();
    this.emit(false, moving);
  }

  private clampToGround() {
    const camera = this.viewer.camera;
    const c = camera.positionCartographic;
    const g = this.groundHeight(c);
    if (g !== null && c.height < g + MIN_CLEARANCE) {
      camera.setView({
        destination: Cartesian3.fromRadians(c.longitude, c.latitude, g + MIN_CLEARANCE),
        orientation: { heading: camera.heading, pitch: camera.pitch, roll: 0 },
      });
    }
  }

  private emit(force: boolean, speed = Cartesian3.magnitude(this.velocity)) {
    const now = performance.now();
    if (!force && now - this.lastEmit < 150) return;
    this.lastEmit = now;
    this.onState({ speed, speedFactor: this.speedFactor, agl: this.agl() });
  }
}
