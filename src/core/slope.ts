// Estabilidad de taludes por equilibrio límite (método de las dovelas).
// Superficies circulares y no circulares (poligonales). Métodos: Fellenius (ordinario), Bishop simplificado,
// Janbu simplificado (con f0) y Spencer. Unidades: kN, m, kPa, kN/m³, grados. Sección 2D por metro de ancho.
import { Pt } from './geometry';

export type SlopeMethod = 'bishop' | 'fellenius' | 'janbu' | 'spencer';
export type SlopeShape = 'circular' | 'noncircular';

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
    /** forma de las superficies: circulares o no circulares (círculos optimizados y bloques) */
    shape: SlopeShape;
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
    /** no circulares: número de tramos de la poligonal y superficies de bloque por los contactos */
    nVertices: number;
    block: boolean;
  };
  /** superficie definida por el usuario (se evalúa además de la búsqueda) */
  manual: { on: boolean; kind: 'circle' | 'poly'; xc: number; yc: number; R: number; pts: Pt[] };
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
    search: { method: 'bishop', shape: 'circular', nEntry: 22, nExit: 22, nRadius: 9, nSlices: 36, minDepth: 0.5, auto: true, entry: { x1: -10, x2: 12 }, exit: { x1: 12, x2: 45 }, refine: true, nVertices: 8, block: true },
    manual: { on: false, kind: 'circle', xc: 12, yc: 22, R: 20, pts: [{ x: 0, y: 10 }, { x: 12, y: -1 }, { x: 28, y: 0 }] },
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
const DEG = Math.PI / 180;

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

/** Punto respecto del cual se toman momentos (centro del círculo o eje de giro de una superficie no circular). */
export interface Pivot {
  x: number;
  y: number;
}

