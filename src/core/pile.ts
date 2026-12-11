// Análisis y diseño de grupos de pilotes y cabezales (ACI 318 / AISC 360). Unidades: kN, m, MPa.
import { Pt, Poly, bbox, convexHull, offsetConvex, perimeter, pointInPolygon, polyProps, chordLength } from './geometry';
import { columnPoly } from './shapes';
import { chooseSpacing, findBar, developmentLength, hookDevelopment, barList, Detailing } from './materials';
import { flexureAs, flexureCapacity, oneWayVc, punchingVc, rhoMinSlab, PHI_FLEX, PHI_SHEAR } from './concrete';
import { PileInput, PileCombo, PileDef, SoilLayer, pilePositions, standardLayout, capColumns, comboColumnLoads, comboResultant } from './pileTypes';
import { capGeometry, lineSpan } from './pileCap';
import { stmDesign, StmResult } from './pileSTM';
import { liquefaction, settlement, groupLateral, effectiveStressProfile, layerIndexAt, LiqResult, SettleResult, GroupLateral } from './pileExtra';
import { socketLateralUnit, SocketLatUnit } from './pileSocketLateral';
import { validatePile, sanitizeLayers, INPUT_CHECK } from './validate';
import { PileProps, pileProps, concretePhiMn, concreteShear, concreteSteelRatio, steelCapacity, steelInteraction, lateralPile, SteelCap, Lateral } from './pileStruct';

export interface PCheck {
  name: string;
  ratio: number;
  ok: boolean;
  detail: string;
  advisory?: boolean;
}

// ---------------------------------------------------------------- reacciones
export function solveReactions(pts: Pt[], P: number, Qx: number, Qy: number): { R: number[]; unresolved: boolean } {
  const n = pts.length;
  if (!n) return { R: [], unresolved: false };
  const cx = pts.reduce((s, p) => s + p.x, 0) / n;
  const cy = pts.reduce((s, p) => s + p.y, 0) / n;
  let Sxx = 0, Syy = 0, Sxy = 0;
  for (const p of pts) {
    Sxx += (p.x - cx) ** 2;
    Syy += (p.y - cy) ** 2;
    Sxy += (p.x - cx) * (p.y - cy);
  }
  const mx = Qx - P * cx;
  const my = Qy - P * cy;
  const tr = Sxx + Syy;
  const det = Sxx * Syy - Sxy * Sxy;
  let a = 0, b = 0, unresolved = false;
  if (tr < 1e-9) unresolved = Math.hypot(mx, my) > 1e-6;
  else if (det > 1e-9 * tr * tr) {
    a = (mx * Syy - my * Sxy) / det;
    b = (my * Sxx - mx * Sxy) / det;
  } else {
    // grupo alineado: solo resiste momento en su propia dirección
    const l1 = tr / 2 + Math.sqrt(((Sxx - Syy) / 2) ** 2 + Sxy ** 2);
    let ux = 1, uy = 0;
    if (Math.abs(Sxy) > 1e-12) { ux = Sxy; uy = l1 - Sxx; const m = Math.hypot(ux, uy); ux /= m; uy /= m; }
    else if (Syy > Sxx) { ux = 0; uy = 1; }
    const mu = mx * ux + my * uy;
    const mp = -mx * uy + my * ux;
    a = (mu / l1) * ux;
    b = (mu / l1) * uy;
    unresolved = Math.abs(mp) > 1e-6 * Math.max(1, Math.abs(mu));
  }
  return { R: pts.map((p) => P / n + a * (p.x - cx) + b * (p.y - cy)), unresolved };
}

// ---------------------------------------------------------------- geotecnia
export interface GeoRow {
  layer: string;
  z0: number;
  z1: number;
  fs: number;
  Qs: number;
  note: string;
}
export interface GeoResult {
  mode: 'static' | 'user';
  rows: GeoRow[];
  Qs: number;
  Qb: number;
  qb: number;
  qbNote: string;
  Qult: number;
  QaC: number;
  QaT: number;
  Wpile: number;
  perim: number;
  Atip: number;
  /** fricción negativa total (kN) y su zona; capacidad con fricción negativa y post-licuación */
  Qneg: number;
  QaDD: number;
  QaLiq: number;
  QsLiq: number;
  /** socket en roca (si la punta está en roca) */
  rock?: RockSocket;
}
/** Socket en roca: parámetros de cálculo y condiciones de validez. */
export interface RockSocket {
  Ls: number; D: number; qu: number; rqd: number; etaM: number; C: number; fs: number; Ksp: number; dFac: number; qbRock: number; qbLimit: number; mob: number; QbEff: number; fsNote: string;
  /** qu usado en la fricción lateral: el menor entre la roca y el f′c del pilote (AASHTO 10.8.3.5.4b), MPa */
  quSide: number;
  /** límite de la adherencia concreto–roca 7.8·pa·√(f′c/pa), kPa (∞ en acero) */
  fsConc: number;
  /** s/D de las juntas usado en Ksp (limitado a 2) y δ/s */
  sD: number;
  dS: number;
  /** espesor de roca continua bajo la punta según el perfil, m */
  below: number;
  /** condiciones de aplicabilidad del método de punta (CFEM) que no se cumplen */
  cfemIssues: string[];
}

const PA = 101.3; // presión atmosférica, kPa

/** Reducción por discontinuidades según el RQD (criterio práctico). */
export function rockMassFactor(rqd: number): number {
  return rqd >= 90 ? 1 : rqd >= 70 ? 0.85 : rqd >= 50 ? 0.7 : rqd >= 25 ? 0.5 : 0.35;
}

function nqOf(phi: number): number {
  const t = Math.tan((phi * Math.PI) / 180);
  return Math.exp(Math.PI * t) * Math.tan(Math.PI / 4 + (phi * Math.PI) / 360) ** 2;
}

export function geoCapacity(inp: PileInput, props: PileProps, liq?: LiqResult): GeoResult {
  const g = inp.geo;
  const p = inp.pile;
  const W = props.w * p.L;
  if (g.mode === 'user') {
    return { mode: 'user', rows: [], Qs: 0, Qb: 0, qb: 0, qbNote: '', Qult: 0, QaC: g.QaC, QaT: g.QaT, Wpile: W, perim: props.perim, Atip: props.Atip, Qneg: 0, QaDD: g.QaC, QaLiq: g.QaC, QsLiq: 0 };
  }
  const layers = g.layers.length ? g.layers : [];
  const dz = 0.25;
  const nS = Math.max(Math.ceil(p.L / dz), 1);
  const dzz = p.L / nS;
  const layerAt = (z: number): SoilLayer => {
    let acc = 0;
    for (const l of layers) {
      acc += l.thk;
      if (z <= acc + 1e-9) return l;
    }
    return layers[layers.length - 1];
  };
  const layerIdx = (z: number) => {
    let acc = 0;
    for (let i = 0; i < layers.length; i++) {
      acc += layers[i].thk;
      if (z <= acc + 1e-9) return i;
    }
    return layers.length - 1;
  };
  const sv = effectiveStressProfile(inp, nS * dzz, dzz).sv;
  const zc = 15 * props.Dp;
  const kc = Math.min(nS - 1, Math.max(0, Math.floor(zc / dzz)));
  const rowsMap = new Map<number, GeoRow>();
  let Qs = 0;
  let Qdd = 0;
  let QsLiq = 0;
  let Ls = 0;
  const zn = g.neutralFrac * p.L;
  const deltaOf = (phi: number) => (p.kind === 'concrete' ? 0.75 * phi : Math.max(phi - 5, 1));
  // socket en roca (AASHTO 10.8.3.5.4b): en la fricción se usa el menor qu entre la roca y el concreto,
  // y la adherencia no supera 7.8·pa·√(f′c/pa)
  const sideQu = (qu: number) => (p.kind === 'concrete' ? Math.min(qu, p.fc) : qu);
  const fsConc = p.kind === 'concrete' ? 7.8 * PA * Math.sqrt((p.fc * 1000) / PA) : Infinity;
  for (let k = 0; k < nS; k++) {
    const z = (k + 0.5) * dzz;
    const li = layerIdx(z);
    const l = layers[li];
    const svk = sv[Math.min(k, kc)];
    let fs = 0;
    let note = '';
    if (l.kind === 'cohesive') {
      const psi = l.su / Math.max(svk, 1e-6);
      const al = l.alpha > 0 ? l.alpha : Math.min(1, psi <= 1 ? 0.5 * Math.pow(psi, -0.5) : 0.5 * Math.pow(psi, -0.25));
      fs = Math.min(al * l.su, l.fsMax);
      note = `α = ${al.toFixed(2)}${l.alpha > 0 ? '' : ' (API)'}, su = ${l.su}`;
    } else if (l.kind === 'granular') {
      fs = Math.min(l.K * svk * Math.tan((deltaOf(l.phi) * Math.PI) / 180), l.fsMax);
      note = `K·tanδ·σ′v, δ = ${deltaOf(l.phi).toFixed(1)}°, φ = ${l.phi}°`;
    } else if (l.kind === 'rock') {
      const C = l.rough ? 0.65 : 0.45;
      const quS = sideQu(l.qu);
      fs = Math.min(C * PA * Math.sqrt((quS * 1000) / PA) * rockMassFactor(l.rqd), l.fsMax, fsConc);
      note = `${l.rough ? 'Horvath–Kenney / AASHTO' : 'socket liso, C reducido'}: fs = ${C}·pa·√(qu/pa)·ηm, qu = ${quS < l.qu ? `f′c = ${quS}` : l.qu} MPa, RQD = ${l.rqd}%`;
      Ls += dzz;
    } else {
      fs = l.fs;
      note = 'fs ingresado';
    }
    const qs = fs * props.perim * dzz;
    Qs += qs;
    QsLiq += liq?.liquefied[li] ? qs * g.liqResid : qs;
    if (l.downdrag && z <= zn) Qdd += qs;
    const r = rowsMap.get(li) ?? { layer: l.name, z0: z - dzz / 2, z1: z + dzz / 2, fs: 0, Qs: 0, note };
    r.z1 = z + dzz / 2;
    r.fs += (fs * dzz); // se normaliza abajo
    r.Qs += qs;
    rowsMap.set(li, r);
  }
  const rows = [...rowsMap.values()].map((r) => ({ ...r, fs: r.fs / Math.max(r.z1 - r.z0, 1e-9) }));
  const lt = layerAt(p.L);
  const svTip = sv[Math.min(nS - 1, kc)];
  let qb = 0;
  let qbNote = '';
  let rockInfo: GeoResult['rock'];
  if (lt.kind === 'cohesive') {
    qb = Math.min(9 * lt.su, g.qbMax);
    qbNote = `qb = 9·su = ${(9 * lt.su).toFixed(0)} kPa`;
  } else if (lt.kind === 'granular') {
    const Nq = lt.Nq > 0 ? lt.Nq : nqOf(lt.phi);
    qb = Math.min(Nq * svTip, g.qbMax);
    qbNote = `qb = Nq·σ′v = ${Nq.toFixed(1)}·${svTip.toFixed(0)}`;
  } else if (lt.kind === 'rock') {
    // Canadian Foundation Engineering Manual / Rowe–Armitage: qb = 3·Ksp·d·qu
    const D = props.Dp;
    // CFEM: válido para 0.05 ≤ s/D ≤ 2, 0 ≤ δ/s ≤ 0.02, s > 0.3 m, δ < 5 mm (limpias) y D > 0.3 m
    const sD = Math.min(lt.jointS / D, 2);
    const dS = lt.aperture / 1000 / Math.max(lt.jointS, 1e-3);
    const cfemIssues: string[] = [];
    if (lt.jointS / D > 2) cfemIssues.push(`s/D = ${(lt.jointS / D).toFixed(2)} > 2 (se usa 2)`);
    if (lt.jointS / D < 0.05) cfemIssues.push(`s/D = ${(lt.jointS / D).toFixed(3)} < 0.05`);
    if (lt.jointS < 0.3) cfemIssues.push(`s = ${lt.jointS.toFixed(2)} m < 0.30 m`);
    if (dS > 0.02) cfemIssues.push(`δ/s = ${dS.toFixed(3)} > 0.02`);
    if (lt.aperture > 5) cfemIssues.push(`δ = ${lt.aperture} mm > 5 mm`);
    if (D < 0.3) cfemIssues.push(`D = ${D.toFixed(2)} m < 0.30 m`);
    const Ksp = (3 + sD) / (10 * Math.sqrt(1 + 300 * dS));
    const dFac = Math.min(1 + (0.4 * Ls) / D, 3);
    const etaM = rockMassFactor(lt.rqd);
    const qbRock = 3 * Ksp * dFac * lt.qu * 1000 * etaM;
    const qbLimit = (p.kind === 'concrete' ? 0.33 * p.fc : 0.5 * p.Fy) * 1000;
    qb = Math.min(qbRock, qbLimit);
    qbNote = `qb = 3·Ksp·d·qu·ηm = 3·${Ksp.toFixed(3)}·${dFac.toFixed(2)}·${(lt.qu).toFixed(1)} MPa·${etaM.toFixed(2)}${qb < qbRock ? ` (limitado por el material del pilote: ${(qbLimit / 1000).toFixed(1)} MPa)` : ''}`;
    // roca continua bajo la punta según el perfil
    let zBot = 0;
    const it = layerIdx(p.L);
    for (let i = 0; i < layers.length; i++) {
      if (i > it && layers[i].kind !== 'rock') break;
      zBot += layers[i].thk;
    }
    const below = Math.max(zBot - p.L, 0);
    rockInfo = { Ls, D, qu: lt.qu, rqd: lt.rqd, etaM, C: lt.rough ? 0.65 : 0.45, fs: rows.length ? rows[rows.length - 1].fs : 0, Ksp, dFac, qbRock, qbLimit, mob: g.socketQbMob, QbEff: 0, fsNote: lt.rough ? 'socket rugoso' : 'socket liso', quSide: sideQu(lt.qu), fsConc, sD, dS, below, cfemIssues };
  } else {
    qb = Math.min(lt.qb, g.qbMax);
    qbNote = 'qb ingresado';
  }
  const Qb = qb * props.Atip;
  // en roca, la punta se moviliza solo parcialmente cuando el fuste ya alcanzó su resistencia
  const QbEff = rockInfo ? Qb * g.socketQbMob : Qb;
  if (rockInfo) rockInfo.QbEff = QbEff;
  const Qult = Qs + Qb;
  const QaC = (Qs + QbEff) / g.FS;
  const QaT = (g.etaT * Qs) / g.FSt + W;
  const QaDD = Math.max(Qs - Qdd + QbEff, 0) / g.FS;
  const QaLiq = (QsLiq + QbEff) / 1.5;
  return { mode: 'static', rows, Qs, Qb, qb, qbNote, Qult, QaC, QaT, Wpile: W, perim: props.perim, Atip: props.Atip, Qneg: Qdd, QaDD, QaLiq, QsLiq, rock: rockInfo };
}

