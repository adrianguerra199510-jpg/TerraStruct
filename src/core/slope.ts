// Estabilidad de taludes por equilibrio límite con superficies de falla circulares.
// Métodos: Fellenius (ordinario), Bishop simplificado, Janbu simplificado (con f0) y Spencer.
// Unidades: kN, m, kPa, kN/m³, grados. Sección 2D por metro de ancho.
import { Pt } from './geometry';

export type SlopeMethod = 'bishop' | 'fellenius' | 'janbu' | 'spencer';

export const SLOPE_METHODS: { id: SlopeMethod; label: string; short: string }[] = [
  { id: 'bishop', label: 'Bishop simplificado (equilibrio de momentos)', short: 'Bishop simplificado' },
  { id: 'spencer', label: 'Spencer (equilibrio de fuerzas y momentos)', short: 'Spencer' },
  { id: 'janbu', label: 'Janbu simplificado corregido (equilibrio de fuerzas)', short: 'Janbu simplificado' },
  { id: 'fellenius', label: 'Fellenius / ordinario (equilibrio de momentos)', short: 'Fellenius' },
];

export const GAMMA_W = 9.81;

export interface SlopeLayer {
  id: string;
  name: string;
  /** peso unitario sobre / bajo el nivel freático, kN/m³ */
  gamma: number;
  gammaSat: number;
  /** cohesión efectiva (o resistencia no drenada su con φ = 0), kPa */
  c: number;
  /** ángulo de fricción, grados */
  phi: number;
  /** contorno inferior del estrato (polilínea de izquierda a derecha); el último estrato no lo usa */
  bottom: Pt[];
  /** estrato impenetrable (roca): la superficie de falla no puede entrar en él */
  bedrock: boolean;
}

export interface SlopeLoad {
  /** sobrecarga vertical uniforme en la superficie entre x1 y x2, kPa */
  x1: number;
  x2: number;
  q: number;
}

export interface SlopeCase {
  id: string;
  name: string;
  /** coeficientes sísmicos pseudoestáticos (kh hacia el talud, kv positivo hacia arriba) */
  kh: number;
  kv: number;
  /** factor de seguridad mínimo exigido */
  FSmin: number;
  /** considerar el nivel freático en este caso */
  water: boolean;
}

export interface SlopeInput {
  name: string;
  /** superficie del terreno de izquierda a derecha */
  surface: Pt[];
  layers: SlopeLayer[];
  water: { on: boolean; pts: Pt[] };
  loads: SlopeLoad[];
  cases: SlopeCase[];
  search: {
    /** método con el que se busca la superficie crítica */
    method: SlopeMethod;
    /** puntos de entrada, de salida y radios de la malla de búsqueda */
    nEntry: number;
    nExit: number;
    nRadius: number;
    nSlices: number;
    /** profundidad mínima de la masa deslizante, m */
    minDepth: number;
    /** límites de entrada y salida (coordenadas x); si auto, toda la superficie */
    auto: boolean;
    entry: { x1: number; x2: number };
    exit: { x1: number; x2: number };
    /** afinar la mejor superficie con una búsqueda local */
    refine: boolean;
  };
  /** superficie definida por el usuario (se evalúa además de la búsqueda) */
  manual: { on: boolean; xc: number; yc: number; R: number };
}

export function defaultSlopeLayers(): SlopeLayer[] {
  return [
    { id: 'l1', name: 'Arcilla limosa', gamma: 18, gammaSat: 19, c: 15, phi: 24, bottom: [{ x: -10, y: 2 }, { x: 45, y: 2 }], bedrock: false },
    { id: 'l2', name: 'Arena densa', gamma: 19, gammaSat: 20, c: 0, phi: 34, bottom: [{ x: -10, y: -6 }, { x: 45, y: -6 }], bedrock: false },
    { id: 'l3', name: 'Roca', gamma: 22, gammaSat: 22, c: 200, phi: 40, bottom: [], bedrock: true },
  ];
}

export function defaultSlopeCases(): SlopeCase[] {
  return [
    { id: 'c1', name: 'Estático', kh: 0, kv: 0, FSmin: 1.5, water: true },
    { id: 'c2', name: 'Sísmico pseudoestático', kh: 0.15, kv: 0, FSmin: 1.1, water: true },
  ];
}

export function defaultSlope(): SlopeInput {
  return {
    name: 'Talud T-1',
    surface: [{ x: -10, y: 10 }, { x: 5, y: 10 }, { x: 25, y: 0 }, { x: 45, y: 0 }],
    layers: defaultSlopeLayers(),
    water: { on: true, pts: [{ x: -10, y: 5 }, { x: 5, y: 4.5 }, { x: 25, y: -0.5 }, { x: 45, y: -0.5 }] },
    loads: [{ x1: -6, x2: 2, q: 15 }],
    cases: defaultSlopeCases(),
    search: { method: 'bishop', nEntry: 22, nExit: 22, nRadius: 9, nSlices: 36, minDepth: 0.5, auto: true, entry: { x1: -10, x2: 12 }, exit: { x1: 12, x2: 45 }, refine: true },
    manual: { on: false, xc: 12, yc: 22, R: 20 },
  };
}

