/**
 * DrawingToolEngine – reusable state machine for Point / Line / Polygon / LinePoint tools.
 *
 * - Pure TypeScript: no React, no Cesium. Persistence is injected (backend API in the app,
 *   an in-memory fake in tests).
 * - Every persisted change is a Command on a global undo/redo stack. Deleted features are
 *   re-created with the SAME stable id on undo, so references (line points → line) survive.
 * - While drawing, undo removes the last draft vertex; cancel discards the draft.
 */
import type { Feature, Position, Role } from "../../api/types";
import { editableVertices, minVertices, toWkt, validateDraft, type DrawKind } from "./geometry";

export type ToolKind = DrawKind | "LinePoint";

export interface CreateInput {
  id: string;
  role: Role;
  label: string;
  wkt: string;
  simulation_area_id: string | null;
  parent_feature_id: string | null;
  properties: Record<string, unknown>;
  snap_to_parent?: boolean;
  snap_tolerance_m?: number;
  /** Undo of a delete: import provenance / original text to put back. */
  restore?: {
    original_wkt: string | null;
    source_crs: string;
    import_batch_id: string | null;
    source_sheet: string | null;
    source_row: number | null;
    validation_messages?: unknown[];
  };
}

export interface PatchInput {
  wkt?: string;
  label?: string;
  properties?: Record<string, unknown>;
  snap_tolerance_m?: number;
}

export interface Persistence {
  create(input: CreateInput): Promise<Feature>;
  update(id: string, patch: PatchInput): Promise<Feature>;
  remove(id: string): Promise<void>;
}

export interface EngineHooks {
  onUpsert(f: Feature): void;
  onRemove(id: string): void;
  /** Current features (used to snapshot children before a delete). */
  getFeatures(): Feature[];
}

export type SaveStatus = "idle" | "saving" | "saved" | "error";

export interface DrawingState {
  mode: "idle" | "drawing" | "editing";
  tool: ToolKind | null;
  /** Draft vertices (drawing) or working vertices (editing). */
  vertices: Position[];
  cursor: Position | null;
  editing: { featureId: string; kind: DrawKind; original: Position[]; isLinePoint: boolean } | null;
  /** Target line for the LinePoint tool. */
  lineId: string | null;
  draftError: string | null;
  saveStatus: SaveStatus;
  lastError: string | null;
  canUndo: boolean;
  canRedo: boolean;
  undoLabel: string | null;
  redoLabel: string | null;
}

interface Command {
  label: string;
  run(): Promise<void>;
  revert(): Promise<void>;
}

const LABELS: Record<ToolKind, string> = { Point: "נקודה", LineString: "קו", Polygon: "פוליגון", LinePoint: "נקודה על קו" };

export function newId(): string {
  const c = globalThis.crypto;
  if (c?.randomUUID) return c.randomUUID().replace(/-/g, "");
  return Array.from({ length: 32 }, () => Math.floor(Math.random() * 16).toString(16)).join("");
}

type Listener = (s: DrawingState) => void;

export interface DrawContext {
  areaId: string | null;
  role: Role;
  /** Extra properties stamped on new features (e.g. attempt_id / question_key for student answers). */
  properties?: Record<string, unknown>;
  /** Optional label prefix (e.g. "תשובה"). */
  labelPrefix?: string;
}

export class DrawingEngine {
  private undoStack: Command[] = [];
  private redoStack: Command[] = [];
  private listeners = new Set<Listener>();
  private counters: Record<string, number> = {};
  private busy = false;
  /** All persistence operations run strictly in order; nothing is dropped while a save is in flight. */
  private queue: Promise<unknown> = Promise.resolve();
  state: DrawingState = {
    mode: "idle",
    tool: null,
    vertices: [],
    cursor: null,
    editing: null,
    lineId: null,
    draftError: null,
    saveStatus: "idle",
    lastError: null,
    canUndo: false,
    canRedo: false,
    undoLabel: null,
    redoLabel: null,
  };

