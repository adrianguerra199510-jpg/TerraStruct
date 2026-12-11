// Validación de los datos de entrada: rangos físicos y campos obligatorios, con mensajes que dicen qué falta o qué está mal.
// Un dato inválido produce una verificación «Datos de entrada» que no cumple, para que el elemento nunca se declare conforme.
import type { FootingInput } from './footing';
import { WallInput, isGabion, isGravity, hasHeelSlab, isMasonry } from './wallTypes';
import { PileInput, SoilLayer, capColumns } from './pileTypes';
import { ColumnGeom } from './shapes';
import { polyProps } from './geometry';

type Errs = string[];

/** «Estrato 1: su» → «Estrato 1: falta su.» */
const missing = (what: string) => {
  const i = what.lastIndexOf(': ');
  return i > 0 ? `${what.slice(0, i)}: falta ${what.slice(i + 2)}.` : `Falta ${what}.`;
};

const num = (v: unknown): v is number => typeof v === 'number' && isFinite(v);

/** El valor debe existir y ser > 0 (o ≥ 0 con allowZero). */
function pos(e: Errs, v: unknown, what: string, unit: string, allowZero = false) {
  if (v === undefined || v === null || (typeof v === 'number' && isNaN(v))) e.push(missing(what));
  else if (!num(v)) e.push(`${what} no es un número válido.`);
  else if (allowZero ? v < 0 : v <= 0) e.push(`${what} debe ser ${allowZero ? 'mayor o igual que 0' : 'mayor que 0'}${unit ? ` (${unit})` : ''}; se indicó ${v}.`);
}

function finite(e: Errs, v: unknown, what: string) {
  if (v === undefined || v === null || (typeof v === 'number' && isNaN(v))) e.push(missing(what));
  else if (!num(v)) e.push(`${what} no es un número válido.`);
}

function range(e: Errs, v: unknown, what: string, lo: number, hi: number, unit = '') {
  if (!num(v)) return finite(e, v, what);
  if (v < lo || v > hi) e.push(`${what} debe estar entre ${lo} y ${hi}${unit ? ' ' + unit : ''}; se indicó ${v}.`);
}

function columnGeom(e: Errs, g: ColumnGeom | undefined, label: string) {
  if (!g) return void e.push(`${label}: falta la geometría.`);
  const s = g.shape;
  if (s === 'circle' || s === 'ngon') pos(e, g.D, `${label}: diámetro D`, 'm');
  else if (s === 'poly') {
    if (!Array.isArray(g.vertices) || g.vertices.length < 3 || Math.abs(polyProps(g.vertices).A) < 1e-6) e.push(`${label}: el contorno libre necesita al menos 3 vértices y área positiva.`);
  } else {
    pos(e, g.b, `${label}: dimensión b`, 'm');
    pos(e, g.h, `${label}: dimensión h`, 'm');
    if (s === 'L' || s === 'T' || s === 'I' || s === 'cross') {
      pos(e, g.t, `${label}: espesor t`, 'm');
      if (s !== 'L') pos(e, g.tw, `${label}: espesor del alma tw`, 'm');
    }
  }
}

function materials(e: Errs, fc: unknown, fy: unknown, pre: string) {
  pos(e, fc, `${pre}f′c`, 'MPa');
  pos(e, fy, `${pre}fy`, 'MPa');
  if (num(fc) && fc > 0 && fc < 17) e.push(`${pre}f′c = ${fc} MPa es menor que el mínimo de 17 MPa del ACI 318 para concreto estructural.`);
}