/** Eficiencia de grupo de Converse–Labarre (solo distribuciones en malla). */
export function groupEfficiency(inp: PileInput, Dp: number): { Eg: number; applicable: boolean } {
  const l = inp.layout;
  if (l.mode !== 'grid' || l.nx * l.ny < 2) return { Eg: 1, applicable: false };
  const m = l.ny, n = l.nx;
  const s = Math.min(n > 1 ? l.sx : Infinity, m > 1 ? l.sy : Infinity);
  const th = (Math.atan(Dp / s) * 180) / Math.PI;
  const Eg = 1 - (th * ((n - 1) * m + (m - 1) * n)) / (90 * m * n);
  return { Eg: Math.min(1, Math.max(Eg, 0.3)), applicable: true };
}

// ---------------------------------------------------------------- resultados
export interface ComboRes {
  combo: PileCombo;
  Pcol: number;
  Ptot: number;
  R: number[];
  Rmax: number;
  Rmin: number;
  H: number;
  Hpile: number;
  unresolved: boolean;
  ratioC: number;
  ratioT: number;
  lat: Lateral;
  /** pilote con la mayor presión lateral sobre la roca (socket) y cortante máximo en el fuste */
  latRock?: Lateral;
  Vpile: number;
  /** efecto de grupo lateral: multiplicadores p, fuerza por pilote y momento máximo */
  pm: number[];
  Hi: number[];
  Mmax: number;
  /** última: reacciones con peso propio factorizado para el pilote */
  Pu?: { max: number; min: number };
  Mu?: number;
}

export interface CapFlex {
  Mpos: number;
  Mneg: number;
  b: number;
  d: number;
  dTop: number;
  AsReq: number;
  AsMin: number;
  det: Detailing;
  asProv: number;
  phiMn: number;
  ratio: number;
  ok: boolean;
  bar: string;
  xs: number;
  top?: { AsReq: number; det: Detailing; asProv: number; Mu: number; ratio: number; ok: boolean; bar: string };
  ld: number;
  ldh: number;
  la: number;
  devOk: boolean;
  devText: string;
}
export interface CapShear {
  Vu: number;
  phiVc: number;
  ratio: number;
  bw: number;
  d: number;
  Vc: number;
  rho: number;
  xs: number;
  combo: string;
  ok: boolean;
  aOverD: number;
}
export interface CapPunch {
  Vu: number;
  bo: number;
  d: number;
  vu: number;
  phivc: number;
  ratio: number;
  ok: boolean;
  combo: string;
  vc: { vcA: number; vcB: number; vcC: number };
  beta: number;
  alphaS: number;
  /** columna(s) del perímetro crítico */
  label: string;
}
export interface PilePunch {
  i: number;
  Ru: number;
  bo: number;
  vu: number;
  phivc: number;
  ratio: number;
  ok: boolean;
  alphaS: number;
}

export interface TensionResult {
  any: boolean;
  /** por combinación de servicio: tracción máxima por pilote y capacidad admisible */
  service: { name: string; T: number; Qta: number; ratio: number }[];
  /** última: tracción máxima por pilote y resistencia a tracción pura */
  Tu: number;
  TuCombo: string;
  phiTn: number;
  ratioTn: number;
  /** anclaje en el cabezal: concreto (barras) o acero (pernos) */
  anchor: { kind: 'bars' | 'studs'; ok: boolean; ratio: number; text: string; ld?: number; ldh?: number; avail?: number; req?: number; prov?: number; phiQn?: number };
  /** extracción del pilote a través del cabezal (punzonamiento por tracción) */
  pull: { pile: number; Tu: number; bo: number; d: number; vu: number; phivc: number; ratio: number; ok: boolean } | null;
  /** levantamiento del grupo como bloque (si la carga neta es de tracción) */
  block: { applicable: boolean; combo: string; Tgroup: number; Qs: number; Wsoil: number; Wpiles: number; Wcap: number; resist: number; ratio: number; ok: boolean; perim: number } | null;
}

export interface PileResults {
  ok: boolean;
  checks: PCheck[];
  warnings: string[];
  pts: Pt[];
  n: number;
  capRect: { x0: number; x1: number; y0: number; y1: number; B: number; L: number };
  /** contorno real del cabezal, área y centroide */
  capPoly: Poly;
  capArea: number;
  capCentroid: Pt;
  /** luz del cabezal sobre una recta por el centroide de la columna, en X y en Y */
  spanX: [number, number];
  spanY: [number, number];
  Wcap: number;
  /** peso del suelo sobre el cabezal, kN */
  Wsoil: number;
  props: PileProps;
  geo: GeoResult;
  Eg: { Eg: number; applicable: boolean };
  QaCeff: number;
  service: ComboRes[];
  ultimate: ComboRes[];
  steel?: SteelCap;
  conc?: { phiPnMax: number; phiPt: number; ratio: ReturnType<typeof concreteSteelRatio>; phiMn: number };
  worstC?: { res: ComboRes; Pu: number; Mu: number; ratio: number; phiMn: number; eq?: string };
  worstT?: { res: ComboRes; Pu: number; Mu: number; ratio: number; phiMn: number; eq?: string };
  shear?: { Vu: number; phiVn: number; ratio: number; text: string };
  lateral: { y: number; combo: string; T: number; Ld: number; model: 'matlock' | 'socket'; socket?: Lateral['socket'] };
  minSpacing: number;
  flexX?: CapFlex;
  flexY?: CapFlex;
  shearX?: CapShear;
  shearY?: CapShear;
  punch?: CapPunch;
  /** punzonamiento por columna (o grupo de columnas con perímetros solapados) */
  punches: CapPunch[];
  /** columnas sobre el cabezal (contorno y centroide) */
  cols: { name: string; x: number; y: number; poly: Poly }[];
  pilePunch: PilePunch[];
  stm?: StmResult;
  tension: TensionResult;
  liq: LiqResult;
  settle?: SettleResult;
  deep: boolean;
  dX: number;
  dY: number;
  concreteVolume: number;
  pileLength: number;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/**
 * Longitud del perímetro crítico de punzonamiento de un pilote que queda dentro del cabezal.
 * El perímetro sigue la forma del pilote a d/2 de su cara: circunferencia de diámetro e (pilote circular o tubo)
 * o cuadrado de lado e (pilote cuadrado o perfil H con su ancho equivalente). Se muestrea a lo largo del contorno real.
 */
export function pilePunchPerimeter(c: Pt, e: number, circ: boolean, capPoly: Pt[], NS = 96): number {
  let inside = 0;
  for (let k = 0; k < NS; k++) {
    const t = (k + 0.5) / NS;
    let q: Pt;
    if (circ) {
      const a = 2 * Math.PI * t;
      q = { x: c.x + (e / 2) * Math.cos(a), y: c.y + (e / 2) * Math.sin(a) };
    } else {
      // recorrido del cuadrado de lado e: 4 lados de igual longitud
      const u = 4 * t, side = Math.floor(u), r = u - side - 0.5, h = e / 2;
      q = side === 0 ? { x: c.x + r * e, y: c.y - h } : side === 1 ? { x: c.x + h, y: c.y + r * e } : side === 2 ? { x: c.x - r * e, y: c.y + h } : { x: c.x - h, y: c.y - r * e };
    }
    if (pointInPolygon(q, capPoly)) inside++;
  }
  return ((circ ? Math.PI * e : 4 * e) * inside) / NS;
}

function distToEdges(pt: Pt, poly: Pt[]): number {
  let m = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const dx = b.x - a.x, dy = b.y - a.y;
    const L2 = dx * dx + dy * dy || 1e-12;
    const t = clamp01(((pt.x - a.x) * dx + (pt.y - a.y) * dy) / L2);
    m = Math.min(m, Math.hypot(pt.x - (a.x + t * dx), pt.y - (a.y + t * dy)));
  }
  return m;
}
const sdistPoly = (pt: Pt, poly: Pt[]) => (pointInPolygon(pt, poly) ? -distToEdges(pt, poly) : distToEdges(pt, poly));
const sdist = (pt: Pt, poly: Pt[]) => (pointInPolygon(pt, poly) ? -distToEdges(pt, poly) : distToEdges(pt, poly));