  constructor(
    private persistence: Persistence,
    private hooks: EngineHooks,
    private context: () => DrawContext = () => ({ areaId: null, role: "annotation" }),
  ) {}

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  private set(patch: Partial<DrawingState>) {
    this.state = {
      ...this.state,
      ...patch,
      canUndo: this.undoStack.length > 0,
      canRedo: this.redoStack.length > 0,
      undoLabel: this.undoStack.at(-1)?.label ?? null,
      redoLabel: this.redoStack.at(-1)?.label ?? null,
    };
    for (const l of this.listeners) l(this.state);
  }

  get isBusy() {
    return this.busy;
  }

  // --- activation ------------------------------------------------------------------

  activate(tool: ToolKind) {
    if (this.state.mode === "editing") this.cancelEdit();
    this.set({ mode: "drawing", tool, vertices: [], cursor: null, draftError: null, lineId: null });
  }

  deactivate() {
    if (this.state.mode === "editing") this.cancelEdit();
    this.set({ mode: "idle", tool: null, vertices: [], cursor: null, draftError: null, lineId: null });
  }

  setLineTarget(lineId: string | null) {
    this.set({ lineId });
  }

  // --- drawing ---------------------------------------------------------------------

  moveCursor(p: Position | null) {
    if (this.state.mode === "drawing") this.set({ cursor: p });
  }