// ---------------------------------------------------------------- geometría
/** Ordenada de una polilínea en x (prolongada horizontalmente fuera de sus extremos). */
export function polyY(p: Pt[], x: number): number {
  if (!p.length) return -Infinity;
  if (x <= p[0].x) return p[0].y;
  for (let i = 1; i < p.length; i++) {
    const a = p[i - 1], b = p[i];
    if (x <= b.x) return b.x - a.x < 1e-12 ? Math.min(a.y, b.y) : a.y + ((x - a.x) * (b.y - a.y)) / (b.x - a.x);
  }
  return p[p.length - 1].y;
}

const sortX = (p: Pt[]) => [...p].sort((a, b) => a.x - b.x);
const mirrorPts = (p: Pt[]) => p.map((q) => ({ x: -q.x, y: q.y })).reverse();

/** Modelo interno: la masa siempre desliza hacia +x (cresta a la izquierda, pie a la derecha). */
interface Model {
  surface: Pt[];
  layers: SlopeLayer[];
  water: Pt[] | null;
  loads: SlopeLoad[];
  x0: number;
  x1: number;
  mirrored: boolean;
}

function buildModel(inp: SlopeInput, useWater: boolean): Model {
  const s = sortX(inp.surface);
  const mirrored = s.length >= 2 && s[0].y < s[s.length - 1].y - 1e-9;
  const m = (p: Pt[]) => (mirrored ? mirrorPts(sortX(p)) : sortX(p));
  const surface = m(s);
  return {
    surface,
    layers: inp.layers.map((l) => ({ ...l, bottom: m(l.bottom) })),
    water: useWater && inp.water.on && inp.water.pts.length >= 1 ? m(inp.water.pts) : null,
    loads: inp.loads.map((l) => (mirrored ? { x1: -Math.max(l.x1, l.x2), x2: -Math.min(l.x1, l.x2), q: l.q } : { x1: Math.min(l.x1, l.x2), x2: Math.max(l.x1, l.x2), q: l.q })),
    x0: surface[0].x,
    x1: surface[surface.length - 1].x,
    mirrored,
  };
}

/** Cota inferior del estrato k en x (el último estrato no tiene fondo). */
function layerBottom(md: Model, k: number, x: number): number {
  if (k >= md.layers.length - 1) return -Infinity;
  const b = md.layers[k].bottom;
  return b.length ? polyY(b, x) : -Infinity;
}

/** Índice del estrato en el punto (x, y). */
function layerAt(md: Model, x: number, y: number): number {
  for (let k = 0; k < md.layers.length; k++) if (y >= layerBottom(md, k, x) - 1e-9) return k;
  return md.layers.length - 1;
}

/** Cota del techo del primer estrato impenetrable en x (o −∞). */
function bedrockTop(md: Model, x: number): number {
  const k = md.layers.findIndex((l) => l.bedrock);
  if (k < 0) return -Infinity;
  if (k === 0) return polyY(md.surface, x);
  return Math.min(polyY(md.surface, x), layerBottom(md, k - 1, x));
}

// ---------------------------------------------------------------- dovelas
export interface Circle {
  xc: number;
  yc: number;
  R: number;
}

export interface Slice {
  /** abscisa del centro (modelo interno) y ancho */
  x: number;
  b: number;
  /** cotas de la superficie y de la base en el centro */
  ys: number;
  yb: number;
  /** inclinación de la base (rad, positiva del lado de la cresta) y longitud */
  alpha: number;
  l: number;
  /** peso del suelo y carga vertical externa (sobrecarga y agua sobre la superficie), kN/m */
  W: number;
  Q: number;
  /** cota del centro de gravedad del peso del suelo */
  yg: number;
  /** presión de poros en la base, kPa */
  u: number;
  c: number;
  phi: number;
  layer: number;
}