/** Distancia mínima entre dos polígonos (0 si se tocan o se solapan). */
function polyGap(a: Pt[], b: Pt[]): number {
  if (a.some((v) => pointInPolygon(v, b)) || b.some((v) => pointInPolygon(v, a))) return 0;
  return Math.min(...a.map((v) => distToEdges(v, b)), ...b.map((v) => distToEdges(v, a)));
}

/** Punto del contorno a la fracción t ∈ [0, 1) del perímetro. */
function pointOnPerimeter(poly: Pt[], t: number): Pt {
  const L = perimeter(poly);
  let target = t * L;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i], b = poly[(i + 1) % poly.length];
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    if (target <= l || i === poly.length - 1) {
      const f = l > 0 ? Math.min(target / l, 1) : 0;
      return { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
    }
    target -= l;
  }
  return poly[0];
}

export function analyzePile(inp: PileInput): PileResults {
  const errs = validatePile(inp);
  // los valores obligatorios que faltan se llevan a 0 para no propagar NaN; el error queda informado en «Datos de entrada»
  const r = analyzePileCore(inp.geo && Array.isArray(inp.geo.layers) ? { ...inp, geo: { ...inp.geo, layers: sanitizeLayers(inp.geo.layers) } } : inp);
  if (!errs.length) return r;
  return {
    ...r,
    checks: [{ name: INPUT_CHECK, ratio: Infinity, ok: false, detail: errs.join(' ') }, ...r.checks],
    warnings: [...errs.map((m) => `Dato no válido: ${m}`), ...r.warnings],
    ok: false,
  };
}