// ------------------------------------------------------------------ zapatas
export function validateFooting(f: FootingInput): Errs {
  const e: Errs = [];
  const pp = f.presetParams ?? ({} as any);
  switch (f.preset) {
    case 'rect': pos(e, pp.B, 'Ancho B', 'm'); pos(e, pp.L, 'Largo L', 'm'); break;
    case 'circle': case 'ngon': pos(e, pp.D, 'Diámetro D', 'm'); break;
    case 'L': case 'T': pos(e, pp.B, 'Ancho B', 'm'); pos(e, pp.L, 'Largo L', 'm'); pos(e, pp.t1, 'Ancho del ala t1', 'm'); pos(e, pp.t2, 'Ancho del alma t2', 'm'); break;
    case 'trapezoid': pos(e, pp.B, 'Base mayor B', 'm'); pos(e, pp.L, 'Altura L', 'm'); pos(e, pp.b2, 'Base menor b2', 'm'); break;
    case 'triangle': pos(e, pp.B, 'Base B', 'm'); pos(e, pp.L, 'Altura L', 'm'); break;
  }
  if (!Array.isArray(f.vertices) || f.vertices.length < 3 || !f.vertices.every((v) => num(v?.x) && num(v?.y)) || Math.abs(polyProps(f.vertices).A) < 1e-6) {
    e.push('La planta de la zapata no tiene área positiva (revise dimensiones o vértices).');
  }
  pos(e, f.h, 'Espesor h', 'm');
  pos(e, f.cover, 'Recubrimiento', 'm');
  if (num(f.h) && num(f.cover) && f.h > 0 && f.cover >= f.h) e.push(`El recubrimiento (${f.cover} m) debe ser menor que el espesor h (${f.h} m).`);
  pos(e, f.Df, 'Profundidad de desplante Df', 'm', true);
  materials(e, f.fc, f.fy, '');
  pos(e, f.qa, 'Esfuerzo admisible del suelo qa', 'kPa');
  pos(e, f.gammaC, 'Peso unitario del concreto', 'kN/m³');
  pos(e, f.gammaS, 'Peso unitario del suelo', 'kN/m³', true);
  pos(e, f.surcharge, 'Sobrecarga', 'kPa', true);
  pos(e, f.mu, 'Coeficiente de fricción μ', '', true);
  pos(e, f.adhesion, 'Adhesión', 'kPa', true);
  pos(e, f.fsSliding, 'FS mínimo al deslizamiento', '');
  pos(e, f.fsOverturning, 'FS mínimo al volcamiento', '');
  if (!Array.isArray(f.columns) || !f.columns.length) e.push('La zapata no tiene columnas.');
  for (const c of f.columns ?? []) {
    const lb = `Columna ${c.name ?? c.id}`;
    columnGeom(e, c.geom, lb);
    finite(e, c.x, `${lb}: coordenada x`);
    finite(e, c.y, `${lb}: coordenada y`);
    if (f.loadMode !== 'envelope') {
      for (const k of ['D', 'L', 'W', 'E'] as const) for (const q of ['P', 'Vx', 'Vy', 'Mx', 'My'] as const) {
        const v = c.loads?.[k]?.[q];
        if (v !== undefined && !num(v)) e.push(`${lb}: la carga ${q} del caso ${k} no es un número válido.`);
      }
      if (num(c.loads?.D?.P) && c.loads.D.P < 0) e.push(`${lb}: la carga muerta P = ${c.loads.D.P} kN es de tracción; revise el signo (P positiva = compresión).`);
    }
  }
  for (const cb of f.combos ?? []) {
    for (const k of ['D', 'L', 'W', 'E'] as const) if (!num(cb[k])) e.push(`Combinación ${cb.name}: falta el factor de ${k}.`);
    if (cb.kind === 'service') pos(e, cb.qaFactor, `Combinación ${cb.name}: factor de qa`, '');
  }
  return e;
}