  /** Add a vertex (or place the point). Point and LinePoint are persisted immediately. */
  async addVertex(p: Position, opts: { snapToleranceM?: number; lineId?: string } = {}): Promise<Feature | null> {
    const { mode, tool } = this.state;
    if (mode !== "drawing" || !tool) return null;
    if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) return null;
    if (tool === "Point") return this.persistNew("Point", [p]);
    if (tool === "LinePoint") {
      const lineId = opts.lineId ?? this.state.lineId;
      if (!lineId) {
        this.set({ draftError: "יש לבחור קו (לחיצה סמוך לקו)" });
        return null;
      }
      return this.persistNew("Point", [p], { parentId: lineId, snapToleranceM: opts.snapToleranceM });
    }
    const vertices = [...this.state.vertices, p];
    this.set({ vertices, draftError: null });
    return null;
  }

  removeLastVertex() {
    if (this.state.mode !== "drawing" || !this.state.vertices.length) return;
    this.set({ vertices: this.state.vertices.slice(0, -1), draftError: null });
  }

  cancelDraft() {
    if (this.state.mode === "drawing") this.set({ vertices: [], cursor: null, draftError: null });
  }

  /** Finish a line/polygon draft. `dropLast` removes the duplicate vertex of a double-click. */
  async finish(opts: { dropLast?: boolean } = {}): Promise<Feature | null> {
    const { mode, tool } = this.state;
    if (mode !== "drawing" || (tool !== "LineString" && tool !== "Polygon")) return null;
    let vertices = this.state.vertices;
    if (opts.dropLast && vertices.length > 1) vertices = vertices.slice(0, -1);
    const err = validateDraft(tool, vertices);
    if (err) {
      this.set({ vertices, draftError: err });
      return null;
    }
    const f = await this.persistNew(tool, vertices);
    if (f) this.set({ vertices: [], cursor: null, draftError: null });
    return f;
  }

  private nextLabel(tool: ToolKind) {
    this.counters[tool] = (this.counters[tool] ?? 0) + 1;
    return `${LABELS[tool]} ${this.counters[tool]}`;
  }

  private async persistNew(
    kind: DrawKind,
    vertices: Position[],
    lp?: { parentId: string; snapToleranceM?: number },
  ): Promise<Feature | null> {
    const ctx = this.context();
    const input: CreateInput = {
      id: newId(),
      role: ctx.role,
      label: (ctx.labelPrefix ? `${ctx.labelPrefix} – ` : "") + this.nextLabel(lp ? "LinePoint" : kind),
      wkt: toWkt(kind, vertices),
      simulation_area_id: ctx.areaId,
      parent_feature_id: lp?.parentId ?? null,
      properties: { ...(ctx.properties ?? {}), ...(lp ? { kind: "line_point" } : {}) },
      ...(lp ? { snap_to_parent: true, snap_tolerance_m: lp.snapToleranceM } : {}),
    };
    let created: Feature | null = null;
    let current = input;
    const ok = await this.execute({
      label: `יצירת ${input.label}`,
      run: async () => {
        created = await this.persistence.create(current);
        // Redo must recreate the exact stored geometry (e.g. the snapped line point).
        current = { ...current, ...snapshotCreate(created), snap_to_parent: false };
        this.hooks.onUpsert(created);
      },
      revert: async () => {
        await this.persistence.remove(input.id);
        this.hooks.onRemove(input.id);
      },
    });
    return ok ? created : null;
  }

  // --- editing ---------------------------------------------------------------------

  canEdit(f: Feature): boolean {
    return (
      !f.properties?.locked &&
      !!f.geometry_geojson &&
      !!editableVertices(f.geometry_geojson)
    );
  }

  beginEdit(f: Feature): boolean {
    if (!this.canEdit(f)) return false;
    const ev = editableVertices(f.geometry_geojson!)!;
    this.set({
      mode: "editing",
      tool: null,
      vertices: ev.vertices,
      cursor: null,
      draftError: null,
      editing: { featureId: f.id, kind: ev.kind, original: ev.vertices, isLinePoint: f.properties?.kind === "line_point" },
    });
    return true;
  }

  moveVertex(i: number, p: Position) {
    if (this.state.mode !== "editing" || i < 0 || i >= this.state.vertices.length) return;
    const vertices = this.state.vertices.slice();
    vertices[i] = p;
    this.set({ vertices, draftError: validateDraft(this.state.editing!.kind, vertices) });
  }

  /** Insert a vertex after index i (lines and polygons only). */
  insertVertex(after: number, p: Position) {
    const ed = this.state.editing;
    if (this.state.mode !== "editing" || !ed || ed.kind === "Point") return;
    const vertices = [...this.state.vertices.slice(0, after + 1), p, ...this.state.vertices.slice(after + 1)];
    this.set({ vertices, draftError: validateDraft(ed.kind, vertices) });
  }

  removeVertex(i: number) {
    const ed = this.state.editing;
    if (this.state.mode !== "editing" || !ed) return;
    if (this.state.vertices.length <= minVertices(ed.kind)) {
      this.set({ draftError: `לא ניתן להסיר – נדרשים לפחות ${minVertices(ed.kind)} קודקודים` });
      return;
    }
    const vertices = this.state.vertices.filter((_, k) => k !== i);
    this.set({ vertices, draftError: validateDraft(ed.kind, vertices) });
  }

  cancelEdit() {
    if (this.state.mode !== "editing") return;
    this.set({ mode: "idle", vertices: [], editing: null, draftError: null });
  }

  async commitEdit(opts: { snapToleranceM?: number } = {}): Promise<Feature | null> {
    const ed = this.state.editing;
    if (this.state.mode !== "editing" || !ed) return null;
    const err = validateDraft(ed.kind, this.state.vertices);
    if (err) {
      this.set({ draftError: err });
      return null;
    }
    const before = toWkt(ed.kind, ed.original);
    const after = toWkt(ed.kind, this.state.vertices);
    if (before === after) {
      this.cancelEdit();
      return null;
    }
    const f = await this.updateCommand(ed.featureId, `עריכת גאומטריה`, { wkt: before, snap_tolerance_m: 1000 }, {
      wkt: after,
      snap_tolerance_m: opts.snapToleranceM,
    });
    if (f) this.set({ mode: "idle", vertices: [], editing: null, draftError: null });
    return f;
  }

  async rename(f: Feature, label: string): Promise<Feature | null> {
    const trimmed = label.trim();
    if (!trimmed || trimmed === f.label) return null;
    return this.updateCommand(f.id, `שינוי שם ל"${trimmed}"`, { label: f.label }, { label: trimmed });
  }

  private linePointsOf(fs: Feature[]): Feature[] {
    const ids = new Set(fs.filter((f) => f.geometry_type === "LineString").map((f) => f.id));
    if (!ids.size) return [];
    return this.hooks.getFeatures().filter((p) => p.properties?.kind === "line_point" && p.parent_feature_id && ids.has(p.parent_feature_id));
  }

  /** The drawing context new objects get (role, area, properties such as the layer). */
  currentContext(): DrawContext {
    return this.context();
  }

  /** Move an object to a layer (null = no layer) – one undoable command. */
  async setLayer(f: Feature, layerId: string | null, layerName = ""): Promise<Feature | null> {
    // a line takes its points along (a point on a line is always in the line's layer)
    if (this.linePointsOf([f]).length) {
      await this.setLayerMany([f], layerId, layerName);
      return null;
    }
    const current = typeof f.properties?.layer_id === "string" ? f.properties.layer_id : null;
    if (current === layerId) return null;
    const { layer_id: _old, ...rest } = f.properties ?? {};
    const after = layerId ? { ...rest, layer_id: layerId } : rest;
    return this.updateCommand(f.id, layerId ? `העברה לשכבה "${layerName}"` : "הוצאה מהשכבה", { properties: { ...f.properties } }, {
      properties: after,
    });
  }

  private async updateCommand(id: string, label: string, before: PatchInput, after: PatchInput): Promise<Feature | null> {
    let result: Feature | null = null;
    const ok = await this.execute({
      label,
      run: async () => {
        result = await this.persistence.update(id, after);
        this.hooks.onUpsert(result);
      },
      revert: async () => {
        const f = await this.persistence.update(id, before);
        this.hooks.onUpsert(f);
      },
    });
    return ok ? result : null;
  }

  // --- deletion --------------------------------------------------------------------

  async remove(f: Feature): Promise<boolean> {
    if (f.properties?.locked) return false;
    const all = this.hooks.getFeatures();
    const collect = (pid: string): Feature[] =>
      all.filter((c) => c.parent_feature_id === pid).flatMap((c) => [c, ...collect(c.id)]);
    const snapshots = [f, ...collect(f.id)];
    return this.execute({
      label: `מחיקת ${f.label}`,
      run: async () => {
        await this.persistence.remove(f.id);
        for (const s of snapshots) this.hooks.onRemove(s.id);
      },
      revert: async () => {
        for (const s of snapshots) {
          const restored = await this.persistence.create(snapshotCreate(s));
          this.hooks.onUpsert(restored);
        }
      },
    });
  }

  /** Delete several objects (and their line points) as ONE undoable command. */
  async removeMany(fs: Feature[]): Promise<boolean> {
    const targets = fs.filter((f) => !f.properties?.locked);
    if (!targets.length) return false;
    const all = this.hooks.getFeatures();
    const collect = (pid: string): Feature[] =>
      all.filter((c) => c.parent_feature_id === pid).flatMap((c) => [c, ...collect(c.id)]);
    const ids = new Set(targets.map((f) => f.id));
    // a child whose parent is also deleted goes with the parent (deleting it first would break the parent's undo)
    const roots = targets.filter((f) => !f.parent_feature_id || !ids.has(f.parent_feature_id));
    const snapshots = roots.flatMap((f) => [f, ...collect(f.id)]);
    return this.execute({
      label: `מחיקת ${roots.length} אובייקטים`,
      run: async () => {
        for (const f of roots) {
          await this.persistence.remove(f.id);
          for (const s of [f, ...collect(f.id)]) this.hooks.onRemove(s.id);
        }
      },
      revert: async () => {
        for (const s of snapshots) {
          const restored = await this.persistence.create(snapshotCreate(s));
          this.hooks.onUpsert(restored);
        }
      },
    });
  }

  /** Move several objects to a layer (null = no layer) as ONE undoable command. */
  async setLayerMany(fs: Feature[], layerId: string | null, layerName = ""): Promise<boolean> {
    const lines = new Set(fs.map((f) => f.id));
    // line points follow their line: never moved alone, always moved with it
    const own = fs.filter((f) => f.properties?.kind !== "line_point" || (f.parent_feature_id && lines.has(f.parent_feature_id)));
    const withPoints = [...own, ...this.linePointsOf(own).filter((p) => !own.some((o) => o.id === p.id))];
    const targets = withPoints.filter((f) => (typeof f.properties?.layer_id === "string" ? f.properties.layer_id : null) !== layerId);
    if (!targets.length) return false;
    const before = targets.map((f) => ({ id: f.id, properties: { ...f.properties } }));
    const after = targets.map((f) => {
      const { layer_id: _old, ...rest } = f.properties ?? {};
      return { id: f.id, properties: layerId ? { ...rest, layer_id: layerId } : rest };
    });
    const apply = async (list: { id: string; properties: Record<string, unknown> }[]) => {
      for (const p of list) this.hooks.onUpsert(await this.persistence.update(p.id, { properties: p.properties }));
    };
    return this.execute({
      label: layerId ? `העברת ${targets.length} אובייקטים לשכבה "${layerName}"` : `הוצאת ${targets.length} אובייקטים מהשכבה`,
      run: () => apply(after),
      revert: () => apply(before),
    });
  }

  // --- undo / redo -----------------------------------------------------------------

  async undo(): Promise<void> {
    if (this.state.mode === "drawing" && this.state.vertices.length) return this.removeLastVertex();
    if (this.state.mode === "editing") return this.cancelEdit();
    await this.enqueue(async () => {
      const cmd = this.undoStack.at(-1);
      if (!cmd) return;
      if (await this.guard(() => cmd.revert())) {
        this.undoStack.pop();
        this.redoStack.push(cmd);
        this.set({});
      }
    });
  }

  async redo(): Promise<void> {
    if (this.state.mode === "editing") return;
    await this.enqueue(async () => {
      const cmd = this.redoStack.at(-1);
      if (!cmd) return;
      if (await this.guard(() => cmd.run())) {
        this.redoStack.pop();
        this.undoStack.push(cmd);
        this.set({});
      }
    });
  }

  clearHistory() {
    this.undoStack = [];
    this.redoStack = [];
    this.set({ mode: "idle", tool: null, vertices: [], editing: null, lineId: null, draftError: null });
  }

  private enqueue<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.queue.then(fn, fn);
    this.queue = next.catch(() => undefined);
    return next;
  }

  private execute(cmd: Command): Promise<boolean> {
    return this.enqueue(async () => {
      if (await this.guard(() => cmd.run())) {
        this.undoStack.push(cmd);
        this.redoStack = [];
        this.set({});
        return true;
      }
      return false;
    });
  }

  /** Resolves when all queued operations have finished. */
  idle(): Promise<void> {
    return this.queue.then(() => undefined);
  }

  private async guard(fn: () => Promise<void>): Promise<boolean> {
    this.busy = true;
    this.set({ saveStatus: "saving", lastError: null });
    try {
      await fn();
      this.set({ saveStatus: "saved" });
      return true;
    } catch (e) {
      this.set({ saveStatus: "error", lastError: e instanceof Error ? e.message : String(e) });
      return false;
    } finally {
      this.busy = false;
    }
  }
}

/** Create-input that reproduces a stored feature exactly (same id, normalized geometry). */
export function snapshotCreate(f: Feature): CreateInput {
  return {
    id: f.id,
    role: f.role,
    label: f.label,
    wkt: f.geometry_wkt ?? "",
    simulation_area_id: f.simulation_area_id,
    parent_feature_id: f.parent_feature_id,
    properties: { ...f.properties },
    restore: {
      original_wkt: f.original_wkt,
      source_crs: f.source_crs,
      import_batch_id: f.import_batch_id,
      source_sheet: f.source_sheet,
      source_row: f.source_row,
      ...(f.geometry_wkt ? {} : { validation_messages: f.validation_messages }),
    },
  };
}
