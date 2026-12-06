/**
 * Layers of the open area: named groups of objects that are shown / hidden together.
 *
 * The server stores the layers; an object's layer is `properties.layer_id` (changed through the DrawingEngine, so it
 * is undoable). Which layers are hidden – and the layer new drawings go to – is a view setting of this browser,
 * remembered per area.
 *
 * A user's layers belong to this device (free analysis, tutorial). The instructor's layers for exam material are
 * shared: used in instructor mode, and in an exam so its objects keep their style (D-069).
 */
import { api, ApiError } from "../api/client";
import type { Feature, Layer, LayerScope, LayerStyle } from "../api/types";
import { useApp, type AppMode } from "./appStore";

export const layerScope = (mode: AppMode): LayerScope => (mode === "admin" || mode === "exam" ? "shared" : "personal");

/** Pseudo layer id for objects that are in no layer. */
export const NO_LAYER = "__none__";

const key = (areaId: string) => {
  const scope = layerScope(useApp.getState().mode);
  return scope === "personal" ? `ta.layers.${areaId}` : `ta.layers.${areaId}.${scope}`;
};

interface Saved {
  hidden: string[];
  active: string | null;
}

function load(areaId: string): Saved {
  try {
    const raw = localStorage.getItem(key(areaId));
    if (raw) {
      const v = JSON.parse(raw) as Partial<Saved>;
      return { hidden: Array.isArray(v.hidden) ? v.hidden : [], active: typeof v.active === "string" ? v.active : null };
    }
  } catch {
    /* storage unavailable: defaults */
  }
  return { hidden: [], active: null };
}

function save() {
  const st = useApp.getState();
  const areaId = st.activeArea?.id;
  if (!areaId) return;
  try {
    localStorage.setItem(key(areaId), JSON.stringify({ hidden: [...st.hiddenLayerIds], active: st.activeLayerId }));
  } catch {
    /* ignore */
  }
}

export function layerOf(f: Feature): string {
  const id = f.properties?.layer_id;
  return typeof id === "string" ? id : NO_LAYER;
}

/** False when the object's layer is hidden (objects of a deleted layer count as "no layer"). */
export function inVisibleLayer(f: Feature, hidden: Set<string>, layers: Layer[]): boolean {
  if (!hidden.size) return true;
  const id = layerOf(f);
  const known = id === NO_LAYER || layers.some((l) => l.id === id);
  return !hidden.has(known ? id : NO_LAYER);
}

const err = (e: unknown) => useApp.getState().notify("error", e instanceof ApiError ? e.message : String(e));

export async function loadLayers(areaId: string | null) {
  if (!areaId) {
    useApp.setState({ layers: [], hiddenLayerIds: new Set(), activeLayerId: null });
    return;
  }
  try {
    const scope = layerScope(useApp.getState().mode);
    const layers = await api.listLayers(areaId, scope);
    const now = useApp.getState();
    if (now.activeArea?.id !== areaId || layerScope(now.mode) !== scope) return;
    const saved = load(areaId);
    const ids = new Set(layers.map((l) => l.id));
    useApp.setState({
      layers,
      hiddenLayerIds: new Set(saved.hidden.filter((h) => h === NO_LAYER || ids.has(h))),
      // new objects go to a layer from the start: the saved choice, else the first layer ("שכבה 1")
      activeLayerId: saved.active && ids.has(saved.active) ? saved.active : (layers[0]?.id ?? null),
    });
  } catch (e) {
    err(e);
  }
}

export async function addLayer(name: string): Promise<Layer | null> {
  const areaId = useApp.getState().activeArea?.id;
  if (!areaId || !name.trim()) return null;
  try {
    const layer = await api.createLayer(areaId, name.trim(), layerScope(useApp.getState().mode));
    useApp.setState({ layers: [...useApp.getState().layers, layer], activeLayerId: layer.id });
    save();
    return layer;
  } catch (e) {
    err(e);
    return null;
  }
}