// ------------------------------------------------------------------ muros
export function validateWall(w: WallInput): Errs {
  const e: Errs = [];
  pos(e, w.H, 'Altura de la pantalla H', 'm');
  if (isGabion(w.type)) {
    const g = w.gab;
    pos(e, g?.n, 'Gaviones: número de cuerpos', '');
    pos(e, g?.hc, 'Gaviones: altura de cada cuerpo', 'm');
    pos(e, g?.b0, 'Gaviones: ancho del cuerpo inferior', 'm');
    pos(e, g?.step, 'Gaviones: reducción de ancho por cuerpo', 'm', true);
    pos(e, g?.gammaStone, 'Gaviones: peso unitario de la piedra', 'kN/m³');
    range(e, g?.porosity, 'Gaviones: porosidad', 0, 0.9);
  } else {
    pos(e, w.tTop, 'Espesor de la corona', 'm');
    pos(e, w.tBot, 'Espesor de la base de la pantalla', 'm');
    pos(e, w.hb, 'Espesor de la zapata', 'm', isGravity(w.type));
    pos(e, w.hbTip, 'Espesor de la zapata en la punta', 'm', isGravity(w.type));
    pos(e, w.Lt, 'Longitud del pie', 'm', true);
    if (hasHeelSlab(w.type)) pos(e, w.Lh, 'Longitud del talón', 'm', true);
  }
  pos(e, w.Df, 'Altura del terreno al frente Df', 'm', true);
  pos(e, w.fill?.gamma, 'Relleno: peso unitario γ', 'kN/m³');
  pos(e, w.fill?.gammaSat, 'Relleno: peso unitario saturado', 'kN/m³');
  range(e, w.fill?.phi, 'Relleno: ángulo de fricción φ', 0, 60, '°');
  if (num(w.fill?.beta) && num(w.fill?.phi) && w.fill.beta > w.fill.phi) e.push(`El talud del relleno (β = ${w.fill.beta}°) supera φ = ${w.fill.phi}°: el relleno no es estable.`);
  pos(e, w.fill?.q, 'Sobrecarga del relleno', 'kPa', true);
  pos(e, w.hw, 'Nivel freático hw', 'm', true);
  pos(e, w.found?.gamma, 'Suelo de fundación: γ', 'kN/m³');
  range(e, w.found?.phi, 'Suelo de fundación: φ', 0, 60, '°');
  pos(e, w.found?.c, 'Suelo de fundación: cohesión', 'kPa', true);
  pos(e, w.found?.qa, 'Suelo de fundación: qa', 'kPa');
  pos(e, w.found?.mu, 'Coeficiente de fricción en la base μ', '', true);
  if (w.seismic?.on) {
    range(e, w.seismic.kh, 'Coeficiente sísmico kh', 0, 1);
    range(e, w.seismic.kv, 'Coeficiente sísmico kv', -0.5, 0.5);
  }
  if (!isGabion(w.type)) {
    if (!isGravity(w.type) || w.type === 'gravityConcrete') {
      pos(e, w.mat?.fc, 'f′c', 'MPa');
      if (!isGravity(w.type)) materials(e, w.mat?.fc, w.mat?.fy, '');
      pos(e, w.mat?.gammaC, 'Peso unitario del concreto', 'kN/m³');
    }
    if (isMasonry(w.type)) {
      pos(e, w.mat?.fm, 'Resistencia de la mampostería f′m', 'MPa');
      pos(e, w.mat?.gammaM, 'Peso unitario de la mampostería', 'kN/m³');
    }
  }
  for (const k of ['fsOT', 'fsSL', 'fsOTe', 'fsSLe'] as const) pos(e, w.factors?.[k], `FS mínimo ${k}`, '');
  return [...new Set(e)];
}

// ------------------------------------------------------------------ pilotes
const LAYER_KIND: Record<SoilLayer['kind'], string> = { cohesive: 'cohesivo', granular: 'granular', direct: 'valores directos', rock: 'roca' };