function analyzePileCore(inp: PileInput): PileResults {
  const p = inp.pile;
  const cap = inp.cap;
  const pts = pilePositions(inp.layout);
  const n = pts.length;
  const warnings: string[] = [];
  const checks: PCheck[] = [];
  const props = pileProps(p);
  const geom = capGeometry(inp, pts);
  const rect = geom.bb;
  const capPoly = geom.poly;
  const Wcap = cap.gammaC * geom.area * cap.h;
  const liq = liquefaction(inp);
  const geo = geoCapacity(inp, props, liq);
  const Eg = groupEfficiency(inp, props.Dp);
  const QaCeff = geo.QaC * (inp.geo.groupEff && Eg.applicable ? Eg.Eg : 1);
  const fcap = { x: geom.cx, y: geom.cy };
  const cols = capColumns(inp).map((c) => {
    const poly = columnPoly(c.geom, c.x, c.y);
    return { ...c, poly, bb: bbox(poly), pp: polyProps(poly) };
  });
  const multi = cols.length > 1;
  // suelo sobre el cabezal (de su cara superior al terreno), descontando las columnas: carga los pilotes junto con el cabezal
  const hFill = Math.max(inp.geo.Df - cap.h, 0);
  const gFill = isFinite(inp.geo.gammaFill) ? Math.max(inp.geo.gammaFill, 0) : 18;
  const Acols = cols.reduce((a, c) => a + Math.abs(c.pp.A), 0);
  const Asoil = Math.max(geom.area - Acols, 0);
  const Wsoil = gFill * hFill * Asoil;
  const soilC = Asoil > 1e-9
    ? { x: (geom.area * geom.cx - cols.reduce((a, c) => a + Math.abs(c.pp.A) * c.pp.cx, 0)) / Asoil, y: (geom.area * geom.cy - cols.reduce((a, c) => a + Math.abs(c.pp.A) * c.pp.cy, 0)) / Asoil }
    : { x: geom.cx, y: geom.cy };
  const Wover = Wcap + Wsoil;
  const WoverQx = Wcap * geom.cx + Wsoil * soilC.x;
  const WoverQy = Wcap * geom.cy + Wsoil * soilC.y;
  const colPoly = cols[0].poly;
  const cbb = cols[0].bb;

  // ---------- modelo lateral: con socket en roca, viga sobre resortes (suelo nh·z + roca); si no, Matlock–Reese
  const useSocket = !!geo.rock && inp.geo.layers.length > 0;
  const Tsoil = lateralPile(p, props.EI, 1).T;
  const unitCache = new Map<string, SocketLatUnit>();
  const unitOf = (pm: number, mask?: boolean[]): SocketLatUnit => {
    const key = `${pm.toFixed(6)}|${mask ? mask.map((b) => (b ? 1 : 0)).join('') : ''}`;
    let u = unitCache.get(key);
    if (!u) {
      u = socketLateralUnit(p, props.EI, props.Dp, inp.geo.layers, pm, mask ? (i) => !!mask[i] : undefined);
      unitCache.set(key, u);
    }
    return u;
  };
  const scaleLat = (un: SocketLatUnit, H: number): Lateral => {
    // longitud de empotramiento equivalente: ménsula con la misma deflexión en la cabeza
    const Le = Math.cbrt((p.head === 'fixed' ? 12 : 3) * props.EI * un.y);
    return {
      T: Tsoil, y: un.y * H, M: un.M * H, V: un.V * H, Ld: Math.max(Le - p.Lu, 0),
      socket: { zM: un.zM, zRock: un.zRock, Mrock: un.Mrock * H, p: un.pUnit * H, pur: un.pur, zP: un.zP, pRatio: un.pRatio * H, kRock: un.kRock, H, prof: un.prof },
    };
  };

  // ---------- reacciones por combinación
  const combine = (cb: PileCombo): ComboRes => {
    const rs = comboResultant(inp, cb, cap.h);
    const Pt0 = rs.P + Wover;
    const sol = solveReactions(pts, Pt0, rs.Qx + WoverQx, rs.Qy + WoverQy);
    const H = Math.hypot(rs.Vx, rs.Vy);
    // reparto lateral con efecto de grupo: mismo desplazamiento en todos los pilotes, rigidez ∝ (p·nh)^0.6
    const gl = groupLateral(pts, props.Dp, rs.Vx, rs.Vy);
    let Hi: number[];
    let lats: Lateral[];
    if (useSocket) {
      // con socket: rigidez lateral de cada pilote del modelo de resortes
      const un = gl.pm.map((m) => unitOf(m));
      const ks = un.map((u) => 1 / Math.max(u.y, 1e-15));
      const sk = ks.reduce((a, b) => a + b, 0) || 1;
      Hi = ks.map((k) => (H * k) / sk);
      lats = Hi.map((h, i) => scaleLat(un[i], h));
    } else {
      const wts = gl.pm.map((m) => Math.pow(m, 0.6));
      const sw = wts.reduce((a, b) => a + b, 0) || 1;
      Hi = wts.map((w) => (H * w) / sw);
      lats = Hi.map((h, i) => lateralPile({ ...p, nh: p.nh * gl.pm[i] }, props.EI, h));
    }
    let kmax = 0;
    lats.forEach((l, i) => { if (l.M > (lats[kmax]?.M ?? 0)) kmax = i; });
    const latC = lats[kmax] ?? (useSocket ? scaleLat(unitOf(1), 0) : lateralPile(p, props.EI, 0));
    const latRock = useSocket ? lats.reduce<Lateral | undefined>((a, b) => (!a || (b.socket?.pRatio ?? 0) > (a.socket?.pRatio ?? 0) ? b : a), undefined) : undefined;
    const Vpile = n ? Math.max(...lats.map((l, i) => l.V ?? Hi[i]), 0) : 0;
    const Hpile = n ? Math.max(...Hi, 0) : 0;
    const R = sol.R;
    const Rmax = n ? Math.max(...R) : 0;
    const Rmin = n ? Math.min(...R) : 0;
    const qf = cb.kind === 'service' ? cb.qaFactor : 1;
    return {
      combo: cb, Pcol: rs.P, Ptot: Pt0, R, Rmax, Rmin, H, Hpile, unresolved: sol.unresolved,
      ratioC: Rmax / Math.max(QaCeff * qf, 1e-9), ratioT: Math.max(-Rmin, 0) / Math.max(geo.QaT * qf, 1e-9),
      lat: latC, latRock, Vpile, pm: gl.pm, Hi, Mmax: latC.M,
    };
  };
  const service = inp.combos.filter((c) => c.kind === 'service').map(combine);
  const ultimate = inp.combos.filter((c) => c.kind === 'ultimate').map(combine);
  if (service.some((s) => s.unresolved) || ultimate.some((s) => s.unresolved)) warnings.push('El grupo de pilotes no puede resistir el momento aplicado en alguna dirección (pilotes alineados o un solo pilote). Modifique la distribución.');

  // ---------- grupo y geometría
  let minSp = Infinity;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) minSp = Math.min(minSp, Math.hypot(pts[i].x - pts[j].x, pts[i].y - pts[j].y));
  if (n > 1) checks.push({ name: 'Pilotes · separación mínima', ratio: (2.5 * props.Dp) / minSp, ok: minSp >= 2.5 * props.Dp - 1e-9, detail: `s mín = ${minSp.toFixed(2)} m ≥ 2.5·D = ${(2.5 * props.Dp).toFixed(2)} m` });
  const edgeMin = props.Dp / 2 + 0.15;
  const edgeDist = Math.min(...pts.map((q) => -sdistPoly(q, capPoly)));
  checks.push({ name: 'Cabezal · distancia al borde', ratio: edgeMin / Math.max(edgeDist, 1e-9), ok: edgeDist >= edgeMin - 1e-9, detail: edgeDist < 0 ? 'hay pilotes fuera del cabezal' : `distancia mínima del eje al borde = ${edgeDist.toFixed(2)} m ≥ D/2 + 15 cm = ${edgeMin.toFixed(2)} m` });

  // ---------- socket en roca
  if (geo.rock) {
    const rk = geo.rock;
    checks.push({ name: 'Pilote · empotramiento en roca (socket)', ratio: props.Dp / Math.max(rk.Ls, 1e-9), ok: rk.Ls >= props.Dp - 1e-9, advisory: true, detail: `Ls = ${rk.Ls.toFixed(2)} m (${(rk.Ls / props.Dp).toFixed(1)}·D); mínimo recomendado 1·D` });
    checks.push({ name: 'Socket · roca bajo la punta', ratio: (3 * props.Dp) / Math.max(rk.below, 1e-9), ok: rk.below >= 3 * props.Dp - 1e-9, advisory: true, detail: `${rk.below.toFixed(2)} m de roca continua bajo la punta ≥ 3·D = ${(3 * props.Dp).toFixed(2)} m (zona de influencia de la punta; confirmar con perforación)` });
    checks.push({ name: 'Socket · validez del método de punta (CFEM)', ratio: rk.cfemIssues.length ? 1.01 : 0, ok: !rk.cfemIssues.length, advisory: true, detail: rk.cfemIssues.length ? `fuera de rango: ${rk.cfemIssues.join('; ')}` : `s/D = ${rk.sD.toFixed(2)}, δ/s = ${rk.dS.toFixed(4)} dentro del rango de Ksp` });
    if (rk.qu < 5) warnings.push(`La roca de la punta tiene qu = ${rk.qu} MPa < 5 MPa: es roca blanda o material geotécnico intermedio (IGM); las expresiones de socket en roca pueden sobrestimar la capacidad. Verifique con un método para IGM (O'Neill et al., FHWA).`);
    if (p.kind === 'concrete' && rk.qu > p.fc) warnings.push(`qu de la roca (${rk.qu} MPa) > f′c del pilote (${p.fc} MPa): la fricción del socket se calcula con f′c (AASHTO 10.8.3.5.4b).`);
    if (p.kind === 'concrete') {
      const sv0 = service.reduce((a, b) => (b.Rmax > a ? b.Rmax : a), 0);
      const lim = 0.33 * p.fc * 1000;
      const Ag = (p.shape === 'circle' ? Math.PI * p.D ** 2 / 4 : p.D ** 2);
      checks.push({ name: 'Pilote · esfuerzo de servicio en el concreto', ratio: sv0 / Ag / lim, ok: sv0 / Ag <= lim + 1e-9, detail: `R máx / Ag = ${(sv0 / Ag / 1000).toFixed(1)} MPa ≤ 0.33·f′c = ${(lim / 1000).toFixed(1)} MPa` });
    }
  }

  // ---------- servicio (geotecnia)
  const worstS = service.reduce<ComboRes | null>((a, b) => (!a || b.ratioC > a.ratioC ? b : a), null);
  if (worstS) checks.push({ name: 'Pilotes · compresión (servicio)', ratio: worstS.ratioC, ok: worstS.ratioC <= 1 + 1e-9, detail: `${worstS.combo.name}: R máx = ${worstS.Rmax.toFixed(0)} kN ≤ Qa = ${(QaCeff * worstS.combo.qaFactor).toFixed(0)} kN` });
  const anyT = [...service].some((s) => s.Rmin < -1e-9);
  if (anyT) {
    const wt = service.reduce<ComboRes | null>((a, b) => (!a || b.ratioT > a.ratioT ? b : a), null)!;
    checks.push({ name: 'Pilotes · tracción (servicio)', ratio: wt.ratioT, ok: wt.ratioT <= 1 + 1e-9, detail: `${wt.combo.name}: T = ${(-wt.Rmin).toFixed(0)} kN ≤ Qta = ${(geo.QaT * wt.combo.qaFactor).toFixed(0)} kN` });
  }
  const worstY = service.reduce<ComboRes | null>((a, b) => (!a || b.lat.y > a.lat.y ? b : a), null);
  if (worstY && worstY.Hpile > 0) checks.push({ name: 'Pilotes · deflexión lateral', ratio: worstY.lat.y / p.yAllow, ok: worstY.lat.y <= p.yAllow + 1e-9, detail: `${worstY.combo.name}: y = ${(worstY.lat.y * 1000).toFixed(1)} mm ≤ ${(p.yAllow * 1000).toFixed(1)} mm (${useSocket ? `viga sobre resortes, techo de la roca a ${(worstY.lat.socket?.zRock ?? 0).toFixed(2)} m` : `T = ${worstY.lat.T.toFixed(2)} m`})` });
  // ---------- socket: presión lateral sobre la roca (Reese, roca débil; φ = 1.0 para la resistencia lateral, AASHTO 10.5.5.2.4)
  if (useSocket) {
    const wr = ultimate.filter((u) => u.latRock?.socket && u.H > 0).reduce<ComboRes | null>((a, b) => (!a || b.latRock!.socket!.pRatio > a.latRock!.socket!.pRatio ? b : a), null);
    if (wr) {
      const sk = wr.latRock!.socket!;
      checks.push({ name: 'Socket · presión lateral sobre la roca', ratio: sk.pRatio, ok: sk.pRatio <= 1 + 1e-9, detail: `${wr.combo.name}: p = ${sk.p.toFixed(0)} kN/m ≤ pur = ${sk.pur.toFixed(0)} kN/m a ${sk.zP.toFixed(2)} m (Reese, roca débil)` });
    }
  }

  // ---------- reacciones del peso propio del cabezal (para la parte estructural del pilote)
  const rw = solveReactions(pts, Wover, WoverQx, WoverQy).R;
  const rc = (cb: PileCombo) => {
    const rs = comboResultant(inp, cb, cap.h);
    return solveReactions(pts, rs.P, rs.Qx, rs.Qy).R;
  };
  // columnas dentro del cabezal y sin solaparse
  if (multi) {
    const outC = cols.filter((c) => c.poly.some((v) => !pointInPolygon(v, capPoly) && distToEdges(v, capPoly) > 1e-6));
    checks.push({ name: 'Cabezal · columnas dentro del contorno', ratio: outC.length ? 1.5 : 0.5, ok: !outC.length, detail: outC.length ? `${outC.map((c) => c.name).join(', ')} sobresale(n) del cabezal` : `${cols.length} columnas apoyadas dentro del contorno` });
    for (let a = 0; a < cols.length; a++) for (let b = a + 1; b < cols.length; b++) {
      if (polyGap(cols[a].poly, cols[b].poly) <= 1e-6) warnings.push(`Las columnas ${cols[a].name} y ${cols[b].name} se tocan o se solapan: revise sus posiciones.`);
    }
  }
  for (const u of ultimate) {
    const Rc = rc(u.combo);
    const mx = Rc.map((v, i) => v + 1.2 * (rw[i] ?? 0));
    const mn = Rc.map((v, i) => v + 0.9 * (rw[i] ?? 0));
    u.Pu = { max: Math.max(...mx), min: Math.min(...mn) };
    u.Mu = u.lat.M;
  }

  // ---------- estructura del pilote
  let steel: SteelCap | undefined;
  let conc: PileResults['conc'];
  let worstC: PileResults['worstC'];
  let worstT: PileResults['worstT'];
  let shear: PileResults['shear'];
  const Tlen = ultimate[0]?.lat.T ?? Tsoil;
  const Ldlen = ultimate[0]?.lat.Ld ?? (useSocket ? scaleLat(unitOf(1), 0).Ld : 1.8 * Tlen);
  if (p.kind === 'concrete') {
    const r = concreteSteelRatio(p);
    const base = concretePhiMn(p, 0);
    conc = { phiPnMax: base.phiPnMax, phiPt: base.phiPt, ratio: r, phiMn: base.phiMn };
    checks.push({ name: 'Pilote · cuantía longitudinal', ratio: r.rho < 0.005 ? 0.005 / r.rho : r.rho / 0.08, ok: r.ok, detail: `ρ = ${(r.rho * 100).toFixed(2)} % (0.5 % a 8 %)`, advisory: false });
  } else {
    steel = steelCapacity(p, props, Tlen, Ldlen);
    if (!steel.compact) warnings.push(`La sección del pilote de acero es esbelta localmente (${(props.slender ?? 0).toFixed(1)} > ${steel.limit.toFixed(1)}): las resistencias calculadas no incluyen reducción por pandeo local.`);
  }
  const evalPile = (Pu: number, Mu: number, Vu: number): { ratio: number; phiMn: number; eq?: string } => {
    if (p.kind === 'concrete') {
      const c = concretePhiMn(p, Pu);
      const ax = Pu >= 0 ? Pu / c.phiPnMax : -Pu / -c.phiPt;
      if (Pu > c.phiPnMax || Pu < c.phiPt) return { ratio: Math.max(ax, 1.0001), phiMn: 0 };
      return { ratio: Math.max(ax, c.phiMn > 0 ? Mu / c.phiMn : Mu > 0 ? 9.99 : 0), phiMn: c.phiMn };
    }
    const s = steel!;
    const it = steelInteraction(Pu, Mu, s.phiPn, s.phiPt, s.phiMn);
    return { ratio: it.ratio, phiMn: s.phiMn, eq: it.eq };
  };
  for (const u of ultimate) {
    if (!u.Pu) continue;
    // se revisan los dos extremos de la carga axial del grupo (Pu máx y Pu mín) con el momento de la combinación:
    // con poca compresión la capacidad a flexión es menor, así que Pu mín puede gobernar aunque sea de compresión
    for (const Pu of u.Pu.min < u.Pu.max - 1e-9 ? [u.Pu.max, u.Pu.min] : [u.Pu.max]) {
      const c = evalPile(Pu, u.Mu ?? 0, u.Hpile);
      const w = { res: u, Pu, Mu: u.Mu ?? 0, ratio: c.ratio, phiMn: c.phiMn, eq: c.eq };
      if (Pu >= 0) { if (!worstC || c.ratio > worstC.ratio) worstC = w; }
      else if (!worstT || c.ratio > worstT.ratio) worstT = w;
    }
  }
  if (worstC) checks.push({ name: p.kind === 'concrete' ? 'Pilote · axial + flexión (última)' : 'Pilote · compresión + flexión (última)', ratio: worstC.ratio, ok: worstC.ratio <= 1 + 1e-9, detail: `${worstC.res.combo.name}: Pu = ${worstC.Pu.toFixed(0)} kN, Mu = ${worstC.Mu.toFixed(1)} kN·m` });
  if (worstT) checks.push({ name: 'Pilote · tracción + flexión (última)', ratio: worstT.ratio, ok: worstT.ratio <= 1 + 1e-9, detail: `${worstT.res.combo.name}: Pu = ${worstT.Pu.toFixed(0)} kN (tracción), Mu = ${worstT.Mu.toFixed(1)} kN·m` });
  if (p.kind === 'concrete') {
    let wv: { Vu: number; phiVn: number; ratio: number; text: string } | undefined;
    for (const u of ultimate) {
      const Vu = Math.max(u.Hpile, u.Vpile);
      const sh = concreteShear(p, Vu, u.Pu?.max ?? 0);
      if (!wv || sh.ratio > wv.ratio) wv = { Vu, phiVn: sh.phiVn, ratio: sh.ratio, text: sh.text };
    }
    shear = wv;
    if (wv) checks.push({ name: 'Pilote · cortante', ratio: wv.ratio, ok: wv.ratio <= 1 + 1e-9, detail: `Vu = ${wv.Vu.toFixed(1)} kN ≤ φVn = ${wv.phiVn.toFixed(0)} kN (${wv.text})` });
  }

  // ---------- cabezal
  const bX = findBar(cap.barX), bY = findBar(cap.barY);
  const lowerX = cap.lowerLayer === 'x';
  const dX = cap.h - cap.cover - (lowerX ? bX.db / 2000 : bY.db / 1000 + bX.db / 2000);
  const dY = cap.h - cap.cover - (lowerX ? bX.db / 1000 + bY.db / 2000 : bY.db / 2000);
  const half = (n2: number) => n2;
  void half;

  const cpp0 = polyProps(colPoly);
  type Side = 'pos' | 'neg';
  const ultLoads = ultimate.map((u) => ({ name: u.combo.name, R: rc(u.combo), L: comboColumnLoads(inp, u.combo) }));
  const dir = (axis: 'x' | 'y') => {
    const bar = axis === 'x' ? bX : bY;
    const d = axis === 'x' ? dX : dY;
    const chordAt = (v: number) => Math.max(chordLength(capPoly, axis === 'x' ? 'x' : 'y', v), 0.25);
    const coord = (q: Pt) => (axis === 'x' ? q.x : q.y);
    const ext = cols.map((c) => ({ c0: axis === 'x' ? c.bb.xmin : c.bb.ymin, c1: axis === 'x' ? c.bb.xmax : c.bb.ymax, cc: axis === 'x' ? c.x : c.y, perp: axis === 'x' ? c.y : c.x }));
    const c0 = ext[0].c0;
    const c1 = ext[0].c1;
    // desarrollo: desde la cara de la columna extrema de cada lado hasta el borde, sobre la recta que pasa por ella
    const kHi = ext.reduce((b, e, k) => (e.c1 > ext[b].c1 ? k : b), 0);
    const kLo = ext.reduce((b, e, k) => (e.c0 < ext[b].c0 ? k : b), 0);
    const spanHi = axis === 'x' ? lineSpan(capPoly, 'x', ext[kHi].perp, ext[kHi].cc) : lineSpan(capPoly, 'y', ext[kHi].perp, ext[kHi].cc);
    const spanLo = axis === 'x' ? lineSpan(capPoly, 'x', ext[kLo].perp, ext[kLo].cc) : lineSpan(capPoly, 'y', ext[kLo].perp, ext[kLo].cc);
    const lo = spanLo[0];
    const hi = spanHi[1];
    const insideCol = (v: number) => ext.some((e) => v > e.c0 + 1e-9 && v < e.c1 - 1e-9);
    /** momento (positivo = tracción inferior) y cortante del cuerpo libre más allá de la abscisa v, del lado indicado */
    const cut = (R: number[], L: ReturnType<typeof comboColumnLoads>, v: number, sign: number, smear: (arm: number) => number) => {
      let M = 0, V = 0;
      for (let i = 0; i < n; i++) {
        const arm = sign * (coord(pts[i]) - v);
        const f = smear(arm);
        M += R[i] * f * arm;
        V += R[i] * f;
      }
      ext.forEach((e, k) => {
        const arm = sign * (e.cc - v);
        if (arm <= 1e-9) return;
        const Mb = axis === 'x' ? L[k].My + L[k].Vx * cap.h : L[k].Mx + L[k].Vy * cap.h;
        M -= L[k].P * arm + sign * Mb;
        V -= L[k].P;
      });
      return { M, V };
    };
    const smearM = (arm: number) => clamp01(arm / props.Dp + 0.5);
    // secciones: caras de cada columna; con varias columnas, además, un barrido entre los extremos del cabezal
    const sections: { v: number; sign: number }[] = ext.flatMap((e) => [{ v: e.c1, sign: 1 }, { v: e.c0, sign: -1 }]);
    if (multi) {
      const r0 = axis === 'x' ? rect.x0 : rect.y0, r1 = axis === 'x' ? rect.x1 : rect.y1;
      for (let k = 1; k < 80; k++) {
        const v = r0 + ((r1 - r0) * k) / 80;
        if (!insideCol(v)) sections.push({ v, sign: 1 }, { v, sign: -1 });
      }
    }
    let Mpos = 0, Mneg = 0, xsPos = c1;
    let Vu = 0, comboV = ultimate[0]?.combo.name ?? '', xsV = 0;
    let bV = chordAt((c0 + c1) / 2);
    let aMin = Infinity;
    for (const u of ultLoads) {
      for (const sc of sections) {
        const { M } = cut(u.R, u.L, sc.v, sc.sign, smearM);
        if (M > Mpos) { Mpos = M; xsPos = sc.v; }
        if (-M > Mneg) Mneg = -M;
      }
      ext.forEach((e) => {
        for (const side of ['pos', 'neg'] as Side[]) {
          const face = side === 'pos' ? e.c1 : e.c0;
          const sign = side === 'pos' ? 1 : -1;
          const xv = face + sign * d;
          for (let i = 0; i < n; i++) {
            const arm = sign * (coord(pts[i]) - face);
            if (arm > 0) aMin = Math.min(aMin, arm);
          }
          if (multi && insideCol(xv)) continue;
          const { V } = cut(u.R, u.L, xv, sign, (arm) => clamp01(arm / props.Dp + 0.5));
          if (Math.abs(V) > Math.abs(Vu)) { Vu = V; comboV = u.name; xsV = xv; bV = chordAt(xv); }
        }
      });
    }
    // flexión: ancho del cabezal en la sección crítica (cara de la columna con mayor momento)
    const b = chordAt(xsPos);
    const fc = cap.fc, fy = cap.fy;
    const fl = flexureAs(Mpos, b, d, fc, fy);
    const AsMin = rhoMinSlab(fy) * b * cap.h * 1e4;
    const AsReq = Math.max(fl.As, AsMin);
    const sMax = Math.min(3 * cap.h, 0.45);
    const ms = axis === 'x' ? cap.manual.sBotX : cap.manual.sBotY;
    let det: Detailing;
    if (cap.manual.on) {
      det = { text: `${bar.id} @ ${(ms * 100).toFixed(1).replace(/\.0$/, '')} cm`, spacing: ms, asProv: bar.area / ms, ok: ms <= sMax + 1e-9 && ms >= bar.db / 1000 + 0.025, note: ms > sMax ? 'Separación mayor que el máximo (3h ó 45 cm).' : undefined };
    } else det = chooseSpacing(AsReq / b, bar, sMax, 0.075);
    const asProv = det.asProv * b;
    const phiMn = flexureCapacity(asProv, b, d, fc, fy);
    const sectionOk = fl.ok && asProv >= AsReq - 1e-6 && det.ok;
    const ratio = Math.max(Mpos / Math.max(phiMn, 1e-9), AsReq / Math.max(asProv, 1e-9));
    // desarrollo
    const ld = developmentLength(bar.db, fy, fc, { lambda: cap.lambda });
    const ldh = hookDevelopment(bar.db, fy, fc, cap.lambda);
    const la = hi - ext[kHi].c1 - cap.cover;
    const la2 = ext[kLo].c0 - lo - cap.cover;
    const laMin = Math.min(la, la2) < 0 ? Math.min(la, la2) : Math.min(la, la2);
    const devStraight = ld <= laMin + 1e-9;
    const devHook = ldh <= laMin + 1e-9;
    const devOk = devStraight || devHook;
    const devText = devStraight ? 'barra recta' : devHook ? 'requiere gancho estándar a 90°' : 'no desarrolla';
    // acero superior
    let top: CapFlex['top'];
    const dTopDepth = cap.h - cap.cover - (axis === 'x' ? (lowerX ? findBar(cap.barTopX).db / 2000 : findBar(cap.barTopY).db / 1000 + findBar(cap.barTopX).db / 2000) : (lowerX ? findBar(cap.barTopY).db / 1000 + findBar(cap.barTopX).db / 2000 : findBar(cap.barTopY).db / 2000));
    if (cap.topSteel) {
      const tb = findBar(axis === 'x' ? cap.barTopX : cap.barTopY);
      const flt = flexureAs(Mneg, b, dTopDepth, fc, fy);
      const AsReqT = Math.max(flt.As, AsMin);
      const tms = axis === 'x' ? cap.manual.sTopX : cap.manual.sTopY;
      const tdet: Detailing = cap.manual.on ? { text: `${tb.id} @ ${(tms * 100).toFixed(1).replace(/\.0$/, '')} cm`, spacing: tms, asProv: tb.area / tms, ok: tms <= sMax + 1e-9 } : chooseSpacing(AsReqT / b, tb, sMax, 0.075);
      const aT = tdet.asProv * b;
      const pm = flexureCapacity(aT, b, dTopDepth, fc, fy);
      top = { AsReq: AsReqT, det: tdet, asProv: aT, Mu: Mneg, ratio: Math.max(Mneg / Math.max(pm, 1e-9), AsReqT / Math.max(aT, 1e-9)), ok: flt.ok && aT >= AsReqT - 1e-6 && tdet.ok, bar: tb.id };
    } else if (Mneg > 1e-6) {
      warnings.push(`Hay momento negativo (tracción superior) de ${Mneg.toFixed(0)} kN·m en la dirección ${axis.toUpperCase()}: active el acero superior.`);
    }
    const flex: CapFlex = { Mpos, Mneg, b, d, dTop: dTopDepth, AsReq, AsMin, det, asProv, phiMn, ratio, ok: sectionOk && (top ? top.ok : true), bar: bar.id, xs: xsPos, top, ld, ldh, la: laMin, devOk, devText };
    // cortante en una dirección
    const rho = asProv / (bV * d * 1e4);
    const vc = oneWayVc(bV, d, fc, rho, cap.code, cap.lambda);
    const phiVc = PHI_SHEAR * vc.Vc;
    const sh: CapShear = { Vu: Math.abs(Vu), phiVc, ratio: Math.abs(Vu) / Math.max(phiVc, 1e-9), bw: bV, d, Vc: vc.Vc, rho, xs: xsV, combo: comboV, ok: Math.abs(Vu) <= phiVc + 1e-9, aOverD: isFinite(aMin) ? aMin / d : Infinity };
    return { flex, sh };
  };
  const dx = dir('x');
  const dy = dir('y');
  const bw2 = (axis: string, f: CapFlex) => {
    checks.push({ name: `Cabezal · flexión en ${axis.toUpperCase()}`, ratio: f.ratio, ok: f.ok, detail: `Mu = ${f.Mpos.toFixed(0)} kN·m; As req = ${f.AsReq.toFixed(1)} cm² ≤ As prov = ${f.asProv.toFixed(1)} cm² (${f.det.text})` });
    if (f.top) checks.push({ name: `Cabezal · acero superior en ${axis.toUpperCase()}`, ratio: f.top.ratio, ok: f.top.ok, detail: `Mu⁻ = ${f.top.Mu.toFixed(0)} kN·m; As req = ${f.top.AsReq.toFixed(1)} cm² ≤ ${f.top.asProv.toFixed(1)} cm² (${f.top.det.text})` });
    checks.push({ name: `Cabezal · desarrollo del acero en ${axis.toUpperCase()}`, ratio: Math.min(f.ld, f.la > 0 ? f.ldh : Infinity) / Math.max(f.la, 1e-9), ok: f.devOk, detail: `ld = ${(f.ld * 100).toFixed(0)} cm, ldh = ${(f.ldh * 100).toFixed(0)} cm; disponible ${(f.la * 100).toFixed(0)} cm: ${f.devText}`, advisory: f.devOk && f.la < f.ld });
  };
  bw2('x', dx.flex);
  bw2('y', dy.flex);
  const deep = Math.min(dx.sh.aOverD, dy.sh.aOverD) < 2;
  checks.push({ name: 'Cabezal · cortante en dirección X', ratio: dx.sh.ratio, ok: dx.sh.ok, advisory: deep, detail: `${dx.sh.combo}: Vu = ${dx.sh.Vu.toFixed(0)} kN ≤ φVc = ${dx.sh.phiVc.toFixed(0)} kN${deep ? ' (cabezal profundo: rige puntal–tirante)' : ''}` });
  checks.push({ name: 'Cabezal · cortante en dirección Y', ratio: dy.sh.ratio, ok: dy.sh.ok, advisory: deep, detail: `${dy.sh.combo}: Vu = ${dy.sh.Vu.toFixed(0)} kN ≤ φVc = ${dy.sh.phiVc.toFixed(0)} kN${deep ? ' (cabezal profundo: rige puntal–tirante)' : ''}` });

  // puntales y tirantes (ACI 318-19 cap. 23): rige en cabezales profundos (a/d < 2) y se muestra siempre
  const cpp = polyProps(colPoly);
  const apile = p.kind === 'concrete' ? (p.shape === 'circle' ? (Math.PI * p.D ** 2) / 4 : p.D ** 2) : p.kind === 'pipe' ? (Math.PI * p.D ** 2) / 4 : props.Dp ** 2;
  const stm = stmDesign({
    pts,
    combos: ultLoads.map((u) => ({ name: u.name, R: u.R, cols: u.L.map((l) => ({ P: l.P, Mbx: l.Mx + l.Vy * cap.h, Mby: l.My + l.Vx * cap.h })) })),
    cols: cols.map((c) => ({ name: c.name, x: c.x, y: c.y, A: c.pp.A, wx: c.bb.xmax - c.bb.xmin, wy: c.bb.ymax - c.bb.ymin })),
    Dp: props.Dp, Apile: apile, rect: { ...rect, B: Math.max(chordLength(capPoly, 'y', cpp.cy), 0.25), L: Math.max(chordLength(capPoly, 'x', cpp.cx), 0.25) }, h: cap.h,
    dX, dY, asX: dx.flex.det.asProv, asY: dy.flex.det.asProv, asTopX: dx.flex.top?.det.asProv ?? 0, asTopY: dy.flex.top?.det.asProv ?? 0,
    fc: cap.fc, fy: cap.fy, lambda: cap.lambda, crackMesh: cap.crackMesh, cover: cap.cover, dbX: bX.db / 1000, dbY: bY.db / 1000,
  });
  stm.aOverD = Math.min(dx.sh.aOverD, dy.sh.aOverD);
  stm.deep = deep;
  if (ultimate.length) {
    const adv = !deep;
    const tag = deep ? '' : ' (informativo: cabezal no profundo)';
    checks.push({ name: 'Cabezal · puntales (STM)', ratio: stm.ratioStrut, ok: stm.ratioStrut <= 1 + 1e-9, advisory: adv, detail: `${stm.combo}: C máx = ${Math.max(...stm.struts.map((q) => q.C), 0).toFixed(0)} kN; fce = ${stm.fce.toFixed(1)} MPa (βs = ${stm.betaS.toFixed(2)})${tag}` });
    checks.push({ name: 'Cabezal · tirantes (STM)', ratio: stm.ratioTie, ok: stm.ratioTie <= 1 + 1e-9, advisory: adv, detail: `T x = ${stm.tieX.T.toFixed(0)} kN, T y = ${stm.tieY.T.toFixed(0)} kN; As req = ${stm.tieX.AsReq.toFixed(1)} / ${stm.tieY.AsReq.toFixed(1)} cm²${tag}` });
    checks.push({ name: 'Cabezal · zonas nodales (STM)', ratio: Math.max(stm.ratioNodeCol, stm.ratioNodePile), ok: Math.max(stm.ratioNodeCol, stm.ratioNodePile) <= 1 + 1e-9, advisory: adv, detail: `columna ${(stm.ratioNodeCol).toFixed(2)}, pilote ${(stm.ratioNodePile).toFixed(2)} (βn pilote = ${stm.betaNPile})${tag}` });
    if (stm.topChords.length) {
      const wtc = stm.topChords.reduce((a, b) => (b.ratio > a.ratio ? b : a));
      checks.push({ name: 'Cabezal · cordones superiores entre columnas (STM)', ratio: stm.ratioTop, ok: stm.ratioTop <= 1 + 1e-9, advisory: adv, detail: `${stm.cols[wtc.a].name}–${stm.cols[wtc.b].name}: ${wtc.F > 0 ? 'tracción' : 'compresión'} ${Math.abs(wtc.F).toFixed(0)} kN ≤ ${wtc.cap.toFixed(0)} kN${wtc.F > 0 && !cap.topSteel ? ' (active el acero superior)' : ''}${tag}` });
    }
    if (multi && !stm.balanced && !stm.uplift) warnings.push('En el modelo de puntales y tirantes, alguna columna no se equilibra solo con los pilotes que la rodean (columna fuera del grupo o momento grande): se agregan cordones horizontales superiores entre columnas; los que trabajan a tracción requieren acero superior.');
    if (stm.unbalanced > 0.02 * Math.max(...stm.cols.map((c) => Math.abs(c.P)), 1)) warnings.push(`Queda una fuerza horizontal de ${stm.unbalanced.toFixed(0)} kN sin equilibrar en los nudos superiores (columnas alineadas con empuje transversal): revise el modelo de puntales y tirantes.`);
    if (stm.uplift) warnings.push('Hay pilotes en tracción: el modelo de puntales y tirantes del programa solo considera reacciones de compresión; revise el cabezal con un modelo propio.');
  }
  if (deep) warnings.push(`Cabezal profundo (a/d = ${stm.aOverD.toFixed(2)} < 2): el diseño se rige por el método de puntales y tirantes (ACI 318-19 cap. 23); el cortante como viga se muestra solo como referencia.`);

  // punzonamiento de las columnas (las que tienen perímetros críticos solapados se revisan en conjunto)
  const dAvg = (dX + dY) / 2;
  const grp = cols.map((_, k) => k);
  const root = (k: number): number => (grp[k] === k ? k : (grp[k] = root(grp[k])));
  for (let a = 0; a < cols.length; a++) for (let b = a + 1; b < cols.length; b++) if (polyGap(cols[a].poly, cols[b].poly) < dAvg) grp[root(a)] = root(b);
  const groupsP = [...new Set(cols.map((_, k) => root(k)))].map((r) => cols.map((_, k) => k).filter((k) => root(k) === r));
  const punches: CapPunch[] = [];
  for (const gk of groupsP) {
    const hull = convexHull(gk.flatMap((k) => cols[k].poly));
    const crit = offsetConvex(hull, dAvg / 2);
    const boFull = perimeter(crit);
    // parte del perímetro dentro del cabezal (columnas de borde o de esquina)
    const NSp = 144;
    let inside = 0;
    for (let k = 0; k < NSp; k++) {
      const t = (k + 0.5) / NSp;
      const q = pointOnPerimeter(crit, t);
      if (pointInPolygon(q, capPoly)) inside++;
    }
    const bo = (boFull * inside) / NSp;
    const cb2 = bbox(crit);
    const mid = { x: (cb2.xmin + cb2.xmax) / 2, y: (cb2.ymin + cb2.ymax) / 2 };
    const sideCut = [{ x: cb2.xmax, y: mid.y }, { x: cb2.xmin, y: mid.y }, { x: mid.x, y: cb2.ymax }, { x: mid.x, y: cb2.ymin }].filter((q) => !pointInPolygon(q, capPoly)).length;
    const alphaS = inside === NSp ? 40 : Math.max(40 - 10 * Math.max(sideCut, 1), 20);
    const hb = bbox(hull);
    const cw = hb.xmax - hb.xmin, ch = hb.ymax - hb.ymin;
    const beta = gk.length === 1 && cols[gk[0]].geom.shape === 'circle' ? 1 : Math.max(cw, ch) / Math.max(Math.min(cw, ch), 1e-9);
    const label = gk.length === 1 ? `la columna ${cols[gk[0]].name}` : `las columnas ${gk.map((k) => cols[k].name).join(' + ')} (perímetro conjunto)`;
    let pu: CapPunch | undefined;
    for (const u of ultLoads) {
      let V = gk.reduce((acc, k) => acc + u.L[k].P, 0);
      for (let i = 0; i < n; i++) V -= u.R[i] * (1 - clamp01(sdist(pts[i], crit) / props.Dp + 0.5));
      const vu = Math.max(V, 0) / (Math.max(bo, 1e-9) * dAvg) / 1000;
      const vcs = punchingVc(beta, alphaS, Math.max(bo, 1e-9), dAvg, cap.fc, cap.code, cap.lambda);
      const phivc = PHI_SHEAR * vcs.vc;
      const cand: CapPunch = { Vu: Math.max(V, 0), bo, d: dAvg, vu, phivc, ratio: vu / phivc, ok: vu <= phivc + 1e-9, combo: u.name, vc: vcs, beta, alphaS, label };
      if (!pu || cand.ratio > pu.ratio) pu = cand;
    }
    if (pu) punches.push(pu);
  }
  const pu = punches.reduce<CapPunch | undefined>((a, b) => (!a || b.ratio > a.ratio ? b : a), undefined);
  for (const q of punches) checks.push({ name: multi ? `Cabezal · punzonamiento de ${q.label}` : 'Cabezal · punzonamiento de la columna', ratio: q.ratio, ok: q.ok, detail: `${q.combo}: vu = ${q.vu.toFixed(2)} MPa ≤ φvc = ${q.phivc.toFixed(2)} MPa${q.alphaS < 40 ? ` (αs = ${q.alphaS}, perímetro recortado por el borde)` : ''}` });

  // punzonamiento por pilote
  const pileCirc = (p.kind === 'concrete' && p.shape === 'circle') || p.kind === 'pipe';
  const pilePunch: PilePunch[] = [];
  for (let i = 0; i < n; i++) {
    let Ru = 0;
    for (const u of ultimate) Ru = Math.max(Ru, rc(u.combo)[i]);
    const e = props.Dp + dAvg;
    const sideCut = [
      !pointInPolygon({ x: pts[i].x + e / 2, y: pts[i].y }, capPoly), !pointInPolygon({ x: pts[i].x - e / 2, y: pts[i].y }, capPoly), !pointInPolygon({ x: pts[i].x, y: pts[i].y + e / 2 }, capPoly), !pointInPolygon({ x: pts[i].x, y: pts[i].y - e / 2 }, capPoly),
    ].filter(Boolean).length;
    // longitud efectiva dentro del cabezal (contorno circular o cuadrado según la sección del pilote)
    const boE = pilePunchPerimeter(pts[i], e, pileCirc, capPoly);
    const alphaS = Math.max(40 - 10 * sideCut, 20);
    const vcs = punchingVc(1, alphaS, boE, dAvg, cap.fc, cap.code, cap.lambda);
    const phivc = PHI_SHEAR * vcs.vc;
    const vu = Ru / (boE * dAvg) / 1000;
    pilePunch.push({ i, Ru, bo: boE, vu, phivc, ratio: vu / phivc, ok: vu <= phivc + 1e-9, alphaS });
  }
  if (pilePunch.length) {
    const w = pilePunch.reduce((a, b) => (b.ratio > a.ratio ? b : a));
    checks.push({ name: 'Cabezal · punzonamiento por pilote', ratio: w.ratio, ok: w.ok, detail: `Pilote ${w.i + 1}: Ru = ${w.Ru.toFixed(0)} kN, vu = ${w.vu.toFixed(2)} MPa ≤ φvc = ${w.phivc.toFixed(2)} MPa` });
  }

  // ---------- revisión a tracción
  const tension = ((): TensionResult => {
    const svcRows = service.map((sv) => {
      const T = Math.max(-sv.Rmin, 0);
      const Qta = geo.QaT * sv.combo.qaFactor;
      return { name: sv.combo.name, T, Qta, ratio: T / Math.max(Qta, 1e-9) };
    });
    // tracción última por pilote (peso propio del cabezal × 0.9)
    const Tpile = new Array<number>(n).fill(0);
    let Tu = 0;
    let TuCombo = '—';
    for (const u of ultimate) {
      const Rt = rc(u.combo).map((v, i) => v + 0.9 * (rw[i] ?? 0));
      Rt.forEach((v, i) => {
        const t = Math.max(-v, 0);
        Tpile[i] = Math.max(Tpile[i], t);
        if (t > Tu) { Tu = t; TuCombo = u.combo.name; }
      });
    }
    const anyT = Tu > 1e-6 || svcRows.some((r) => r.T > 1e-6);
    const phiTn = p.kind === 'concrete' ? 0.9 * p.fy * ((p.nBars * findBar(p.bar).area) / 1e4) * 1000 : 0.9 * p.Fy * props.A * 1000;
    const none: TensionResult = { any: false, service: svcRows, Tu: 0, TuCombo, phiTn, ratioTn: 0, anchor: { kind: p.kind === 'concrete' ? 'bars' : 'studs', ok: true, ratio: 0, text: 'sin tracción' }, pull: null, block: null };
    if (!anyT) return none;

    // anclaje en el cabezal
    let anchor: TensionResult['anchor'];
    if (p.kind === 'concrete') {
      const bar = findBar(p.bar);
      const avail = cap.h - cap.embed - cap.cover;
      const ld = developmentLength(bar.db, p.fy, cap.fc, { lambda: cap.lambda });
      const ldh = hookDevelopment(bar.db, p.fy, cap.fc, cap.lambda);
      const okStraight = ld <= avail + 1e-9;
      const okHook = ldh <= avail + 1e-9;
      anchor = { kind: 'bars', ok: okStraight || okHook, ratio: Math.min(ld, ldh) / Math.max(avail, 1e-9), text: okStraight ? 'barras rectas desarrollan' : okHook ? 'requiere gancho estándar a 90° en el extremo' : 'no desarrolla: aumente el espesor del cabezal', ld, ldh, avail };
    } else {
      const Qn = (Math.PI * 0.019 ** 2 / 4) * 450 * 1000; // perno Ø19, Fu = 450 MPa
      const phiQn = 0.75 * Qn;
      const req = Tu / phiQn;
      anchor = { kind: 'studs', ok: p.studs >= Math.ceil(req - 1e-9), ratio: req / Math.max(p.studs, 1e-9), text: `${p.studs} pernos Ø19 (requeridos ${Math.ceil(req)})`, req, prov: p.studs, phiQn };
    }

    // extracción a través del cabezal: punzonamiento por tracción del pilote
    const dPull = Math.max(cap.h - cap.embed - cap.cover - 0.02, 0.1);
    let pull: TensionResult['pull'] = null;
    let worstIdx = -1;
    Tpile.forEach((t, i) => { if (t > 1e-6 && (worstIdx < 0 || t > Tpile[worstIdx])) worstIdx = i; });
    if (worstIdx >= 0) {
      const i = worstIdx;
      const e = props.Dp + dPull;
      const sideCut = [{ x: pts[i].x + e / 2, y: pts[i].y }, { x: pts[i].x - e / 2, y: pts[i].y }, { x: pts[i].x, y: pts[i].y + e / 2 }, { x: pts[i].x, y: pts[i].y - e / 2 }].filter((q) => !pointInPolygon(q, capPoly)).length;
      const bo = pilePunchPerimeter(pts[i], e, pileCirc, capPoly);
      const alphaS = Math.max(40 - 10 * sideCut, 20);
      const vcs = punchingVc(1, alphaS, bo, dPull, cap.fc, cap.code, cap.lambda);
      const phivc = PHI_SHEAR * vcs.vc;
      const vu = Tpile[i] / (bo * dPull) / 1000;
      pull = { pile: i + 1, Tu: Tpile[i], bo, d: dPull, vu, phivc, ratio: vu / phivc, ok: vu <= phivc + 1e-9 };
    }

    // levantamiento del grupo como bloque (solo si la carga vertical neta es de tracción)
    let block: TensionResult['block'] = null;
    const netT = service.map((sv) => ({ name: sv.combo.name, T: -sv.Ptot })).reduce<{ name: string; T: number } | null>((a, b) => (!a || b.T > a.T ? b : a), null);
    if (netT && netT.T > 1e-6) {
      const bb = bbox(pts);
      const Bg = bb.xmax - bb.xmin + props.Dp;
      const Lg = bb.ymax - bb.ymin + props.Dp;
      const perimB = 2 * (Bg + Lg);
      const Qs = geo.mode === 'static' ? (geo.Qs * perimB) / Math.max(props.perim, 1e-9) * inp.geo.etaT : geo.QaT * inp.geo.FSt * n;
      let Wsoil = 0;
      let zAcc = 0;
      for (const l of inp.geo.layers) {
        const th = Math.max(Math.min(l.thk, p.L - zAcc), 0);
        Wsoil += l.gamma * th * Bg * Lg;
        zAcc += l.thk;
        if (zAcc >= p.L) break;
      }
      const Wpiles = n * props.w * p.L;
      const resist = Qs / inp.geo.FSt + Wsoil + Wpiles + Wcap;
      block = { applicable: true, combo: netT.name, Tgroup: netT.T, Qs, Wsoil, Wpiles, Wcap, resist, ratio: netT.T / Math.max(resist, 1e-9), ok: false, perim: perimB };
      block.ok = block.ratio <= 1 + 1e-9;
    }
    return { any: true, service: svcRows, Tu, TuCombo, phiTn, ratioTn: Tu / Math.max(phiTn, 1e-9), anchor, pull, block };
  })();
  if (tension.any) {
    checks.push({ name: 'Pilote · resistencia a tracción pura', ratio: tension.ratioTn, ok: tension.ratioTn <= 1 + 1e-9, detail: `${tension.TuCombo}: Tu = ${tension.Tu.toFixed(0)} kN ≤ φTn = ${tension.phiTn.toFixed(0)} kN (${p.kind === 'concrete' ? '0.9·fy·Ast' : '0.9·Fy·Ag'})` });
    checks.push({ name: p.kind === 'concrete' ? 'Pilote · anclaje de las barras en el cabezal' : 'Pilote · pernos de transferencia en el cabezal', ratio: tension.anchor.ratio, ok: tension.anchor.ok, detail: p.kind === 'concrete' ? `ld = ${((tension.anchor.ld ?? 0) * 100).toFixed(0)} cm, ldh = ${((tension.anchor.ldh ?? 0) * 100).toFixed(0)} cm; disponible ${((tension.anchor.avail ?? 0) * 100).toFixed(0)} cm: ${tension.anchor.text}` : `Tu = ${tension.Tu.toFixed(0)} kN: ${tension.anchor.text}` });
    if (tension.pull) checks.push({ name: 'Cabezal · extracción del pilote por tracción', ratio: tension.pull.ratio, ok: tension.pull.ok, detail: `Pilote ${tension.pull.pile}: Tu = ${tension.pull.Tu.toFixed(0)} kN, vu = ${tension.pull.vu.toFixed(2)} MPa ≤ φvc = ${tension.pull.phivc.toFixed(2)} MPa` });
    if (tension.block) checks.push({ name: 'Pilotes · levantamiento del grupo en bloque', ratio: tension.block.ratio, ok: tension.block.ok, detail: `${tension.block.combo}: T neta = ${tension.block.Tgroup.toFixed(0)} kN ≤ (Qs/FS + Wsuelo + Wpilotes + Wcabezal) = ${tension.block.resist.toFixed(0)} kN` });
  }

  // ---------- fricción negativa
  const sustained = service.filter((x) => !x.combo.eq);
  const sus = sustained.length ? sustained : service;
  if (geo.mode === 'static' && geo.Qneg > 1e-6 && sus.length) {
    const ws = sus.reduce((a, b) => (b.Rmax > a.Rmax ? b : a));
    checks.push({ name: 'Pilotes · fricción negativa (servicio)', ratio: (ws.Rmax + geo.Qneg) / Math.max(geo.QaDD, 1e-9), ok: ws.Rmax + geo.Qneg <= geo.QaDD + 1e-9, detail: `${ws.combo.name}: R + Qneg = ${(ws.Rmax + geo.Qneg).toFixed(0)} kN ≤ Qa (bajo el plano neutro) = ${geo.QaDD.toFixed(0)} kN; Qneg = ${geo.Qneg.toFixed(0)} kN` });
    if (worstC) {
      const pu = worstC.Pu + geo.Qneg;
      const e = evalPile(pu, worstC.Mu, 0);
      checks.push({ name: 'Pilote · estructural con fricción negativa', ratio: e.ratio, ok: e.ratio <= 1 + 1e-9, detail: `Pu + Qneg = ${pu.toFixed(0)} kN con Mu = ${worstC.Mu.toFixed(1)} kN·m en el plano neutro` });
    }
  }

  // ---------- licuación
  if (liq.enabled && liq.rows.length) {
    const minFS = Math.min(...liq.rows.map((r) => r.FS));
    checks.push({ name: 'Suelo · potencial de licuación', ratio: inp.geo.fsLiq / Math.max(minFS, 1e-9), ok: minFS >= inp.geo.fsLiq, advisory: true, detail: `FS mín = ${minFS.toFixed(2)} (requerido ≥ ${inp.geo.fsLiq}); espesor licuable = ${liq.Lliq.toFixed(1)} m; asentamiento del terreno ≈ ${(liq.settlement * 1000).toFixed(0)} mm` });
    const eqS = service.filter((x) => x.combo.eq);
    if (geo.mode === 'static' && liq.Lliq > 0 && eqS.length) {
      const w = eqS.reduce((a, b) => (b.Rmax > a.Rmax ? b : a));
      checks.push({ name: 'Pilotes · compresión con suelo licuado', ratio: w.Rmax / Math.max(geo.QaLiq, 1e-9), ok: w.Rmax <= geo.QaLiq + 1e-9, detail: `${w.combo.name}: R máx = ${w.Rmax.toFixed(0)} kN ≤ (Qs,res + Qb)/1.5 = ${geo.QaLiq.toFixed(0)} kN` });
    }
    if (liq.Lliq > 0) {
      const eqU = ultimate.filter((x) => x.combo.eq && x.Pu);
      let wl: { r: number; name: string; Pu: number; M: number } | null = null;
      for (const u of eqU) {
        const pl = { ...p, Lu: p.Lu + liq.Lliq, nh: p.nh };
        // con socket: se anulan los resortes de los estratos licuados en el modelo de viga sobre resortes
        const lt = useSocket ? scaleLat(unitOf(1, liq.liquefied), u.Hpile) : lateralPile(pl, props.EI, u.Hpile);
        const LdL = useSocket ? Math.max(lt.Ld + p.Lu - pl.Lu, 0) : lt.Ld;
        const c = evalPile(u.Pu!.max, lt.M, 0);
        // pandeo en el tramo licuado
        let buck = 0;
        if (p.kind === 'concrete') buck = u.Pu!.max / Math.max(0.25 * ((Math.PI ** 2 * props.EI) / (p.K * (p.Lu + liq.Lliq)) ** 2), 1e-9);
        else buck = u.Pu!.max / Math.max(steelCapacity(pl, props, lt.T, LdL).phiPn, 1e-9);
        const r = Math.max(c.ratio, buck);
        if (!wl || r > wl.r) wl = { r, name: u.combo.name, Pu: u.Pu!.max, M: lt.M };
      }
      if (wl) checks.push({ name: 'Pilote · condición licuada (pandeo + flexión)', ratio: wl.r, ok: wl.r <= 1 + 1e-9, detail: `${wl.name}: Pu = ${wl.Pu.toFixed(0)} kN, Mu = ${wl.M.toFixed(1)} kN·m con ${liq.Lliq.toFixed(1)} m sin apoyo lateral` });
    }
  }

  // ---------- asentamiento
  let settle: SettleResult | undefined;
  if (inp.geo.layers.length && sus.length) {
    const wt = sus.reduce((a, b) => (b.Ptot > a.Ptot ? b : a));
    const bbp = bbox(pts.length ? pts : [{ x: 0, y: 0 }]);
    const Ep = (p.kind === 'concrete' ? 4700 * Math.sqrt(p.fc) : 200000) * 1000;
    const tipL = inp.geo.layers[layerIndexAt(inp.geo.layers, p.L)];
    const qbEst = geo.mode === 'static' ? geo.qb : (geo.QaC * inp.geo.FS * 0.5) / Math.max(props.Atip, 1e-9);
    settle = settlement(inp, {
      Qpile: wt.Ptot / Math.max(n, 1), Qgroup: wt.Ptot, Qs: geo.mode === 'static' ? geo.Qs : 0.5, Qult: geo.mode === 'static' ? geo.Qult : 1, qb: qbEst,
      Ap: props.A, Ep, D: props.Dp, Bg: bbp.xmax - bbp.xmin + props.Dp, Lg: bbp.ymax - bbp.ymin + props.Dp, tipKind: tipL?.kind ?? 'granular',
    });
    checks.push({ name: 'Pilotes · asentamiento del grupo', ratio: settle.total / Math.max(inp.geo.sAllow, 1e-9), ok: settle.total <= inp.geo.sAllow + 1e-9, detail: `Grupo = ${(settle.group.total * 1000).toFixed(1)} mm, pilote = ${(settle.pile.total * 1000).toFixed(1)} mm ≤ ${(inp.geo.sAllow * 1000).toFixed(0)} mm (${wt.combo.name})` });
  }

  const ok = checks.every((c) => c.ok || c.advisory);
  return {
    ok, checks, warnings, pts, n, capRect: rect, capPoly, capArea: geom.area, capCentroid: { x: geom.cx, y: geom.cy },
    spanX: multi ? [rect.x0, rect.x1] : lineSpan(capPoly, 'x', cpp0.cy, cpp0.cx), spanY: multi ? [rect.y0, rect.y1] : lineSpan(capPoly, 'y', cpp0.cx, cpp0.cy), Wcap, Wsoil, props, geo, Eg, QaCeff, service, ultimate, steel, conc, worstC, worstT, shear,
    lateral: { y: worstY?.lat.y ?? 0, combo: worstY?.combo.name ?? '—', T: worstY?.lat.T ?? Tlen, Ld: worstY?.lat.Ld ?? Ldlen, model: useSocket ? 'socket' : 'matlock', socket: useSocket ? (worstY?.lat.socket ?? scaleLat(unitOf(1), 0).socket) : undefined },
    minSpacing: isFinite(minSp) ? minSp : 0, flexX: dx.flex, flexY: dy.flex, shearX: dx.sh, shearY: dy.sh, punch: pu, punches, cols: cols.map((c) => ({ name: c.name, x: c.x, y: c.y, poly: c.poly })), pilePunch, stm, tension, liq, settle, deep, dX, dY,
    concreteVolume: geom.area * cap.h, pileLength: n * p.L,
  };
}