function makeSlices(md: Model, c: Circle, xa: number, xb: number, n: number): Slice[] {
  const out: Slice[] = [];
  const b = (xb - xa) / n;
  for (let i = 0; i < n; i++) {
    const x = xa + (i + 0.5) * b;
    const dx = x - c.xc;
    const disc = c.R * c.R - dx * dx;
    if (disc <= 0) continue;
    const yb = c.yc - Math.sqrt(disc);
    const ys = polyY(md.surface, x);
    if (ys - yb <= 1e-6) continue;
    const sinA = (c.xc - x) / c.R;
    const alpha = Math.asin(Math.max(-1, Math.min(1, sinA)));
    const yw = md.water ? polyY(md.water, x) : -Infinity;
    // peso de la columna de suelo por estratos, con γsat bajo el nivel freático
    let W = 0, Wy = 0;
    let top = ys;
    for (let k = 0; k < md.layers.length && top > yb; k++) {
      const bot = Math.max(Math.min(layerBottom(md, k, x), top), yb);
      if (bot >= top) continue;
      const L = md.layers[k];
      const segs: [number, number, number][] = [];
      if (yw <= bot) segs.push([bot, top, L.gamma]);
      else if (yw >= top) segs.push([bot, top, L.gammaSat]);
      else segs.push([bot, yw, L.gammaSat], [yw, top, L.gamma]);
      for (const [y0, y1, g] of segs) {
        const w = g * (y1 - y0) * b;
        W += w;
        Wy += w * (y0 + y1) / 2;
      }
      top = bot;
    }
    let Q = 0;
    for (const ld of md.loads) {
      const ov = Math.max(0, Math.min(x + b / 2, ld.x2) - Math.max(x - b / 2, ld.x1));
      Q += ld.q * ov;
    }
    // agua sobre la superficie (embalse o lámina): carga vertical
    if (yw > ys) Q += GAMMA_W * (yw - ys) * b;
    const u = Math.max(0, GAMMA_W * (yw - yb));
    const k = layerAt(md, x, yb + 1e-6);
    const L = md.layers[k];
    out.push({ x, b, ys, yb, alpha, l: b / Math.cos(alpha), W, Q, yg: W > 0 ? Wy / W : (ys + yb) / 2, u, c: L.c, phi: (L.phi * Math.PI) / 180, layer: k });
  }
  return out;
}

// ---------------------------------------------------------------- métodos
export interface Loading {
  kh: number;
  kv: number;
}

const wv = (s: Slice, ld: Loading) => s.W * (1 - ld.kv) + s.Q;

/** Fellenius (ordinario): N′ = Wv·cosα − kh·W·senα − u·l (≥ 0). */
export function fsFellenius(sl: Slice[], c: Circle, ld: Loading): number {
  let num = 0, den = 0;
  for (const s of sl) {
    const ca = Math.cos(s.alpha), sa = Math.sin(s.alpha);
    const N = Math.max(wv(s, ld) * ca - ld.kh * s.W * sa - s.u * s.l, 0);
    num += s.c * s.l + N * Math.tan(s.phi);
    den += wv(s, ld) * sa + (ld.kh * s.W * (c.yc - s.yg)) / c.R;
  }
  return den > 1e-9 ? num / den : Infinity;
}

/** mα = cosα + senα·tanφ/F */
export const mAlpha = (s: Slice, F: number) => Math.cos(s.alpha) + (Math.sin(s.alpha) * Math.tan(s.phi)) / F;

/** Bishop simplificado (iterativo). */
export function fsBishop(sl: Slice[], c: Circle, ld: Loading): number {
  let den = 0;
  for (const s of sl) den += wv(s, ld) * Math.sin(s.alpha) + (ld.kh * s.W * (c.yc - s.yg)) / c.R;
  if (den <= 1e-9) return Infinity;
  let F = Math.max(fsFellenius(sl, c, ld), 0.3);
  if (!isFinite(F)) F = 1.5;
  for (let it = 0; it < 100; it++) {
    let num = 0;
    for (const s of sl) {
      const m = mAlpha(s, F);
      if (m <= 0.02) return NaN;
      num += (s.c * s.b + Math.max(wv(s, ld) - s.u * s.b, 0) * Math.tan(s.phi)) / m;
    }
    const Fn = num / den;
    if (Math.abs(Fn - F) < 1e-5) return Fn;
    F = Fn;
  }
  return F;
}

/** Janbu simplificado sin corregir (equilibrio de fuerzas horizontales). */
export function fsJanbu0(sl: Slice[], ld: Loading): number {
  let den = 0;
  for (const s of sl) den += wv(s, ld) * Math.tan(s.alpha) + ld.kh * s.W;
  if (den <= 1e-9) return Infinity;
  let F = 1.5;
  for (let it = 0; it < 100; it++) {
    let num = 0;
    for (const s of sl) {
      const m = mAlpha(s, F);
      if (m <= 0.02) return NaN;
      num += (s.c * s.b + Math.max(wv(s, ld) - s.u * s.b, 0) * Math.tan(s.phi)) / (Math.cos(s.alpha) * m);
    }
    const Fn = num / den;
    if (Math.abs(Fn - F) < 1e-5) return Fn;
    F = Fn;
  }
  return F;
}

