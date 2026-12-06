/**
 * Liquid glass engine – per-element lens refraction.
 *
 * The stylesheet gives every glass surface its material (tint, rim, blur – see index.css) and a shared lens
 * filter (`url(#lg-lens-*)`, fixed aspect presets from LiquidGlass.tsx). Stretched presets distort the corner
 * radius and rim width on other proportions, so this engine replaces the url() part with a filter built for the
 * element's exact size and corner radius: the displacement map (rounded-rectangle SDF, see LiquidGlass.tsx) bends
 * the backdrop only inside a rim band, like a thick slab of glass, and leaves the centre undistorted.
 * Blur / saturation / brightness from the stylesheet are kept. Rim width and strength scale with the element and
 * can be tuned per element with the CSS variables --lg-bezel (px) and --lg-strength (px).
 * Chromium/Edge only (SVG filters in backdrop-filter); elsewhere the stylesheet's plain blur stays. Purely visual.
 */
import { lensMapDataUrl } from "../components/LiquidGlass";

const SELECTOR = ".panel, .panel-clear, .lg, .lg-refract, .lg-pill, [data-glass]";
const SVG_NS = "http://www.w3.org/2000/svg";
/** Map resolution relative to the element (same aspect ratio, so the geometry stays exact). */
const MAP_SCALE = 0.5;

let defs: SVGDefsElement | null = null;
const filters = new Map<string, string>(); // geometry key → filter id
/** Filters currently referenced by a glass element (id → number of users). */
const inUse = new Map<string, number>();
/** Unused filters are removed once more than this many exist (sizes change as content changes). */
const MAX_FILTERS = 48;
const state = new WeakMap<HTMLElement, { key: string; base: string; id?: string }>();
let seq = 0;

export function supported(): boolean {
  return (
    typeof CSS !== "undefined" &&
    CSS.supports("backdrop-filter", "url(#a) blur(1px)") &&
    /Chrom(e|ium)\/|Edg\//.test(navigator.userAgent) &&
    !softwareRendering()
  );
}

/** True when the browser draws without a GPU (SwiftShader / llvmpipe / WARP): per-element refraction would
 * make the page crawl there, so only the stylesheet's blur glass is used. */
export function isSoftwareRenderer(renderer: string): boolean {
  return /swiftshader|llvmpipe|softpipe|software|microsoft basic render|warp/i.test(renderer);
}

function softwareRendering(): boolean {
  try {
    const gl = document.createElement("canvas").getContext("webgl");
    if (!gl) return true;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return isSoftwareRenderer(renderer);
  } catch {
    return true;
  }
}

function ensureDefs(): SVGDefsElement {
  if (defs?.isConnected) return defs;
  const svg = document.createElementNS(SVG_NS, "svg");
  svg.setAttribute("width", "0");
  svg.setAttribute("height", "0");
  svg.setAttribute("aria-hidden", "true");
  svg.style.cssText = "position:absolute;width:0;height:0;pointer-events:none";
  defs = document.createElementNS(SVG_NS, "defs");
  svg.appendChild(defs);
  document.body.appendChild(svg);
  return defs;
}

/** Rim width and strength for an element of this size (CSS overrides win). */
export function lensParams(w: number, h: number, bezelVar: number | null, strengthVar: number | null) {
  const short = Math.min(w, h);
  const bezel = bezelVar ?? Math.max(8, Math.min(48, short * 0.26));
  const strength = strengthVar ?? Math.max(12, Math.min(60, bezel * 1.35));
  return { bezel: Math.round(bezel), strength: Math.round(strength) };
}

function filterFor(w: number, h: number, r: number, bezel: number, strength: number): string | null {
  const key = `${w}x${h}r${r}b${bezel}s${strength}`;
  const known = filters.get(key);
  if (known) return known;
  const mw = Math.max(4, Math.round(w * MAP_SCALE));
  const mh = Math.max(4, Math.round(h * MAP_SCALE));
  const url = lensMapDataUrl({ id: key, w: mw, h: mh, r: r * MAP_SCALE, bezel: bezel * MAP_SCALE, scale: strength });
  if (!url) return null;
  const id = `lgx${++seq}`;
  const f = document.createElementNS(SVG_NS, "filter");
  f.setAttribute("id", id);
  f.setAttribute("x", "0");
  f.setAttribute("y", "0");
  f.setAttribute("width", "100%");
  f.setAttribute("height", "100%");
  f.setAttribute("color-interpolation-filters", "sRGB");
  const img = document.createElementNS(SVG_NS, "feImage");
  img.setAttribute("href", url);
  img.setAttribute("x", "0");
  img.setAttribute("y", "0");
  img.setAttribute("width", "100%");
  img.setAttribute("height", "100%");
  img.setAttribute("preserveAspectRatio", "none");
  img.setAttribute("result", "map");
  const disp = document.createElementNS(SVG_NS, "feDisplacementMap");
  disp.setAttribute("in", "SourceGraphic");
  disp.setAttribute("in2", "map");
  disp.setAttribute("scale", String(strength));
  disp.setAttribute("xChannelSelector", "R");
  disp.setAttribute("yChannelSelector", "G");
  f.append(img, disp);
  ensureDefs().appendChild(f);
  filters.set(key, id);
  return id;
}

const numVar = (cs: CSSStyleDeclaration, name: string): number | null => {
  const n = parseFloat(cs.getPropertyValue(name));
  return Number.isFinite(n) ? n : null;
};