/** Campos obligatorios de un estrato según su tipo (α y Nq son opcionales: 0 = automático). */
export const LAYER_REQUIRED: Record<SoilLayer['kind'], [keyof SoilLayer, string, string, boolean?][]> = {
  cohesive: [['su', 'resistencia no drenada su', 'kPa']],
  granular: [['phi', 'ángulo de fricción φ', '°', true], ['K', 'coeficiente de empuje lateral K', ''], ['fsMax', 'fricción lateral límite', 'kPa']],
  direct: [['fs', 'fricción lateral fs', 'kPa', true], ['qb', 'resistencia de punta qb', 'kPa', true]],
  rock: [['qu', 'resistencia a compresión simple de la roca qu', 'MPa'], ['rqd', 'RQD', '%', true], ['jointS', 'espaciamiento de discontinuidades', 'm'], ['aperture', 'abertura de discontinuidades', 'mm', true]],
};

export function validateLayers(layers: SoilLayer[] | undefined, liqOn = false): Errs {
  const e: Errs = [];
  if (!Array.isArray(layers) || !layers.length) return ['No hay estratos de suelo definidos.'];
  layers.forEach((l, i) => {
    const lb = `Estrato ${i + 1}${l?.name ? ` «${l.name}»` : ''}`;
    if (!l || !LAYER_KIND[l.kind]) return void e.push(`${lb}: falta el tipo de suelo (cohesive, granular, direct o rock).`);
    const kl = `${lb} (${LAYER_KIND[l.kind]})`;
    pos(e, l.thk, `${kl}: espesor`, 'm');
    pos(e, l.gamma, `${kl}: peso unitario efectivo γ′`, 'kN/m³', true);
    pos(e, l.Es, `${kl}: módulo de elasticidad Es`, 'kPa');
    for (const [k, what, unit, zero] of LAYER_REQUIRED[l.kind]) pos(e, l[k], `${kl}: ${what}`, unit, !!zero);
    if (l.alpha !== undefined && !num(l.alpha)) e.push(`${kl}: α no es un número válido (use 0 para el método automático).`);
    if (l.Nq !== undefined && !num(l.Nq)) e.push(`${kl}: Nq no es un número válido (use 0 para el valor automático).`);
    if (num(l.Cc) && l.Cc > 0) pos(e, l.e0, `${kl}: relación de vacíos e0`, '');
    if (liqOn && l.liq) {
      pos(e, l.N160, `${kl}: (N1)60 para licuación`, '', true);
      pos(e, l.FC, `${kl}: contenido de finos`, '%', true);
    }
    if (l.kind === 'granular' && num(l.phi) && l.phi > 50) e.push(`${kl}: φ = ${l.phi}° es mayor que 50°.`);
    if (l.kind === 'rock' && num(l.rqd) && l.rqd > 100) e.push(`${kl}: RQD = ${l.rqd} % es mayor que 100 %.`);
  });
  return e;
}