/** Factor de corrección de Janbu f0 = 1 + b1·[d/L − 1.4·(d/L)²]. */
export function janbuF0(sl: Slice[], c: Circle, xa: number, xb: number, md?: { ya: number; yb: number }): { f0: number; b1: number; dL: number } {
  const anyC = sl.some((s) => s.c > 1e-9), anyPhi = sl.some((s) => s.phi > 1e-9);
  const b1 = anyC && anyPhi ? 0.5 : anyC ? 0.69 : 0.31;
  // profundidad máxima del arco bajo la cuerda entrada–salida
  const ya = md?.ya ?? 0, yb2 = md?.yb ?? 0;
  const L = Math.hypot(xb - xa, yb2 - ya);
  let d = 0;
  for (const s of sl) {
    const yChord = ya + ((s.x - xa) * (yb2 - ya)) / Math.max(xb - xa, 1e-9);
    d = Math.max(d, ((yChord - s.yb) * (xb - xa)) / Math.max(L, 1e-9));
  }
  const dL = L > 0 ? d / L : 0;
  return { f0: 1 + b1 * (dL - 1.4 * dL * dL), b1, dL };
}

/**
 * Spencer: resultante entre dovelas Q con inclinación θ constante que pasa por el centro de la base.
 * Q = [c·l + (Wv·cosα − H·senα − u·l)·tanφ − F·(Wv·senα + H·cosα)] / [F·cos(α+θ) + tanφ·sen(α+θ)],  H = kh·W.
 * Fuerzas: ΣQ = 0.  Momentos respecto del centro: R·ΣQ·cos(α+θ) + ΣH·(yg − yb) = 0.
 */
export function spencer(sl: Slice[], c: Circle, ld: Loading): { F: number; theta: number } | null {
  const Qi = (s: Slice, F: number, th: number) => {
    const ca = Math.cos(s.alpha), sa = Math.sin(s.alpha), tp = Math.tan(s.phi), H = ld.kh * s.W, W = wv(s, ld);
    const den = F * Math.cos(s.alpha + th) + tp * Math.sin(s.alpha + th);
    return { q: (s.c * s.l + (W * ca - H * sa - s.u * s.l) * tp - F * (W * sa + H * ca)) / den, den };
  };
  const solve = (g: (F: number) => number | null): number | null => {
    // malla logarítmica de F con denominadores positivos y luego bisección
    let prevF = 0, prevG: number | null = null;
    for (let k = 0; k <= 80; k++) {
      const F = 0.15 * Math.pow(30 / 0.15, k / 80);
      const v = g(F);
      if (v !== null && prevG !== null && prevG * v <= 0) {
        let lo = prevF, hi = F, glo = prevG;
        for (let it = 0; it < 60; it++) {
          const mid = 0.5 * (lo + hi);
          const gm = g(mid);
          if (gm === null) return null;
          if (glo * gm <= 0) hi = mid;
          else { lo = mid; glo = gm; }
          if (hi - lo < 1e-6) break;
        }
        return 0.5 * (lo + hi);
      }
      prevF = F;
      prevG = v;
    }
    return null;
  };
  const Hm = sl.reduce((a, s) => a + ld.kh * s.W * (s.yg - s.yb), 0);
  const Ff = (th: number) => solve((F) => {
    let sum = 0;
    for (const s of sl) {
      const r = Qi(s, F, th);
      if (r.den <= 0.02 * F) return null;
      sum += r.q;
    }
    return sum;
  });
  const Fm = (th: number) => solve((F) => {
    let sum = 0;
    for (const s of sl) {
      const r = Qi(s, F, th);
      if (r.den <= 0.02 * F) return null;
      sum += r.q * Math.cos(s.alpha + th);
    }
    return c.R * sum + Hm;
  });
  const diff = (th: number) => {
    const a = Ff(th), b = Fm(th);
    return a === null || b === null ? null : { d: a - b, F: b };
  };
  const deg = Math.PI / 180;
  // barrido de θ alrededor de 0 y bisección en el primer cambio de signo
  const ths: number[] = [0];
  for (let k = 1; k <= 24; k++) ths.push(k * 2.5 * deg, -k * 2.5 * deg);
  const d0 = diff(0);
  if (!d0) return null;
  if (Math.abs(d0.d) < 1e-5) return { F: d0.F, theta: 0 };
  for (let k = 1; k <= 24; k++) {
    for (const sgn of [1, -1]) {
      const a = sgn * (k - 1) * 2.5 * deg, b = sgn * k * 2.5 * deg;
      const da = diff(a), db = diff(b);
      if (!da || !db || da.d * db.d > 0) continue;
      let lo = a, hi = b, dlo = da.d;
      let F = db.F;
      for (let it = 0; it < 50; it++) {
        const mid = 0.5 * (lo + hi);
        const dm = diff(mid);
        if (!dm) break;
        F = dm.F;
        if (dlo * dm.d <= 0) hi = mid;
        else { lo = mid; dlo = dm.d; }
        if (Math.abs(hi - lo) < 1e-6) break;
      }
      return { F, theta: 0.5 * (lo + hi) };
    }
  }
  return null;
}

// ---------------------------------------------------------------- superficies
interface SurfParams {
  xa: number;
  xb: number;
  /** semiángulo central del arco, rad */
  psi: number;
}