/** The stylesheet's backdrop value without any url(...) lens (read with the inline override removed). */
export function stripLens(value: string): string {
  return value.replace(/url\([^)]*\)\s*/g, "").trim();
}

/** false = flat mode: no lens at all (software rendering) – the stylesheet's url() presets are stripped too. */
let lensOn = true;
/** No GPU at all: no backdrop filters either (opaque "flat" glass). */
let flat = false;

function apply(el: HTMLElement, force = false) {
  const prev = state.get(el);
  if (force || !prev) {
    el.style.removeProperty("backdrop-filter");
    el.style.removeProperty("-webkit-backdrop-filter");
  }
  const cs = getComputedStyle(el);
  const base = force || !prev ? stripLens(cs.backdropFilter || "") : prev.base;
  if (!base || base === "none") return; // not a glass surface (e.g. reduced transparency)
  if (!lensOn && !flat) {
    // non-Chromium engine with a GPU: keep the stylesheet's blur glass, without the lens
    el.style.setProperty("backdrop-filter", base);
    el.style.setProperty("-webkit-backdrop-filter", base);
    state.set(el, { key: base, base });
    return;
  }
  if (flat) {
    // no GPU: any backdrop filter is recomputed in software on every map frame – use opaque tint instead
    el.style.setProperty("backdrop-filter", "none");
    el.style.setProperty("-webkit-backdrop-filter", "none");
    state.set(el, { key: "flat", base });
    return;
  }
  const rect = el.getBoundingClientRect();
  const w = Math.round(rect.width / 4) * 4;
  const h = Math.round(rect.height / 4) * 4;
  if (w < 12 || h < 12) return;
  const r = Math.round(Math.min(parseFloat(cs.borderTopLeftRadius) || 0, Math.min(w, h) / 2));
  const { bezel, strength } = lensParams(w, h, numVar(cs, "--lg-bezel"), numVar(cs, "--lg-strength"));
  const key = `${w}x${h}r${r}b${bezel}s${strength}|${base}`;
  if (!force && prev?.key === key) return;
  const id = filterFor(w, h, r, bezel, strength);
  if (!id) return;
  const value = `url(#${id}) ${base}`;
  el.style.setProperty("backdrop-filter", value);
  el.style.setProperty("-webkit-backdrop-filter", base);
  if (prev?.id !== id) {
    if (prev?.id) release(prev.id);
    inUse.set(id, (inUse.get(id) ?? 0) + 1);
  }
  state.set(el, { key, base, id });
  prune();
}

function release(id: string) {
  const n = (inUse.get(id) ?? 1) - 1;
  if (n > 0) inUse.set(id, n);
  else inUse.delete(id);
}

/** Drop filters no glass element uses any more, oldest first. */
function prune() {
  if (filters.size <= MAX_FILTERS) return;
  for (const [key, id] of filters) {
    if (filters.size <= MAX_FILTERS) break;
    if (inUse.has(id)) continue;
    document.getElementById(id)?.remove();
    filters.delete(key);
  }
}

/** A glass element left the page: its filter may be reused or pruned. */
function forget(root: Element) {
  const list: Element[] = root.matches(SELECTOR) ? [root] : [];
  root.querySelectorAll(SELECTOR).forEach((n) => list.push(n));
  for (const el of list) {
    const st = state.get(el as HTMLElement);
    if (st?.id) release(st.id);
    state.delete(el as HTMLElement);
  }
}

/** Watch the document for glass surfaces and keep their lens filters matched to their size. */
export function startLiquidGlass(): () => void {
  if (typeof CSS === "undefined" || !CSS.supports("backdrop-filter", "url(#a) blur(1px)")) return () => undefined;
  flat = softwareRendering();
  lensOn = !flat && supported();
  // flat glass: more opaque tints (see index.css .lg-flat) so text stays legible without blur
  document.documentElement.classList.toggle("lg-flat", flat);
  const ro = new ResizeObserver((entries) => {
    for (const e of entries) apply(e.target as HTMLElement);
  });
  const seen = new WeakSet<Element>();
  const scan = (root: Element) => {
    const list: HTMLElement[] = root instanceof HTMLElement && root.matches(SELECTOR) ? [root] : [];
    root.querySelectorAll(SELECTOR).forEach((n) => list.push(n as HTMLElement));
    for (const el of list) {
      if (seen.has(el)) continue;
      seen.add(el);
      ro.observe(el);
      apply(el, true);
    }
  };
  scan(document.body);
  const mo = new MutationObserver((muts) => {
    for (const m of muts) {
      if (m.type === "childList") {
        m.addedNodes.forEach((n) => n.nodeType === 1 && scan(n as Element));
        m.removedNodes.forEach((n) => n.nodeType === 1 && forget(n as Element));
      }
      else if (m.target instanceof HTMLElement) {
        if (m.target.matches(SELECTOR)) {
          if (!seen.has(m.target)) scan(m.target);
          else apply(m.target, true); // class change may change material or radius
        }
      }
    }
  });
  mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
  // pointer-following specular highlight (used by the .lg ::after sheen)
  const onMove = (e: PointerEvent) => {
    const el = (e.target as Element | null)?.closest?.(SELECTOR) as HTMLElement | null;
    if (!el) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty("--mx", `${e.clientX - r.left}px`);
    el.style.setProperty("--my", `${e.clientY - r.top}px`);
  };
  window.addEventListener("pointermove", onMove, { passive: true });
  return () => {
    ro.disconnect();
    mo.disconnect();
    window.removeEventListener("pointermove", onMove);
  };
}