export function validatePile(p: PileInput): Errs {
  const e: Errs = [];
  const k = p.pile?.kind;
  if (k === 'concrete') {
    pos(e, p.pile.D, p.pile.shape === 'square' ? 'Lado del pilote' : 'Diámetro del pilote D', 'm');
    materials(e, p.pile.fc, p.pile.fy, 'Pilote: ');
    pos(e, p.pile.nBars, 'Pilote: número de barras', '');
    pos(e, p.pile.cover, 'Pilote: recubrimiento', 'm');
    if (num(p.pile.D) && num(p.pile.cover) && p.pile.D > 0 && p.pile.cover >= p.pile.D / 2) e.push(`Pilote: el recubrimiento (${p.pile.cover} m) debe ser menor que la mitad de la sección (${p.pile.D / 2} m).`);
  } else if (k === 'pipe') {
    pos(e, p.pile.D, 'Diámetro exterior del tubo', 'm');
    pos(e, p.pile.t, 'Espesor de pared del tubo', 'm');
    if (num(p.pile.D) && num(p.pile.t) && p.pile.t >= p.pile.D / 2) e.push('El espesor de pared del tubo debe ser menor que el radio.');
    pos(e, p.pile.Fy, 'Pilote: Fy del acero', 'MPa');
  } else if (k === 'hpile') {
    pos(e, p.pile.Fy, 'Pilote: Fy del acero', 'MPa');
  } else e.push('Falta el tipo de pilote (concrete, pipe o hpile).');
  pos(e, p.pile?.L, 'Longitud embebida del pilote L', 'm');
  pos(e, p.pile?.Lu, 'Longitud libre del pilote Lu', 'm', true);
  pos(e, p.pile?.nh, 'Módulo de reacción horizontal nh', 'kN/m³');
  pos(e, p.pile?.yAllow, 'Deflexión lateral admisible', 'm');
  const l = p.layout;
  if (l?.mode === 'grid') {
    pos(e, l.nx, 'Pilotes en X (nx)', '');
    pos(e, l.ny, 'Pilotes en Y (ny)', '');
    if (num(l.nx) && l.nx > 1) pos(e, l.sx, 'Separación en X', 'm');
    if (num(l.ny) && l.ny > 1) pos(e, l.sy, 'Separación en Y', 'm');
  } else if (l?.mode === 'ring') {
    pos(e, l.nRing, 'Número de pilotes del anillo', '');
    pos(e, l.R, 'Radio del anillo', 'm');
  } else if (l?.mode === 'custom' && (!Array.isArray(l.pts) || !l.pts.length || !l.pts.every((q) => num(q?.x) && num(q?.y)))) {
    e.push('Las coordenadas de los pilotes no son válidas.');
  }
  pos(e, p.cap?.h, 'Espesor del cabezal h', 'm');
  pos(e, p.cap?.edge, 'Distancia del pilote al borde del cabezal', 'm', true);
  pos(e, p.cap?.cover, 'Cabezal: recubrimiento', 'm');
  if (p.cap?.manualSize) {
    pos(e, p.cap.B, 'Cabezal: ancho B', 'm');
    pos(e, p.cap.L, 'Cabezal: largo L', 'm');
  }
  materials(e, p.cap?.fc, p.cap?.fy, 'Cabezal: ');
  for (const c of capColumns(p)) columnGeom(e, c.geom, `Columna ${c.name ?? c.id}`);
  const g = p.geo;
  pos(e, g?.Df, 'Profundidad de la base del cabezal', 'm', true);
  if (g?.gammaFill !== undefined) pos(e, g.gammaFill, 'Peso unitario del relleno sobre el cabezal', 'kN/m³', true);
  if (g?.mode === 'user') {
    pos(e, g.QaC, 'Capacidad admisible a compresión por pilote', 'kN');
    pos(e, g.QaT, 'Capacidad admisible a tracción por pilote', 'kN', true);
  } else {
    pos(e, g?.FS, 'Factor de seguridad geotécnico', '');
    e.push(...validateLayers(g?.layers, !!g?.liqOn));
  }
  for (const cb of p.combos ?? []) for (const q of ['P', 'Vx', 'Vy', 'Mx', 'My'] as const) if (!num(cb[q])) e.push(`Combinación ${cb.name}: falta la carga ${q}.`);
  return [...new Set(e)];
}

/** Copia de los estratos con los valores obligatorios que faltan en 0, para que el cálculo no propague NaN (el error ya se informa). */
export function sanitizeLayers(layers: SoilLayer[]): SoilLayer[] {
  return (layers ?? []).map((l) => {
    const o: any = { ...l };
    for (const k of Object.keys(o)) if (typeof o[k] === 'number' && !isFinite(o[k])) o[k] = 0;
    for (const k of ['thk', 'gamma', 'Es', 'su', 'alpha', 'phi', 'K', 'Nq', 'fsMax', 'fs', 'qb', 'qu', 'rqd', 'jointS', 'aperture', 'Cc', 'e0', 'N160', 'FC'] as const) if (!num(o[k])) o[k] = 0;
    return o as SoilLayer;
  });
}

export const INPUT_CHECK = 'Datos de entrada';