interface Trial extends SurfParams {
  circle: Circle;
  slices: Slice[];
  F: number;
}

/** Círculo que pasa por la entrada A y la salida B con semiángulo central ψ (centro sobre la cuerda). */
function circleOf(md: Model, p: SurfParams): Circle | null {
  const ya = polyY(md.surface, p.xa), yb = polyY(md.surface, p.xb);
  const dx = p.xb - p.xa, dy = yb - ya;
  const Lc = Math.hypot(dx, dy);
  if (Lc < 1e-6) return null;
  const R = Lc / 2 / Math.sin(p.psi);
  const h = Math.sqrt(Math.max(R * R - (Lc / 2) ** 2, 0));
  let nx = -dy / Lc, ny = dx / Lc;
  if (ny < 0) { nx = -nx; ny = -ny; }
  const c = { xc: (p.xa + p.xb) / 2 + nx * h, yc: (ya + yb) / 2 + ny * h, R };
  // la base de todas las dovelas debe quedar bajo el centro (|α| < 90°)
  if (c.yc < Math.max(ya, yb) - 1e-6) return null;
  return c;
}

function circleEnds(md: Model, c: Circle): { xa: number; xb: number } | null {
  // intersecciones del arco inferior con la superficie: entrada (izquierda) y salida (derecha)
  const N = 400;
  const lo = Math.max(md.x0, c.xc - c.R), hi = Math.min(md.x1, c.xc + c.R);
  if (hi <= lo) return null;
  let xa: number | null = null, xb: number | null = null;
  const f = (x: number) => polyY(md.surface, x) - (c.yc - Math.sqrt(Math.max(c.R * c.R - (x - c.xc) ** 2, 0)));
  let prev = f(lo), px = lo;
  if (prev > 0) return null; // el arco sale por el borde del modelo
  for (let i = 1; i <= N; i++) {
    const x = lo + ((hi - lo) * i) / N;
    const v = f(x);
    if (prev <= 0 && v > 0 && xa === null) {
      let a = px, b = x;
      for (let k = 0; k < 40; k++) { const m = (a + b) / 2; if (f(m) > 0) b = m; else a = m; }
      xa = (a + b) / 2;
    } else if (prev > 0 && v <= 0 && xa !== null) {
      let a = px, b = x;
      for (let k = 0; k < 40; k++) { const m = (a + b) / 2; if (f(m) > 0) a = m; else b = m; }
      xb = (a + b) / 2;
      break;
    }
    prev = v;
    px = x;
  }
  if (xa === null || xb === null) return null;
  return { xa, xb };
}

export interface FsSet {
  fellenius: number;
  bishop: number;
  janbu0: number;
  janbu: number;
  f0: number;
  spencer: number | null;
  theta: number | null;
}

function fsOf(method: SlopeMethod, sl: Slice[], c: Circle, ld: Loading, md: Model, xa: number, xb: number): number {
  if (method === 'fellenius') return fsFellenius(sl, c, ld);
  if (method === 'bishop') return fsBishop(sl, c, ld);
  if (method === 'janbu') {
    const F0 = fsJanbu0(sl, ld);
    return F0 * janbuF0(sl, c, xa, xb, { ya: polyY(md.surface, xa), yb: polyY(md.surface, xb) }).f0;
  }
  const s = spencer(sl, c, ld);
  return s ? s.F : NaN;
}

function allFs(sl: Slice[], c: Circle, ld: Loading, md: Model, xa: number, xb: number): FsSet {
  const j0 = fsJanbu0(sl, ld);
  const f0 = janbuF0(sl, c, xa, xb, { ya: polyY(md.surface, xa), yb: polyY(md.surface, xb) }).f0;
  const sp = spencer(sl, c, ld);
  return { fellenius: fsFellenius(sl, c, ld), bishop: fsBishop(sl, c, ld), janbu0: j0, janbu: j0 * f0, f0, spencer: sp?.F ?? null, theta: sp?.theta ?? null };
}

export interface SurfaceResult {
  /** círculo en coordenadas del usuario */
  circle: Circle;
  /** entrada y salida en coordenadas del usuario */
  xEntry: number;
  xExit: number;
  F: number;
  fs: FsSet;
  /** dovelas en coordenadas del usuario (x, α con el signo del modelo) */
  slices: Slice[];
  /** peso total de la masa deslizante, kN/m */
  Wtot: number;
  maxDepth: number;
}

export interface CaseResult {
  case: SlopeCase;
  critical: SurfaceResult | null;
  manual: SurfaceResult | null;
  /** superficies evaluadas (las más críticas) para dibujar: círculo y FS */
  surfaces: { circle: Circle; F: number; xa: number; xb: number }[];
  nTrials: number;
  nValid: number;
  ok: boolean;
  ratio: number;
}