// ---------------------------------------------------------------- dimensionamiento automático
const CAP_AUTO: string[] = ['rect', 'hull', 'miter', 'circle', 'ngon'];
const isPileCheck = (c: PCheck) => /^Pilot/.test(c.name);
const isCapCheck = (c: PCheck) => /^Cabezal/.test(c.name) && !/borde/.test(c.name);

/** Menor espesor del cabezal (múltiplo de 5 cm) y barra que cumplen flexión, cortante, punzonamiento y puntales y tirantes. */
export function findCapDesign(inp: PileInput, tryBars = true): { h: number; bar: string } | null {
  const order = inp.cap.barSystem === 'astm' ? ['#6', '#7', '#8', '#9', '#10', '#11'] : ['Ø16', 'Ø20', 'Ø25', 'Ø32', 'Ø36'];
  const avail = barList(inp.cap.barSystem).map((b) => b.id);
  const bars = tryBars ? order.filter((b) => avail.includes(b)) : [inp.cap.barX];
  for (let h = 0.5; h <= 3.5 + 1e-9; h += 0.05) {
    for (const bar of bars) {
      const t = { ...inp, cap: { ...inp.cap, h: +h.toFixed(2), barX: bar, barY: bar, barTopX: bar, barTopY: bar, manual: { ...inp.cap.manual, on: false } } };
      const r = analyzePile(t);
      if (r.checks.filter((c) => isCapCheck(c) && !c.advisory && !/desarrollo/.test(c.name)).every((c) => c.ok) && (r.flexX?.det.ok ?? true) && (r.flexY?.det.ok ?? true)) return { h: +h.toFixed(2), bar };
    }
  }
  return null;
}