export interface Slice {
  /** abscisa del centro (modelo interno) y ancho */
  x: number;
  b: number;
  /** cotas de la superficie y de la base en el centro */
  ys: number;
  yb: number;
  /** inclinación de la base (rad, positiva donde la base desciende en el sentido del movimiento) y longitud */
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

/** Columna de suelo de una dovela: peso por estratos (γsat bajo el N.F.), cargas, u y material de la base. */
function sliceAt(md: Model, x: number, b: number, yb: number, alpha: number): Slice | null {
  const ys = polyY(md.surface, x);
  if (ys - yb <= 1e-6) return null;
  const yw = md.water ? polyY(md.water, x) : -Infinity;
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
  return { x, b, ys, yb, alpha, l: b / Math.cos(alpha), W, Q, yg: W > 0 ? Wy / W : (ys + yb) / 2, u, c: L.c, phi: L.phi * DEG, layer: k };
}

function makeSlices(md: Model, c: Circle, xa: number, xb: number, n: number): Slice[] {
  const out: Slice[] = [];
  const b = (xb - xa) / n;
  for (let i = 0; i < n; i++) {
    const x = xa + (i + 0.5) * b;
    const dx = x - c.xc;
    const disc = c.R * c.R - dx * dx;
    if (disc <= 0) continue;
    const alpha = Math.asin(Math.max(-1, Math.min(1, (c.xc - x) / c.R)));
    const s = sliceAt(md, x, b, c.yc - Math.sqrt(disc), alpha);
    if (s) out.push(s);
  }
  return out;
}

/**
 * Dovelas de una superficie poligonal (x creciente). Los bordes de las dovelas incluyen los vértices, de modo que
 * cada base es un tramo recto. Devuelve null si la superficie sale del terreno entre la entrada y la salida.
 */
function makeSlicesPoly(md: Model, pts: Pt[], n: number): Slice[] | null {
  const xa = pts[0].x, xb = pts[pts.length - 1].x;
  const xs = new Set<number>();
  for (let i = 0; i <= n; i++) xs.add(xa + ((xb - xa) * i) / n);
  for (const q of pts) xs.add(q.x);
  const bx = [...xs].sort((a, b) => a - b).filter((x, i, a) => i === 0 || x - a[i - 1] > 1e-6);
  const out: Slice[] = [];
  for (let i = 0; i < bx.length - 1; i++) {
    const xL = bx[i], xR = bx[i + 1], b = xR - xL, x = (xL + xR) / 2;
    const yL = polyY(pts, xL), yR = polyY(pts, xR), yb = (yL + yR) / 2;
    const ys = polyY(md.surface, x);
    if (ys - yb < -1e-4) return null;
    const s = sliceAt(md, x, b, yb, Math.atan2(yL - yR, b));
    if (s) out.push(s);
  }
  return out;
}

// ---------------------------------------------------------------- métodos
export interface Loading {
  kh: number;
  kv: number;
}

const wv = (s: Slice, ld: Loading) => s.W * (1 - ld.kv) + s.Q;

/** Fellenius (ordinario) en superficie circular: N′ = Wv·cosα − kh·W·senα − u·l (≥ 0). */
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

/** Bishop simplificado en superficie circular (iterativo). */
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

/**
 * Momentos respecto de un punto O para una superficie cualquiera. Para cada dovela, con N la fuerza normal total
 * en la base (N′ + u·l) y S la resistencia movilizada:
 *   ΣS·a = Σ[τW + τH + τN],  a = −[(x − xo)·senα + (yb − yo)·cosα]
 *   τW = −(x − xo)·Wv,  τH = −(yg − yo)·H,  τN = (x − xo)·N·cosα − (yb − yo)·N·senα
 * En un círculo con O en el centro, a = R y τN = 0 (ecuaciones clásicas).
 */
function momentArms(s: Slice, O: Pivot) {
  const dx = s.x - O.x, dy = s.yb - O.y, ca = Math.cos(s.alpha), sa = Math.sin(s.alpha);
  return { dx, dy, ca, sa, a: -(dx * sa + dy * ca) };
}

/** Fellenius generalizado (equilibrio de momentos respecto de O). */
export function fsFelleniusGen(sl: Slice[], O: Pivot, ld: Loading): number {
  let num = 0, den = 0;
  for (const s of sl) {
    const { dx, dy, ca, sa, a } = momentArms(s, O);
    const W = wv(s, ld), H = ld.kh * s.W, U = s.u * s.l;
    const Np = Math.max(W * ca - H * sa - U, 0);
    const N = Np + U;
    num += (s.c * s.l + Np * Math.tan(s.phi)) * a;
    den += -dx * W - (s.yg - O.y) * H + dx * N * ca - dy * N * sa;
  }
  return den > 1e-9 ? num / den : Infinity;
}

/** Bishop simplificado generalizado: N por equilibrio vertical (sin cortante entre dovelas) y momentos respecto de O. */
export function fsBishopGen(sl: Slice[], O: Pivot, ld: Loading, F0 = 1.5): number {
  let F = F0;
  for (let it = 0; it < 150; it++) {
    let num = 0, den = 0;
    for (const s of sl) {
      const { dx, dy, ca, sa, a } = momentArms(s, O);
      const W = wv(s, ld), H = ld.kh * s.W, U = s.u * s.l, tp = Math.tan(s.phi);
      const m = mAlpha(s, F);
      if (m <= 0.02) return NaN;
      const N = (W - ((s.c * s.l - U * tp) * sa) / F) / m;
      const Np = Math.max(N - U, 0);
      num += (s.c * s.l + Np * tp) * a;
      den += -dx * W - (s.yg - O.y) * H + dx * N * ca - dy * N * sa;
    }
    if (den <= 1e-9) return Infinity;
    const Fn = num / den;
    if (!isFinite(Fn) || Fn <= 0) return NaN;
    if (Math.abs(Fn - F) < 1e-6) return Fn;
    // relajación para evitar oscilaciones en superficies muy irregulares
    F = it < 20 ? Fn : 0.5 * (F + Fn);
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

/** Factor de corrección de Janbu f0 = 1 + b1·[d/L − 1.4·(d/L)²]; d = profundidad máxima bajo la cuerda entrada–salida. */
export function janbuF0(sl: Slice[], xa: number, xb: number, ya: number, yb: number): { f0: number; b1: number; dL: number } {
  const anyC = sl.some((s) => s.c > 1e-9), anyPhi = sl.some((s) => s.phi > 1e-9);
  const b1 = anyC && anyPhi ? 0.5 : anyC ? 0.69 : 0.31;
  const L = Math.hypot(xb - xa, yb - ya);
  let d = 0;
  for (const s of sl) {
    const yChord = ya + ((s.x - xa) * (yb - ya)) / Math.max(xb - xa, 1e-9);
    d = Math.max(d, ((yChord - s.yb) * (xb - xa)) / Math.max(L, 1e-9));
  }
  const dL = L > 0 ? d / L : 0;
  return { f0: 1 + b1 * (dL - 1.4 * dL * dL), b1, dL };
}

/**
 * Spencer: resultante entre dovelas Q con inclinación θ constante que pasa por el centro de la base.
 * Q = [c·l + (Wv·cosα − H·senα − u·l)·tanφ − F·(Wv·senα + H·cosα)] / [F·cos(α+θ) + tanφ·sen(α+θ)],  H = kh·W.
 * Fuerzas: ΣQ = 0.  Momentos respecto de O: ΣQ·[(x − xo)·senθ − (yb − yo)·cosθ] + ΣH·(yg − yb) = 0.
 * (Con ΣQ = 0 el resultado no depende de O.)
 */
export function spencer(sl: Slice[], O: Pivot, ld: Loading, Fguess = 1.5, minM = 0.02): { F: number; theta: number } | null {
  const n = sl.length;
  const al = new Float64Array(n), tp = new Float64Array(n), A = new Float64Array(n), B = new Float64Array(n), dx = new Float64Array(n), dy = new Float64Array(n);
  let Hm = 0;
  sl.forEach((s, i) => {
    const ca = Math.cos(s.alpha), sa = Math.sin(s.alpha), t = Math.tan(s.phi), H = ld.kh * s.W, W = wv(s, ld);
    al[i] = s.alpha;
    tp[i] = t;
    A[i] = s.c * s.l + (W * ca - H * sa - s.u * s.l) * t;
    B[i] = W * sa + H * ca;
    dx[i] = s.x - O.x;
    dy[i] = s.yb - O.y;
    Hm += H * (s.yg - s.yb);
  });
  const g = (F: number, th: number, moment: boolean): number | null => {
    const st = Math.sin(th), ct = Math.cos(th);
    let sum = 0;
    for (let i = 0; i < n; i++) {
      const den = F * Math.cos(al[i] + th) + tp[i] * Math.sin(al[i] + th);
      if (den <= minM * F) return null;
      const q = (A[i] - F * B[i]) / den;
      sum += moment ? q * (dx[i] * st - dy[i] * ct) : q;
    }
    return moment ? sum + Hm : sum;
  };
  // raíz en F cerca del valor de partida: se abre el intervalo hacia ambos lados y se biseca
  const solve = (th: number, moment: boolean, guess: number): number | null => {
    const v0 = g(guess, th, moment);
    let up = { F: guess, v: v0 }, dn = { F: guess, v: v0 };
    const bis = (lo: number, hi: number, vlo: number) => {
      for (let it = 0; it < 60; it++) {
        const mid = 0.5 * (lo + hi);
        const vm = g(mid, th, moment);
        if (vm === null) return null;
        if (vlo * vm <= 0) hi = mid;
        else { lo = mid; vlo = vm; }
        if (hi - lo < 1e-7 * hi) break;
      }
      return 0.5 * (lo + hi);
    };
    for (let k = 1; k <= 32; k++) {
      const Fu = guess * Math.pow(1.15, k), vu = g(Fu, th, moment);
      if (up.v !== null && vu !== null && up.v * vu <= 0) return bis(up.F, Fu, up.v);
      up = { F: Fu, v: vu };
      const Fd = guess / Math.pow(1.15, k);
      if (Fd < 0.03) continue;
      const vd = g(Fd, th, moment);
      if (dn.v !== null && vd !== null && dn.v * vd <= 0) return bis(Fd, dn.F, vd);
      dn = { F: Fd, v: vd };
    }
    return null;
  };
  let last = Fguess > 0 && isFinite(Fguess) ? Fguess : 1.5;
  const diff = (th: number) => {
    const a = solve(th, false, last);
    const b = solve(th, true, last);
    if (a === null || b === null) return null;
    last = b;
    return { d: a - b, F: b };
  };
  const d0 = diff(0);
  if (!d0) return null;
  if (Math.abs(d0.d) < 1e-6) return { F: d0.F, theta: 0 };
  // barrido de θ desde 0 hacia ambos lados (4°) y bisección en el primer cambio de signo
  const step = 4 * DEG;
  const sides = [{ s: 1, th: 0, d: d0.d, ok: true }, { s: -1, th: 0, d: d0.d, ok: true }];
  for (let k = 1; k <= 18; k++) {
    for (const sd of sides) {
      if (!sd.ok) continue;
      last = d0.F;
      const th = sd.s * k * step;
      const r = diff(th);
      if (!r) { sd.ok = false; continue; }
      if (sd.d * r.d <= 0) {
        let lo = sd.th, hi = th, dlo = sd.d, F = r.F;
        for (let it = 0; it < 40; it++) {
          const mid = 0.5 * (lo + hi);
          const dm = diff(mid);
          if (!dm) break;
          F = dm.F;
          if (dlo * dm.d <= 0) hi = mid;
          else { lo = mid; dlo = dm.d; }
          if (Math.abs(hi - lo) < 2e-5) break;
        }
        return { F, theta: 0.5 * (lo + hi) };
      }
      sd.th = th;
      sd.d = r.d;
    }
  }
  return null;
}

// ---------------------------------------------------------------- superficies
/** Geometría de una superficie en coordenadas del modelo. */
interface SurfGeom {
  circle: Circle | null;
  /** poligonal (no circular), con x creciente; vacía para círculos */
  pts: Pt[];
  xa: number;
  xb: number;
  ya: number;
  yb: number;
  pivot: Pivot;
}

interface Eval {
  geom: SurfGeom;
  slices: Slice[];
  F: number;
}

interface SurfParams {
  xa: number;
  xb: number;
  /** semiángulo central del arco, rad */
  psi: number;
}

interface CircTrial extends SurfParams, Eval {}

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

/** Eje de giro de una superficie no circular: centro del círculo por la entrada, el punto más profundo y la salida. */
function polyPivot(pts: Pt[]): Pivot {
  const A = pts[0], B = pts[pts.length - 1];
  const L = Math.hypot(B.x - A.x, B.y - A.y) || 1;
  let D = pts[Math.floor(pts.length / 2)], dmax = -Infinity;
  for (const q of pts) {
    const d = ((B.x - A.x) * (A.y - q.y) - (A.x - q.x) * (B.y - A.y)) / L;
    if (d > dmax) { dmax = d; D = q; }
  }
  const ax = A.x, ay = A.y, bx = D.x, by = D.y, cx = B.x, cy = B.y;
  const det = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(det) > 1e-9 && dmax > 0.02 * L) {
    const s1 = ax * ax + ay * ay, s2 = bx * bx + by * by, s3 = cx * cx + cy * cy;
    const ox = (s1 * (by - cy) + s2 * (cy - ay) + s3 * (ay - by)) / det;
    const oy = (s1 * (cx - bx) + s2 * (ax - cx) + s3 * (bx - ax)) / det;
    if (oy > Math.max(ay, cy) && isFinite(ox) && isFinite(oy) && Math.hypot(ox - ax, oy - ay) < 20 * L) return { x: ox, y: oy };
  }
  return { x: (A.x + B.x) / 2, y: Math.max(A.y, B.y) + 0.75 * L };
}

/** Admisibilidad cinemática: la inclinación de la base no aumenta de la entrada a la salida (masa convexa). */
function admissible(pts: Pt[]): boolean {
  let prev = Infinity;
  for (let j = 0; j < pts.length - 1; j++) {
    const dxs = pts[j + 1].x - pts[j].x;
    if (dxs < 0.02) return false;
    const a = Math.atan2(pts[j].y - pts[j + 1].y, dxs);
    if (j === 0 && a > 88 * DEG) return false;
    if (a > prev + 3 * DEG) return false;
    prev = a;
  }
  return prev >= -70 * DEG;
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

/**
 * Límite de mα (y de su equivalente en Spencer, cos(α+θ) + senα(α+θ)·tanφ/F) en superficies no circulares: por debajo de
 * 0.2 la normal en la base se vuelve inestable y la búsqueda encontraría soluciones espurias.
 */
const M_MIN = 0.2;

function fsOf(method: SlopeMethod, sl: Slice[], g: SurfGeom, ld: Loading): number {
  if (method === 'fellenius') return g.circle ? fsFellenius(sl, g.circle, ld) : fsFelleniusGen(sl, g.pivot, ld);
  if (method === 'bishop') return g.circle ? fsBishop(sl, g.circle, ld) : fsBishopGen(sl, g.pivot, ld);
  const J0 = fsJanbu0(sl, ld);
  if (method === 'janbu') return J0 * janbuF0(sl, g.xa, g.xb, g.ya, g.yb).f0;
  const s = spencer(sl, g.pivot, ld, isFinite(J0) ? J0 : 1.5, g.circle ? 0.02 : M_MIN);
  return s ? s.F : NaN;
}

function allFs(sl: Slice[], g: SurfGeom, ld: Loading): FsSet {
  const j0 = fsJanbu0(sl, ld);
  const f0 = janbuF0(sl, g.xa, g.xb, g.ya, g.yb).f0;
  const bishop = g.circle ? fsBishop(sl, g.circle, ld) : fsBishopGen(sl, g.pivot, ld);
  const sp = spencer(sl, g.pivot, ld, isFinite(bishop) ? bishop : isFinite(j0) ? j0 : 1.5, g.circle ? 0.02 : M_MIN);
  return { fellenius: g.circle ? fsFellenius(sl, g.circle, ld) : fsFelleniusGen(sl, g.pivot, ld), bishop, janbu0: j0, janbu: j0 * f0, f0, spencer: sp?.F ?? null, theta: sp?.theta ?? null };
}

export interface SurfaceResult {
  kind: 'circle' | 'poly';
  /** círculo en coordenadas del usuario (null en superficies no circulares) */
  circle: Circle | null;
  /** traza de la superficie en coordenadas del usuario (vértices de la poligonal o arco muestreado) */
  pts: Pt[];
  /** punto respecto del cual se toman momentos (centro del círculo o eje de giro) */
  pivot: Pivot;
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
  /** superficies evaluadas (las más críticas) para dibujar */
  surfaces: { circle: Circle | null; pts: Pt[] | null; F: number; xa: number; xb: number }[];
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
const ptsUser = (md: Model, p: Pt[]) => (md.mirrored ? mirrorPts(p) : p);

function arcPts(c: Circle, xa: number, xb: number, n = 48): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i <= n; i++) {
    const x = xa + ((xb - xa) * i) / n;
    out.push({ x, y: c.yc - Math.sqrt(Math.max(c.R * c.R - (x - c.xc) ** 2, 0)) });
  }
  return out;
}

function finalize(md: Model, e: Eval, ld: Loading): SurfaceResult {
  const g = e.geom;
  const fs = allFs(e.slices, g, ld);
  const slices = (md.mirrored ? [...e.slices].reverse() : e.slices).map((s) => ({ ...s, x: xUser(md, s.x) }));
  return {
    kind: g.circle ? 'circle' : 'poly',
    circle: g.circle ? toUser(md, g.circle) : null,
    pts: ptsUser(md, g.circle ? arcPts(g.circle, g.xa, g.xb) : g.pts),
    pivot: { x: xUser(md, g.pivot.x), y: g.pivot.y },
    xEntry: xUser(md, g.xa),
    xExit: xUser(md, g.xb),
    F: e.F,
    fs,
    slices,
    Wtot: e.slices.reduce((a, s) => a + s.W, 0),
    maxDepth: Math.max(...e.slices.map((s) => s.ys - s.yb), 0),
  };
}

function checkMass(md: Model, sl: Slice[], minDepth: number): boolean {
  if (sl.length < 3) return false;
  let depth = 0;
  for (const s of sl) {
    depth = Math.max(depth, s.ys - s.yb);
    if (s.yb < bedrockTop(md, s.x) - 1e-6) return false;
  }
  return depth >= minDepth;
}

/** Evalúa un círculo (coordenadas del modelo). */
function evalCircle(md: Model, c: Circle, xa: number, xb: number, ld: Loading, method: SlopeMethod, nSlices: number, minDepth: number): Eval | null {
  const sl = makeSlices(md, c, xa, xb, nSlices);
  if (!checkMass(md, sl, minDepth)) return null;
  const geom: SurfGeom = { circle: c, pts: [], xa, xb, ya: polyY(md.surface, xa), yb: polyY(md.surface, xb), pivot: { x: c.xc, y: c.yc } };
  const F = fsOf(method, sl, geom, ld);
  if (!isFinite(F) || F <= 0) return null;
  return { geom, slices: sl, F };
}

/** Evalúa una poligonal (coordenadas del modelo); los extremos se llevan a la superficie del terreno. */
function evalPoly(md: Model, raw: Pt[], ld: Loading, method: SlopeMethod, nSlices: number, minDepth: number, kinematic = true): Eval | null {
  if (raw.length < 2) return null;
  const pts = raw.map((q) => ({ ...q }));
  pts[0].y = polyY(md.surface, pts[0].x);
  pts[pts.length - 1].y = polyY(md.surface, pts[pts.length - 1].x);
  if (pts[0].x < md.x0 - 1e-9 || pts[pts.length - 1].x > md.x1 + 1e-9) return null;
  for (let j = 1; j < pts.length; j++) if (pts[j].x <= pts[j - 1].x) return null;
  for (let j = 1; j < pts.length - 1; j++) if (pts[j].y > polyY(md.surface, pts[j].x) - 0.01) return null;
  if (kinematic && !admissible(pts)) return null;
  const sl = makeSlicesPoly(md, pts, nSlices);
  if (!sl || !checkMass(md, sl, minDepth)) return null;
  const geom: SurfGeom = { circle: null, pts, xa: pts[0].x, xb: pts[pts.length - 1].x, ya: pts[0].y, yb: pts[pts.length - 1].y, pivot: polyPivot(pts) };
  const F = fsOf(method, sl, geom, ld);
  if (!isFinite(F) || F <= 0) return null;
  // admisibilidad numérica: mα ≥ 0.2 en todas las dovelas (con el F obtenido)
  if (kinematic && sl.some((s) => mAlpha(s, F) < M_MIN)) return null;
  return { geom, slices: sl, F };
}

/** Poligonal que aproxima un arco con n tramos. */
function circleToPoly(c: Circle, xa: number, xb: number, n: number): Pt[] {
  return arcPts(c, xa, xb, Math.max(3, n));
}

/** Punto donde una recta que sale de P con inclinación β (hacia arriba, sentido dir = ±1 en x) corta la superficie. */
function rayToSurface(md: Model, P: Pt, beta: number, dir: number): Pt | null {
  const f = (t: number) => P.y + t * Math.sin(beta) - polyY(md.surface, P.x + dir * t * Math.cos(beta));
  if (f(0) >= 0) return null;
  let lo = 0, hi = 0.5;
  while (f(hi) < 0) {
    hi *= 1.6;
    if (hi > 1e4) return null;
  }
  for (let k = 0; k < 50; k++) { const m = (lo + hi) / 2; if (f(m) < 0) lo = m; else hi = m; }
  const x = P.x + dir * hi * Math.cos(beta);
  if (x < md.x0 || x > md.x1) return null;
  return { x, y: polyY(md.surface, x) };
}

/**
 * Superficies de bloque: base a lo largo del contacto inferior de cada estrato (donde suelen estar los estratos débiles),
 * cuña activa hacia la cresta a 45° + φ/2 y cuña pasiva hacia el pie a 45° − φ/2.
 */
function blockSurfaces(md: Model, span: number): Pt[][] {
  const out: Pt[][] = [];
  const nx = 10;
  for (let k = 0; k < md.layers.length - 1; k++) {
    if (md.layers[k].bedrock || !md.layers[k].bottom.length) continue;
    const phiA = md.layers[k].phi;
    const off = 0.05;
    const yBase = (x: number) => layerBottom(md, k, x) + off;
    const xs: number[] = [];
    for (let i = 0; i <= nx; i++) xs.push(md.x0 + ((md.x1 - md.x0) * (i + 0.5)) / (nx + 1));
    for (const xA of xs) {
      if (yBase(xA) > polyY(md.surface, xA) - 0.3) continue;
      for (const xB of xs) {
        if (xB - xA < Math.max(1, 0.05 * span) || yBase(xB) > polyY(md.surface, xB) - 0.3) continue;
        const A = { x: xA, y: yBase(xA) }, B = { x: xB, y: yBase(xB) };
        const E = rayToSurface(md, A, (45 + phiA / 2) * DEG, -1);
        const X = rayToSurface(md, B, (45 - phiA / 2) * DEG, 1);
        if (!E || !X) continue;
        // base por el contacto (con sus vértices intermedios, si los hay)
        const mid = md.layers[k].bottom.filter((q) => q.x > xA + 0.05 && q.x < xB - 0.05).map((q) => ({ x: q.x, y: q.y + off }));
        const cand = [E, A, ...mid, B, X];
        out.push(admissible(cand) ? cand : [E, A, B, X]);
      }
    }
  }
  return out;
}

/** Búsqueda local de la poligonal: mueve los vértices interiores en vertical y horizontal y los extremos sobre el terreno. */
function optimizePoly(seed: Eval, ev: (pts: Pt[]) => Eval | null, span: number, budget = 700): Eval {
  let best = seed;
  let step = Math.max(0.06 * (seed.geom.xb - seed.geom.xa), 0.1);
  let evals = 0;
  const minStep = Math.max(0.005 * span, 0.02);
  while (step >= minStep && evals < budget) {
    let improved = false;
    const P = best.geom.pts;
    for (let j = 0; j < P.length && evals < budget; j++) {
      const moves: [number, number][] = j === 0 || j === P.length - 1 ? [[step, 0], [-step, 0]] : [[0, step], [0, -step], [step * 0.6, 0], [-step * 0.6, 0]];
      for (const [mx, my] of moves) {
        const cand = best.geom.pts.map((q) => ({ ...q }));
        cand[j] = { x: cand[j].x + mx, y: cand[j].y + my };
        evals++;
        const r = ev(cand);
        if (r && r.F < best.F - 1e-7) { best = r; improved = true; break; }
      }
    }
    if (!improved) step /= 2;
  }
  return best;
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
  const inRange = (xa: number, xb: number) => S.auto || (xa >= ea - 1e-9 && xa <= eb + 1e-9 && xb >= xa0 - 1e-9 && xb <= xb0 + 1e-9);
  const nE = Math.max(3, Math.round(S.nEntry)), nX = Math.max(3, Math.round(S.nExit)), nR = Math.max(2, Math.round(S.nRadius));
  const psiLo = 6 * DEG, psiHi = 86 * DEG;
  const trials: CircTrial[] = [];
  let nTrials = 0;
  // con Spencer, la malla de círculos se ordena con Bishop (casi igual en círculos y mucho más rápido) y las mejores
  // superficies se recalculan y afinan con Spencer
  const gridMethod: SlopeMethod = S.method === 'spencer' ? 'bishop' : S.method;
  const tryP = (p: SurfParams, method: SlopeMethod = S.method): CircTrial | null => {
    nTrials++;
    if (p.xb - p.xa < minW || p.psi < psiLo * 0.5 || p.psi > psiHi) return null;
    if (p.xa < md.x0 - 1e-9 || p.xb > md.x1 + 1e-9) return null;
    const c = circleOf(md, p);
    if (!c) return null;
    // el arco no debe cortar la superficie antes de la salida (sería otra superficie)
    const ends = circleEnds(md, c);
    if (!ends || Math.abs(ends.xa - p.xa) > 0.02 * span + 0.05 || Math.abs(ends.xb - p.xb) > 0.02 * span + 0.05) return null;
    const ev = evalCircle(md, c, p.xa, p.xb, ld, method, nS, S.minDepth);
    return ev ? { ...p, ...ev } : null;
  };
  // malla de entradas y salidas: uniforme y, además, densificada alrededor de los quiebres del terreno (corona y pie),
  // donde suelen estar las superficies críticas pequeñas que una malla uniforme gruesa no alcanza
  const dLoc = Math.max(0.25, 0.008 * span);
  const near = md.surface.slice(1, -1).flatMap((v) => [-4, -2, -1, 0, 1, 2, 4].map((k) => v.x + k * dLoc));
  const xsOf = (lo: number, hi: number, n: number) => {
    const u = Array.from({ length: n }, (_, i) => lo + ((hi - lo) * i) / (n - 1));
    const all = [...u, ...near.filter((x) => x > lo + 1e-9 && x < hi - 1e-9)].sort((a, b) => a - b);
    return all.filter((x, i) => i === 0 || x - all[i - 1] > 0.4 * dLoc);
  };
  const xsE = xsOf(ea, eb, nE), xsX = xsOf(xa0, xb0, nX);
  for (const xa of xsE) {
    for (const xb of xsX) {
      if (xb - xa < minW) continue;
      for (let k = 0; k < nR; k++) {
        const psi = psiLo + ((psiHi - psiLo) * k) / (nR - 1);
        const t = tryP({ xa, xb, psi }, gridMethod);
        if (t) trials.push(t);
      }
    }
  }
  let nValid = trials.length;
  trials.sort((a, b) => a.F - b.F);
  if (gridMethod !== S.method) {
    const re: CircTrial[] = [];
    for (const t of trials.slice(0, 60)) {
      const r = tryP(t);
      if (r) re.push(r);
    }
    // si Spencer no tiene solución en ninguna, se conserva el orden de Bishop
    if (re.length) trials.splice(0, trials.length, ...re.sort((a, b) => a.F - b.F));
  }
  // búsqueda local (patrón) desde las mejores superficies
  const distinct = <T extends { geom: SurfGeom }>(list: T[], n: number) => {
    const out: T[] = [];
    for (const t of list) {
      if (out.length >= n) break;
      if (out.every((s) => Math.abs(s.geom.xa - t.geom.xa) + Math.abs(s.geom.xb - t.geom.xb) > 0.05 * span)) out.push(t);
    }
    return out;
  };
  if (S.refine && trials.length) {
    // semillas: las mejores superficies distintas y la mejor de cada zona (entrada o salida cerca de cada quiebre del terreno)
    const seeds = distinct(trials, 4);
    for (const v of md.surface.slice(1, -1)) {
      for (const key of ['xa', 'xb'] as const) {
        const z = trials.find((t) => Math.abs(t[key] - v.x) < 0.08 * span);
        if (z && !seeds.includes(z)) seeds.push(z);
      }
    }
    for (const s0 of seeds) {
      let best = s0;
      let st = { xa: Math.max((eb - ea) / (nE - 1), 0.1), xb: Math.max((xb0 - xa0) / (nX - 1), 0.1), psi: (psiHi - psiLo) / (nR - 1) };
      for (let it = 0; it < 14; it++) {
        let improved = false;
        for (const [k, d] of [['xa', 1], ['xa', -1], ['xb', 1], ['xb', -1], ['psi', 1], ['psi', -1]] as const) {
          const p: SurfParams = { xa: best.xa, xb: best.xb, psi: best.psi };
          p[k] += d * st[k];
          if (!inRange(p.xa, p.xb)) continue;
          const t = tryP(p);
          if (t && t.F < best.F - 1e-6) { best = t; improved = true; }
        }
        if (!improved) st = { xa: st.xa / 2, xb: st.xb / 2, psi: st.psi / 2 };
        if (st.xa < 0.01 && st.xb < 0.01 && st.psi < 0.002) break;
      }
      trials.push(best);
    }
    trials.sort((a, b) => a.F - b.F);
    // afinamiento por zoom: malla local 5×5×5 alrededor de las mejores superficies, con paso decreciente
    // (más robusto que la búsqueda por patrón cuando el FS varía de forma irregular, como en círculos pequeños del pie)
    for (const s0 of distinct(trials, 4)) {
      let best = s0;
      let st = { xa: Math.max(2 * dLoc, 0.15), xb: Math.max(2 * dLoc, 0.15), psi: 4 * DEG };
      for (let lv = 0; lv < 4; lv++) {
        const c0 = best;
        for (let i = -2; i <= 2; i++) for (let j = -2; j <= 2; j++) for (let k = -2; k <= 2; k++) {
          if (!i && !j && !k) continue;
          const p: SurfParams = { xa: c0.xa + i * st.xa, xb: c0.xb + j * st.xb, psi: c0.psi + k * st.psi };
          if (!inRange(p.xa, p.xb)) continue;
          const t = tryP(p, gridMethod);
          if (t && t.F < best.F - 1e-7) best = t;
        }
        st = { xa: st.xa / 2.5, xb: st.xb / 2.5, psi: st.psi / 2.5 };
      }
      // la malla local se ordena con el método rápido; la superficie final se evalúa con el método elegido
      const fin = best === s0 ? null : gridMethod === S.method ? best : tryP(best);
      if (fin) trials.push(fin);
    }
    trials.sort((a, b) => a.F - b.F);
  }

  // superficies no circulares: círculos críticos convertidos en poligonales y bloques por los contactos, optimizados
  const polys: Eval[] = [];
  if (S.shape === 'noncircular') {
    const nV = Math.max(3, Math.round(S.nVertices));
    const ev = (p: Pt[]) => {
      nTrials++;
      if (!inRange(p[0].x, p[p.length - 1].x)) return null;
      return evalPoly(md, p, ld, S.method, nS, S.minDepth);
    };
    const seeds: Eval[] = [];
    for (const t of distinct(trials, 3)) {
      const e = ev(circleToPoly(t.geom.circle!, t.xa, t.xb, nV));
      if (e) seeds.push(e);
    }
    if (S.block) {
      const blocks: Eval[] = [];
      for (const b of blockSurfaces(md, span)) {
        const e = ev(b);
        if (e) blocks.push(e);
      }
      nValid += blocks.length;
      blocks.sort((a, b) => a.F - b.F);
      seeds.push(...distinct(blocks, 2));
      polys.push(...blocks.slice(0, 12));
    }
    for (const sd of seeds) {
      const best = optimizePoly(sd, ev, span);
      polys.push(best);
      nValid++;
    }
    polys.sort((a, b) => a.F - b.F);
  }

  const bestCirc = trials[0] ?? null;
  const bestPoly = polys[0] ?? null;
  const crit: Eval | null = bestPoly && (!bestCirc || bestPoly.F < bestCirc.F) ? bestPoly : bestCirc;
  const critical = crit ? finalize(md, crit, ld) : null;

  // superficie del usuario
  let manual: SurfaceResult | null = null;
  const mu = inp.manual;
  if (mu.on && mu.kind === 'circle' && mu.R > 0) {
    const c: Circle = md.mirrored ? { xc: -mu.xc, yc: mu.yc, R: mu.R } : { xc: mu.xc, yc: mu.yc, R: mu.R };
    const ends = circleEnds(md, c);
    if (ends) {
      const e = evalCircle(md, c, ends.xa, ends.xb, ld, S.method, nS, 0);
      if (e) manual = finalize(md, e, ld);
    }
  } else if (mu.on && mu.kind === 'poly' && mu.pts.length >= 2) {
    const p = md.mirrored ? mirrorPts(sortX(mu.pts)) : sortX(mu.pts);
    const e = evalPoly(md, p, ld, S.method, nS, 0, false);
    if (e) manual = finalize(md, e, ld);
  }

  // superficies para dibujar: las más críticas, sin repetir casi iguales
  const surfaces: CaseResult['surfaces'] = [];
  for (const t of polys.slice(0, 15)) surfaces.push({ circle: null, pts: ptsUser(md, t.geom.pts), F: t.F, xa: xUser(md, t.geom.xa), xb: xUser(md, t.geom.xb) });
  for (const t of trials) {
    if (surfaces.length >= 45) break;
    const cu = toUser(md, t.geom.circle!);
    if (surfaces.some((s) => s.circle && Math.abs(s.circle.xc - cu.xc) + Math.abs(s.circle.yc - cu.yc) + Math.abs(s.circle.R - cu.R) < 0.02 * span)) continue;
    surfaces.push({ circle: cu, pts: null, F: t.F, xa: xUser(md, t.xa), xb: xUser(md, t.xb) });
  }
  surfaces.sort((a, b) => a.F - b.F);
  // el estado y la relación D/C del caso son los de la búsqueda automática; la superficie del usuario se verifica aparte
  const Fa = critical?.F ?? Infinity;
  const ratio = isFinite(Fa) ? cs.FSmin / Fa : 0;
  return { case: cs, critical, manual, surfaces, nTrials, nValid, ok: isFinite(Fa) ? Fa >= cs.FSmin - 1e-9 : true, ratio };
}

/** Descripción corta de una superficie (para verificaciones y resúmenes). */
export function surfaceLabel(s: SurfaceResult): string {
  return s.circle ? `círculo (${s.circle.xc.toFixed(2)}; ${s.circle.yc.toFixed(2)}) R = ${s.circle.R.toFixed(2)} m` : `superficie no circular de ${s.pts.length} vértices, x = ${s.xEntry.toFixed(2)} a ${s.xExit.toFixed(2)} m`;
}

export function analyzeSlope(inp: SlopeInput): SlopeResults {
  const warnings: string[] = [];
  const checks: SlopeResults['checks'] = [];
  if (inp.surface.length < 2) throw new Error('La superficie del terreno necesita al menos dos puntos.');
  if (!inp.layers.length) throw new Error('Defina al menos un estrato.');
  const cases = inp.cases.map((cs) => caseAnalysis(inp, cs));
  const label = SLOPE_METHODS.find((m) => m.id === inp.search.method)?.short ?? inp.search.method;
  if (inp.search.shape === 'noncircular' && (inp.search.method === 'bishop' || inp.search.method === 'fellenius')) {
    warnings.push(`En superficies no circulares, ${label} solo satisface el equilibrio de momentos respecto de un eje de giro (el resultado depende de ese punto); se recomienda buscar con Spencer o con Janbu.`);
  }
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
      detail: `FS = ${c.F.toFixed(3)} (${label}) ${r.ok ? '≥' : '<'} ${r.case.FSmin.toFixed(2)}${r.case.kh || r.case.kv ? ` · kh = ${r.case.kh}, kv = ${r.case.kv}` : ''}; ${c.kind === 'poly' ? 'superficie no circular; ' : ''}Fellenius ${c.fs.fellenius.toFixed(3)}, Bishop ${c.fs.bishop.toFixed(3)}, Janbu ${c.fs.janbu.toFixed(3)}${sp !== null ? `, Spencer ${sp.toFixed(3)}` : ''}`,
    });
    if (r.manual) {
      if (r.manual.F < c.F - 5e-4) warnings.push(`${r.case.name}: la superficie del usuario (FS = ${r.manual.F.toFixed(3)}) es más crítica que la hallada por la búsqueda automática (FS = ${c.F.toFixed(3)}); amplíe la búsqueda (más entradas, salidas y radios) o use esa superficie como referencia.`);
      checks.push({ name: `Talud · ${r.case.name} (superficie del usuario)`, ratio: r.case.FSmin / r.manual.F, ok: r.manual.F >= r.case.FSmin - 1e-9, detail: `${surfaceLabel(r.manual)}: FS = ${r.manual.F.toFixed(3)} (${label}) ${r.manual.F >= r.case.FSmin - 1e-9 ? '≥' : '<'} ${r.case.FSmin.toFixed(2)}` });
    }
    const md = buildModel(inp, r.case.water);
    const edge = 0.01 * (md.x1 - md.x0) + 0.05;
    if (Math.abs(c.xEntry - inp.surface[0].x) < edge || Math.abs(c.xEntry - inp.surface[inp.surface.length - 1].x) < edge || Math.abs(c.xExit - inp.surface[0].x) < edge || Math.abs(c.xExit - inp.surface[inp.surface.length - 1].x) < edge) {
      warnings.push(`${r.case.name}: la superficie crítica llega al borde del modelo; amplíe la geometría (o los límites de búsqueda) para confirmar que no hay superficies más críticas.`);
    }
    if (!inp.search.auto) {
      const e = inp.search.entry, x = inp.search.exit;
      const near = (v: number, a: number, b: number) => Math.min(Math.abs(v - a), Math.abs(v - b)) < edge;
      if (near(c.xEntry, e.x1, e.x2) || near(c.xExit, x.x1, x.x2)) warnings.push(`${r.case.name}: la superficie crítica está en el límite de la zona de búsqueda; amplíe los rangos de entrada y salida.`);
    }
    if (c.slices.some((s) => mAlpha(s, c.fs.bishop) < 0.2)) warnings.push(`${r.case.name}: hay dovelas con mα < 0.2 en la superficie crítica (base muy inclinada en el pie); el resultado de Bishop/Janbu puede ser poco fiable.`);
    if (sp === null) warnings.push(`${r.case.name}: el método de Spencer no tiene solución con inclinación constante de las fuerzas entre dovelas en la superficie crítica (habitual con entradas muy empinadas, donde se formaría una grieta de tracción); se informan los demás métodos.`);
    else if (Math.abs(sp - c.fs.bishop) / c.fs.bishop > 0.07) warnings.push(`${r.case.name}: Spencer (${sp.toFixed(3)}) difiere más de 7 % de Bishop (${c.fs.bishop.toFixed(3)}); revise la superficie crítica${c.kind === 'poly' ? ' (en superficies no circulares rige el método que satisface ambos equilibrios)' : ''}.`);
  }
  // extensión del dibujo
  const xs = inp.surface.map((q) => q.x), ys = inp.surface.map((q) => q.y);
  let ymin = Math.min(...ys);
  const arcBottom = (c: Circle, xa: number, xb: number) => (c.xc >= Math.min(xa, xb) && c.xc <= Math.max(xa, xb) ? c.yc - c.R : Math.min(...[xa, xb].map((x) => c.yc - Math.sqrt(Math.max(c.R * c.R - (x - c.xc) ** 2, 0)))));
  for (const r of cases) {
    for (const s of [r.critical, r.manual]) if (s) ymin = Math.min(ymin, ...s.pts.map((q) => q.y));
    for (const s of r.surfaces) ymin = Math.min(ymin, s.circle ? arcBottom(s.circle, s.xa, s.xb) : Math.min(...s.pts!.map((q) => q.y)));
  }
  for (const l of inp.layers.slice(0, -1)) for (const q of l.bottom) ymin = Math.min(ymin, q.y);
  let ymax = Math.max(...ys, ...(inp.water.on ? inp.water.pts.map((q) => q.y) : []));
  // el centro de los círculos críticos se incluye si no agranda demasiado el dibujo
  const h0 = Math.max(ymax - ymin, 1);
  for (const r of cases) for (const s of [r.critical, r.manual]) if (s?.circle && s.circle.yc + 0.3 <= ymax + 0.8 * h0) ymax = Math.max(ymax, s.circle.yc + 0.3);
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