export interface SlopeResults {
  cases: CaseResult[];
  checks: { name: string; ratio: number; ok: boolean; detail: string; advisory?: boolean }[];
  warnings: string[];
  ok: boolean;
  mirrored: boolean;
  /** extensión del modelo para dibujar */
  bounds: { x0: number; x1: number; ymin: number; ymax: number };
}

const toUser = (md: Model, c: Circle): Circle => (md.mirrored ? { xc: -c.xc, yc: c.yc, R: c.R } : c);
const xUser = (md: Model, x: number) => (md.mirrored ? -x : x);

function finalize(md: Model, t: { circle: Circle; slices: Slice[]; F: number; xa: number; xb: number }, ld: Loading): SurfaceResult {
  const fs = allFs(t.slices, t.circle, ld, md, t.xa, t.xb);
  const slices = (md.mirrored ? [...t.slices].reverse() : t.slices).map((s) => ({ ...s, x: xUser(md, s.x) }));
  return {
    circle: toUser(md, t.circle),
    xEntry: xUser(md, t.xa),
    xExit: xUser(md, t.xb),
    F: t.F,
    fs,
    slices,
    Wtot: t.slices.reduce((a, s) => a + s.W, 0),
    maxDepth: Math.max(...t.slices.map((s) => s.ys - s.yb), 0),
  };
}

/** Evalúa una superficie (círculo en coordenadas del modelo). */
function evalCircle(md: Model, c: Circle, xa: number, xb: number, ld: Loading, method: SlopeMethod, nSlices: number, minDepth: number): { slices: Slice[]; F: number } | null {
  const sl = makeSlices(md, c, xa, xb, nSlices);
  if (sl.length < 3) return null;
  let depth = 0;
  for (const s of sl) {
    depth = Math.max(depth, s.ys - s.yb);
    if (s.yb < bedrockTop(md, s.x) - 1e-6) return null;
  }
  if (depth < minDepth) return null;
  const F = fsOf(method, sl, c, ld, md, xa, xb);
  if (!isFinite(F) || F <= 0) return null;
  return { slices: sl, F };
}