export function findCapThickness(inp: PileInput): number | null {
  return findCapDesign(inp, false)?.h ?? null;
}

export interface PileAutoResult {
  input: PileInput;
  ok: boolean;
  note: string;
}

/** Elige el número de pilotes (distribución usual con s = 3D), el espesor del cabezal y el acero. */
export function autoSizePile(inp0: PileInput, minN = 1, maxN = 20): PileAutoResult {
  let inp: PileInput = { ...inp0, cap: { ...inp0.cap, manual: { ...inp0.cap.manual, on: false }, manualSize: false, shape: CAP_AUTO.includes(inp0.cap.shape) ? inp0.cap.shape : 'rect' } };
  const props = pileProps(inp.pile);
  const s = Math.ceil((3 * props.Dp) / 0.05 - 1e-9) * 0.05;
  const edge = Math.max(Math.ceil((props.Dp / 2 + 0.25) / 0.05 - 1e-9) * 0.05, 0.4);
  let done: PileInput | null = null;
  let anyPilePass = false;
  for (let n = minN; n <= maxN && !done; n++) {
    const t: PileInput = { ...inp, layout: standardLayout(n, s), cap: { ...inp.cap, edge, h: Math.max(inp.cap.h, 0.8) } };
    const r = analyzePile(t);
    if (r.warnings.some((w) => /no puede resistir/.test(w))) continue;
    if (!r.checks.filter((c) => (isPileCheck(c) && !c.advisory) || /separación/.test(c.name)).every((c) => c.ok)) continue;
    anyPilePass = true;
    const des = findCapDesign(t, true);
    if (!des) continue;
    const t2: PileInput = { ...t, cap: { ...t.cap, h: des.h, barX: des.bar, barY: des.bar, barTopX: des.bar, barTopY: des.bar } };
    // el mayor peso del cabezal puede exigir más pilotes: se acepta solo si todo cumple
    if (analyzePile(t2).ok) done = t2;
  }
  if (!done) return { input: inp, ok: false, note: anyPilePass ? `Con hasta ${maxN} pilotes no se logra un cabezal que cumpla: revise la sección del cabezal o las cargas.` : `Con hasta ${maxN} pilotes no se cumplen las verificaciones de los pilotes: aumente la longitud o la sección.` };
  inp = done;
  const fin = analyzePile(inp);
  return { input: inp, ok: fin.ok, note: fin.ok ? `Cumple con ${fin.n} pilotes.` : `No cumple: ${fin.checks.filter((c) => !c.ok && !c.advisory).map((c) => c.name).join(', ')}` };
}