export async function renameLayer(id: string, name: string) {
  try {
    const layer = await api.patchLayer(id, { name: name.trim() });
    useApp.setState({ layers: useApp.getState().layers.map((l) => (l.id === id ? layer : l)) });
  } catch (e) {
    err(e);
  }
}

// Style edits (dragging a colour or a slider) arrive many times a second: they show at once and are saved once
// the hand stops – only the latest style per layer, one request at a time, and a late answer never overwrites a
// newer local change.
const STYLE_SAVE_MS = 450;
const pendingStyle = new Map<string, { style: LayerStyle; timer: ReturnType<typeof setTimeout> }>();
const savingStyle = new Set<string>();

export function setLayerStyle(id: string, style: LayerStyle) {
  useApp.setState({ layers: useApp.getState().layers.map((l) => (l.id === id ? { ...l, style } : l)) });
  const prev = pendingStyle.get(id);
  if (prev) clearTimeout(prev.timer);
  pendingStyle.set(id, { style, timer: setTimeout(() => void flushLayerStyle(id), STYLE_SAVE_MS) });
}

async function flushLayerStyle(id: string): Promise<void> {
  const p = pendingStyle.get(id);
  if (!p) return;
  if (savingStyle.has(id)) {
    // a save is still on its way: try again after it
    p.timer = setTimeout(() => void flushLayerStyle(id), STYLE_SAVE_MS);
    return;
  }
  pendingStyle.delete(id);
  savingStyle.add(id);
  try {
    const layer = await api.patchLayer(id, { style: p.style });
    // apply the server's copy only if nothing newer was chosen meanwhile
    if (!pendingStyle.has(id))
      useApp.setState({ layers: useApp.getState().layers.map((l) => (l.id === id ? layer : l)) });
  } catch (e) {
    if (!pendingStyle.has(id)) {
      // keep what the user sees in step with the server: reload the saved layers
      err(e);
      const area = useApp.getState().activeArea;
      if (area) {
        try {
          const saved = await api.listLayers(area.id, layerScope(useApp.getState().mode));
          if (!pendingStyle.has(id)) useApp.setState({ layers: saved });
        } catch {
          /* the error was already shown */
        }
      }
    }
  } finally {
    savingStyle.delete(id);
  }
}

/** The layer a deleted layer's objects move to: the first other layer. */
export function layerAfterDelete(id: string): Layer | null {
  return useApp.getState().layers.find((l) => l.id !== id) ?? null;
}

/** Deletes the layer; its objects move to the first other layer (never left without a layer). */
export async function removeLayer(id: string) {
  const st = useApp.getState();
  const target = layerAfterDelete(id);
  if (!target) return;
  try {
    await api.deleteLayer(id, target.id);
    const hidden = new Set(st.hiddenLayerIds);
    hidden.delete(id);
    useApp.setState({
      layers: st.layers.filter((l) => l.id !== id),
      hiddenLayerIds: hidden,
      activeLayerId: st.activeLayerId === id ? target.id : st.activeLayerId,
      features: st.features.map((f) =>
        f.properties?.layer_id === id ? { ...f, revision: f.revision + 1, properties: { ...f.properties, layer_id: target.id } } : f,
      ),
    });
    save();
  } catch (e) {
    err(e);
  }
}

export function toggleLayer(id: string) {
  const hidden = new Set(useApp.getState().hiddenLayerIds);
  if (hidden.has(id)) hidden.delete(id);
  else hidden.add(id);
  useApp.setState({ hiddenLayerIds: hidden });
  save();
}

/** The layer new drawings are added to (null = no layer). */
export function setActiveLayer(id: string | null) {
  useApp.setState({ activeLayerId: id });
  save();
}

// Reload the layers whenever another area is opened, or the mode switches between a user's own layers and the
// instructor's shared ones.
let lastKey: string | null = null;
useApp.subscribe((s) => {
  const id = s.activeArea?.id ?? null;
  const k = `${id}|${layerScope(s.mode)}`;
  if (k !== lastKey) {
    lastKey = k;
    void loadLayers(id);
  }
});