function caseAnalysis(inp: SlopeInput, cs: SlopeCase): CaseResult {
  const md = buildModel(inp, cs.water);
  const ld: Loading = { kh: cs.kh, kv: cs.kv };
  const S = inp.search;
  const nS = Math.max(8, Math.round(S.nSlices));
  const span = md.x1 - md.x0;
  const minW = Math.max(0.5, 0.02 * span);
  const rng = (r: { x1: number; x2: number }) => {
    if (S.auto) return [md.x0, md.x1];
    const a = md.mirrored ? [-r.x2, -r.x1] : [r.x1, r.x2];
    return [Math.max(md.x0, Math.min(a[0], a[1])), Math.min(md.x1, Math.max(a[0], a[1]))];
  };
  // con el modelo reflejado, la entrada del usuario (cresta) sigue siendo la entrada
  const [ea, eb] = rng(S.entry);
  const [xa0, xb0] = rng(S.exit);
  const nE = Math.max(3, Math.round(S.nEntry)), nX = Math.max(3, Math.round(S.nExit)), nR = Math.max(2, Math.round(S.nRadius));
  const psiLo = (6 * Math.PI) / 180, psiHi = (86 * Math.PI) / 180;
  const trials: Trial[] = [];
  let nTrials = 0;
  const tryP = (p: SurfParams): Trial | null => {
    nTrials++;
    if (p.xb - p.xa < minW || p.psi < psiLo * 0.5 || p.psi > psiHi) return null;
    if (p.xa < md.x0 - 1e-9 || p.xb > md.x1 + 1e-9) return null;
    const c = circleOf(md, p);
    if (!c) return null;
    // el arco no debe cortar la superficie antes de la salida (sería otra superficie)
    const ends = circleEnds(md, c);
    if (!ends || Math.abs(ends.xa - p.xa) > 0.02 * span + 0.05 || Math.abs(ends.xb - p.xb) > 0.02 * span + 0.05) return null;
    const ev = evalCircle(md, c, p.xa, p.xb, ld, S.method, nS, S.minDepth);
    return ev ? { ...p, circle: c, slices: ev.slices, F: ev.F } : null;
  };
  for (let i = 0; i < nE; i++) {
    const xa = ea + ((eb - ea) * i) / (nE - 1);
    for (let j = 0; j < nX; j++) {
      const xb = xa0 + ((xb0 - xa0) * j) / (nX - 1);
      if (xb - xa < minW) continue;
      for (let k = 0; k < nR; k++) {
        const psi = psiLo + ((psiHi - psiLo) * k) / (nR - 1);
        const t = tryP({ xa, xb, psi });
        if (t) trials.push(t);
      }
    }
  }
  const nValid = trials.length;
  trials.sort((a, b) => a.F - b.F);
  // búsqueda local (patrón) desde las mejores superficies
  if (S.refine && trials.length) {
    const seeds: Trial[] = [];
    for (const t of trials) {
      if (seeds.length >= 4) break;
      if (seeds.every((s) => Math.abs(s.xa - t.xa) + Math.abs(s.xb - t.xb) > 0.05 * span)) seeds.push(t);
    }
    for (const s0 of seeds) {
      let best = s0;
      let st = { xa: Math.max((eb - ea) / (nE - 1), 0.1), xb: Math.max((xb0 - xa0) / (nX - 1), 0.1), psi: (psiHi - psiLo) / (nR - 1) };
      for (let it = 0; it < 14; it++) {
        let improved = false;
        for (const [k, d] of [['xa', 1], ['xa', -1], ['xb', 1], ['xb', -1], ['psi', 1], ['psi', -1]] as const) {
          const p: SurfParams = { xa: best.xa, xb: best.xb, psi: best.psi };
          p[k] += d * st[k];
          if (!S.auto && (p.xa < ea - 1e-9 || p.xa > eb + 1e-9 || p.xb < xa0 - 1e-9 || p.xb > xb0 + 1e-9)) continue;
          const t = tryP(p);
          if (t && t.F < best.F - 1e-6) { best = t; improved = true; }
        }
        if (!improved) st = { xa: st.xa / 2, xb: st.xb / 2, psi: st.psi / 2 };
        if (st.xa < 0.01 && st.xb < 0.01 && st.psi < 0.002) break;
      }
      trials.push(best);
    }
    trials.sort((a, b) => a.F - b.F);
  }
  const crit = trials[0] ?? null;
  const critical = crit ? finalize(md, crit, ld) : null;
  let manual: SurfaceResult | null = null;
  if (inp.manual.on && inp.manual.R > 0) {
    const c: Circle = md.mirrored ? { xc: -inp.manual.xc, yc: inp.manual.yc, R: inp.manual.R } : { xc: inp.manual.xc, yc: inp.manual.yc, R: inp.manual.R };
    const ends = circleEnds(md, c);
    if (ends) {
      const ev = evalCircle(md, c, ends.xa, ends.xb, ld, S.method, nS, 0);
      if (ev) manual = finalize(md, { circle: c, slices: ev.slices, F: ev.F, xa: ends.xa, xb: ends.xb }, ld);
    }
  }
  // superficies para dibujar: las más críticas, sin repetir casi iguales
  const surfaces: CaseResult['surfaces'] = [];
  for (const t of trials) {
    if (surfaces.length >= 40) break;
    const cu = toUser(md, t.circle);
    if (surfaces.some((s) => Math.abs(s.circle.xc - cu.xc) + Math.abs(s.circle.yc - cu.yc) + Math.abs(s.circle.R - cu.R) < 0.02 * span)) continue;
    surfaces.push({ circle: cu, F: t.F, xa: xUser(md, t.xa), xb: xUser(md, t.xb) });
  }
  const Fgov = Math.min(critical?.F ?? Infinity, manual?.F ?? Infinity);
  const ratio = isFinite(Fgov) ? cs.FSmin / Fgov : 0;
  return { case: cs, critical, manual, surfaces, nTrials, nValid, ok: isFinite(Fgov) ? Fgov >= cs.FSmin - 1e-9 : true, ratio };
}

export function analyzeSlope(inp: SlopeInput): SlopeResults {
  const warnings: string[] = [];
  const checks: SlopeResults['checks'] = [];
  if (inp.surface.length < 2) throw new Error('La superficie del terreno necesita al menos dos puntos.');
  if (!inp.layers.length) throw new Error('Defina al menos un estrato.');
  const cases = inp.cases.map((cs) => caseAnalysis(inp, cs));
  const label = SLOPE_METHODS.find((m) => m.id === inp.search.method)?.short ?? inp.search.method;
  for (const r of cases) {
    const c = r.critical;
    if (!c) {
      warnings.push(`${r.case.name}: no se encontró ninguna superficie de falla válida; revise los límites de búsqueda, la profundidad mínima o la geometría.`);
      continue;
    }
    const sp = c.fs.spencer;
    checks.push({
      name: `Talud · ${r.case.name}`,
      ratio: r.ratio,
      ok: r.ok,
      detail: `FS = ${c.F.toFixed(3)} (${label}) ${r.ok ? '≥' : '<'} ${r.case.FSmin.toFixed(2)}${r.case.kh || r.case.kv ? ` · kh = ${r.case.kh}, kv = ${r.case.kv}` : ''}; Fellenius ${c.fs.fellenius.toFixed(3)}, Bishop ${c.fs.bishop.toFixed(3)}, Janbu ${c.fs.janbu.toFixed(3)}${sp !== null ? `, Spencer ${sp.toFixed(3)}` : ''}`,
    });
    if (r.manual) {
      checks.push({ name: `Talud · ${r.case.name} (superficie del usuario)`, ratio: r.case.FSmin / r.manual.F, ok: r.manual.F >= r.case.FSmin - 1e-9, detail: `Círculo (${r.manual.circle.xc.toFixed(2)}; ${r.manual.circle.yc.toFixed(2)}) R = ${r.manual.circle.R.toFixed(2)} m: FS = ${r.manual.F.toFixed(3)} (${label}) ${r.manual.F >= r.case.FSmin - 1e-9 ? '≥' : '<'} ${r.case.FSmin.toFixed(2)}` });
    }
    const md = buildModel(inp, r.case.water);
    const edge = 0.01 * (md.x1 - md.x0) + 0.05;
    if (Math.abs(c.xEntry - inp.surface[0].x) < edge || Math.abs(c.xEntry - inp.surface[inp.surface.length - 1].x) < edge || Math.abs(c.xExit - inp.surface[0].x) < edge || Math.abs(c.xExit - inp.surface[inp.surface.length - 1].x) < edge) {
      warnings.push(`${r.case.name}: la superficie crítica llega al borde del modelo; amplíe la geometría (o los límites de búsqueda) para confirmar que no hay superficies más críticas.`);
    }
    if (!S_AUTO(inp)) {
      const e = inp.search.entry, x = inp.search.exit;
      const near = (v: number, a: number, b: number) => Math.min(Math.abs(v - a), Math.abs(v - b)) < edge;
      if (near(c.xEntry, e.x1, e.x2) || near(c.xExit, x.x1, x.x2)) warnings.push(`${r.case.name}: la superficie crítica está en el límite de la zona de búsqueda; amplíe los rangos de entrada y salida.`);
    }
    if (c.slices.some((s) => mAlpha(s, c.fs.bishop) < 0.2)) warnings.push(`${r.case.name}: hay dovelas con mα < 0.2 en la superficie crítica (base muy inclinada en el pie); el resultado de Bishop/Janbu puede ser poco fiable.`);
    if (sp === null) warnings.push(`${r.case.name}: el método de Spencer no tiene solución con inclinación constante de las fuerzas entre dovelas en la superficie crítica (habitual con entradas muy empinadas, donde se formaría una grieta de tracción); se informan los demás métodos.`);
    else if (Math.abs(sp - c.fs.bishop) / c.fs.bishop > 0.07) warnings.push(`${r.case.name}: Spencer (${sp.toFixed(3)}) difiere más de 7 % de Bishop (${c.fs.bishop.toFixed(3)}); revise la superficie crítica.`);
  }
  // extensión del dibujo
  const xs = inp.surface.map((q) => q.x), ys = inp.surface.map((q) => q.y);
  let ymin = Math.min(...ys);
  const arcBottom = (c: Circle, xa: number, xb: number) => (c.xc >= Math.min(xa, xb) && c.xc <= Math.max(xa, xb) ? c.yc - c.R : Math.min(...[xa, xb].map((x) => c.yc - Math.sqrt(Math.max(c.R * c.R - (x - c.xc) ** 2, 0)))));
  for (const r of cases) {
    for (const s of [r.critical, r.manual]) if (s) ymin = Math.min(ymin, arcBottom(s.circle, s.xEntry, s.xExit));
    for (const s of r.surfaces) ymin = Math.min(ymin, arcBottom(s.circle, s.xa, s.xb));
  }
  for (const l of inp.layers.slice(0, -1)) for (const q of l.bottom) ymin = Math.min(ymin, q.y);
  let ymax = Math.max(...ys, ...(inp.water.on ? inp.water.pts.map((q) => q.y) : []));
  // el centro de los círculos críticos se incluye si no agranda demasiado el dibujo
  const h0 = Math.max(ymax - ymin, 1);
  for (const r of cases) for (const s of [r.critical, r.manual]) if (s && s.circle.yc + 0.3 <= ymax + 0.8 * h0) ymax = Math.max(ymax, s.circle.yc + 0.3);
  const h = Math.max(ymax - ymin, 1);
  return {
    cases,
    checks,
    warnings,
    ok: checks.every((c) => c.ok || c.advisory) && cases.every((c) => c.critical !== null),
    mirrored: buildModel(inp, false).mirrored,
    bounds: { x0: Math.min(...xs), x1: Math.max(...xs), ymin: ymin - 0.08 * h, ymax: ymax + 0.05 * h },
  };
}

const S_AUTO = (inp: SlopeInput) => inp.search.auto;

/** Material (estrato) en un punto, en coordenadas del usuario. */
export function slopeLayerAt(inp: SlopeInput, x: number, y: number): number {
  const md = buildModel(inp, false);
  return layerAt(md, md.mirrored ? -x : x, y);
}

/** Fondo del estrato k en coordenadas del usuario (−∞ para el último). */
export function slopeLayerBottom(inp: SlopeInput, k: number, x: number): number {
  if (k >= inp.layers.length - 1 || !inp.layers[k].bottom.length) return -Infinity;
  return polyY(sortX(inp.layers[k].bottom), x);
}
