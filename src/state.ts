import { FootingInput, defaultFooting, defaultColumn } from './core/footing';
import { WallInput, WallType, defaultWall } from './core/wallTypes';
import { findCapDesign, analyzePile } from './core/pile';
import { PileInput, PileKind, defaultPileInput, defaultLayers, standardLayout } from './core/pileTypes';
import { UnitSystem } from './core/units';
import { footingPresetPoly, defaultPresetParams } from './core/shapes';
import { SlopeInput, defaultSlope, defaultSlopeLayers } from './core/slope';

export interface ProjectInfo {
  name: string;
  client: string;
  location: string;
  engineer: string;
  license: string;
  date: string;
  revision: string;
  notes: string;
  /** nota al pie de la carátula; vacía = no se muestra */
  disclaimer?: string;
}

export interface Item<T> {
  id: string;
  data: T;
}

export interface Project {
  version: 1;
  info: ProjectInfo;
  footings: Item<FootingInput>[];
  walls: Item<WallInput>[];
  piles: Item<PileInput>[];
  slopes: Item<SlopeInput>[];
  units: UnitSystem;
  theme: 'light' | 'dark';
}

export const uid = () => Math.random().toString(36).slice(2, 9);

export function today(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function defaultInfo(): ProjectInfo {
  return { name: 'Proyecto sin título', client: '', location: '', engineer: '', license: '', date: today(), revision: 'A', notes: '' };
}

export function newProject(): Project {
  return {
    version: 1,
    info: defaultInfo(),
    footings: [{ id: uid(), data: defaultFooting() }],
    walls: [{ id: uid(), data: defaultWall('cantilever') }],
    piles: [],
    slopes: [],
    units: 'SI',
    theme: 'light',
  };
}

/** Mezcla recursiva: los valores guardados sobrescriben los por defecto (así los proyectos viejos no se rompen). */
export function deepMerge<T>(base: T, over: any): T {
  if (over === undefined || over === null) return base;
  if (Array.isArray(base)) return (Array.isArray(over) ? over : base) as any;
  if (typeof base === 'object' && base !== null) {
    const out: any = { ...(base as any) };
    for (const k of Object.keys(over)) out[k] = k in (base as any) ? deepMerge((base as any)[k], over[k]) : over[k];
    return out;
  }
  return (typeof over === typeof base ? over : base) as T;
}

export function normalizeProject(raw: any): Project {
  const base = newProject();
  const p: Project = { ...base, units: raw?.units === 'TEC' ? 'TEC' : 'SI', theme: raw?.theme === 'dark' ? 'dark' : 'light' };
  p.info = deepMerge(base.info, raw?.info);
  p.footings = Array.isArray(raw?.footings)
    ? raw.footings.map((it: any) => ({ id: it.id ?? uid(), data: normalizeFooting(it.data) }))
    : base.footings;
  p.walls = Array.isArray(raw?.walls)
    ? raw.walls.map((it: any) => ({ id: it.id ?? uid(), data: normalizeWall(it.data) }))
    : base.walls;
  p.piles = Array.isArray(raw?.piles) ? raw.piles.map((it: any) => ({ id: it.id ?? uid(), data: normalizePile(it.data) })) : [];
  p.slopes = Array.isArray(raw?.slopes) ? raw.slopes.map((it: any) => ({ id: it.id ?? uid(), data: normalizeSlope(it.data) })) : [];
  return p;
}

export function normalizeFooting(raw: any): FootingInput {
  const base = defaultFooting();
  const f = deepMerge(base, raw);
  if (Array.isArray(raw?.columns)) {
    f.columns = raw.columns.map((c: any, i: number) => deepMerge(defaultColumn(c.id ?? 'c' + (i + 1), c.name ?? 'C' + (i + 1)), c));
  }
  if (Array.isArray(raw?.vertices)) f.vertices = raw.vertices;
  if (Array.isArray(raw?.combos)) f.combos = raw.combos;
  return f;
}

export function normalizeSlope(raw: any): SlopeInput {
  const base = defaultSlope();
  const s = deepMerge(base, raw);
  // los arreglos se toman tal cual; cada estrato y caso se completa con los valores por defecto
  if (Array.isArray(raw?.layers)) s.layers = raw.layers.map((l: any, i: number) => deepMerge({ ...defaultSlopeLayers()[0], id: 'l' + (i + 1), bottom: [] }, l));
  if (Array.isArray(raw?.cases)) s.cases = raw.cases.map((c: any, i: number) => deepMerge({ ...base.cases[0], id: 'c' + (i + 1) }, c));
  return s;
}

export function exampleSlopes(): { title: string; desc: string; make: () => SlopeInput }[] {
  return [
    { title: 'Talud de corte en dos estratos', desc: 'Arcilla limosa sobre arena densa y roca, con nivel freático, sobrecarga y sismo.', make: () => defaultSlope() },
    {
      title: 'Terraplén sobre arcilla blanda',
      desc: 'Terraplén granular 2:1 de 6 m sobre arcilla blanda no drenada (φ = 0).',
      make: () => {
        const s = defaultSlope();
        s.name = 'Terraplén TR-1';
        s.surface = [{ x: -20, y: 6 }, { x: 0, y: 6 }, { x: 12, y: 0 }, { x: 40, y: 0 }];
        s.layers = [
          { id: 'l1', name: 'Relleno granular', gamma: 19, gammaSat: 20, c: 0, phi: 34, bottom: [{ x: -20, y: 0 }, { x: 40, y: 0 }], bedrock: false },
          { id: 'l2', name: 'Arcilla blanda (su)', gamma: 16, gammaSat: 16, c: 30, phi: 0, bottom: [{ x: -20, y: -8 }, { x: 40, y: -8 }], bedrock: false },
          { id: 'l3', name: 'Grava densa', gamma: 21, gammaSat: 21, c: 0, phi: 40, bottom: [], bedrock: true },
        ];
        s.water = { on: false, pts: [{ x: -20, y: 0 }, { x: 40, y: 0 }] };
        s.loads = [{ x1: -12, x2: -2, q: 12 }];
        s.cases = [
          { id: 'c1', name: 'Final de construcción', kh: 0, kv: 0, FSmin: 1.3, water: false },
          { id: 'c2', name: 'Sísmico pseudoestático', kh: 0.12, kv: 0, FSmin: 1.0, water: false },
        ];
        return s;
      },
    },
    {
      title: 'Talud con estrato débil (superficie no circular)',
      desc: 'Arcilla firme sobre un estrato débil de 0.6 m: la falla sigue el contacto; búsqueda no circular con Spencer.',
      make: () => {
        const s = defaultSlope();
        s.name = 'Talud TD-1';
        s.surface = [{ x: -40, y: 10 }, { x: 0, y: 10 }, { x: 20, y: 0 }, { x: 65, y: 0 }];
        s.layers = [
          { id: 'l1', name: 'Arcilla firme', gamma: 19, gammaSat: 20, c: 30, phi: 30, bottom: [{ x: -40, y: -2 }, { x: 65, y: -2 }], bedrock: false },
          { id: 'l2', name: 'Estrato débil (arcilla blanda)', gamma: 18, gammaSat: 18, c: 4, phi: 10, bottom: [{ x: -40, y: -2.6 }, { x: 65, y: -2.6 }], bedrock: false },
          { id: 'l3', name: 'Arena densa', gamma: 20, gammaSat: 21, c: 0, phi: 36, bottom: [], bedrock: false },
        ];
        s.water = { on: true, pts: [{ x: -40, y: 4 }, { x: 0, y: 3.5 }, { x: 20, y: -0.3 }, { x: 65, y: -0.3 }] };
        s.loads = [{ x1: -15, x2: -3, q: 10 }];
        s.search = { ...s.search, method: 'spencer', shape: 'noncircular' };
        return s;
      },
    },
    {
      title: 'Talud de arena con flujo',
      desc: 'Talud 1.8:1 en arena limosa con nivel freático alto.',
      make: () => {
        const s = defaultSlope();
        s.name = 'Talud TA-1';
        s.surface = [{ x: -15, y: 8 }, { x: 0, y: 8 }, { x: 14.4, y: 0 }, { x: 35, y: 0 }];
        s.layers = [{ id: 'l1', name: 'Arena limosa', gamma: 18.5, gammaSat: 20, c: 5, phi: 33, bottom: [], bedrock: false }];
        s.water = { on: true, pts: [{ x: -15, y: 5 }, { x: 0, y: 4.5 }, { x: 14.4, y: 0 }, { x: 35, y: 0 }] };
        s.loads = [];
        return s;
      },
    },
  ];
}

export function normalizePile(raw: any): PileInput {
  const k: PileKind = raw?.pile?.kind ?? 'concrete';
  const base = defaultPileInput(k);
  const out = deepMerge(base, raw);
  out.moreColumns = Array.isArray(raw?.moreColumns)
    ? raw.moreColumns.map((c: any, i: number) => deepMerge({ id: 'c' + (i + 2), name: 'C' + (i + 2), geom: base.column.geom, x: 0, y: 0 }, c))
    : [];
  return out;
}

/** Ajusta espesor y barra del cabezal para que el ejemplo cumpla. */
function fitCap(i: PileInput): PileInput {
  try {
    if (analyzePile(i).ok) return i;
    const d = findCapDesign(i, true);
    if (d) return { ...i, cap: { ...i.cap, h: d.h, barX: d.bar, barY: d.bar, barTopX: d.bar, barTopY: d.bar } };
  } catch {
    /* se deja el ejemplo tal cual */
  }
  return i;
}

export function examplePiles(): { title: string; desc: string; make: () => PileInput }[] {
  const raw = [
    {
      title: 'Cabezal de 4 pilotes de concreto',
      desc: 'Pilotes preexcavados Ø55 cm de 18 m, columna 50×50 cm con momento sísmico y relleno sobre el cabezal.',
      make: () => {
        const i = defaultPileInput('concrete');
        i.pile.D = 0.55;
        return i;
      },
    },
    {
      title: 'Cabezal con pilotes preexcavados en roca (socket)',
      desc: 'Pilotes Ø80 cm con 4 m de empotramiento en roca de qu = 25 MPa.',
      make: () => {
        const i = defaultPileInput('concrete');
        i.name = 'Cabezal CP-R';
        i.pile.D = 0.8;
        i.pile.nBars = 12;
        i.pile.L = 10;
        i.layout = { ...i.layout, sx: 2.4, sy: 2.4 };
        i.cap.edge = 0.7;
        i.cap.barX = '#6';
        i.cap.barY = '#6';
        i.geo.layers = [
          { ...defaultLayers()[0], name: 'Arcilla blanda', thk: 6, su: 35, gamma: 8 },
          { ...defaultLayers()[0], name: 'Roca sana (socket)', kind: 'rock', thk: 12, qu: 25, rqd: 80, rough: true, jointS: 0.4, aperture: 1, Es: 2000000, fsMax: 3000, gamma: 14, Cc: 0 },
        ];
        return i;
      },
    },
    {
      title: 'Cabezal triangular de 3 pilotes',
      desc: 'Contorno envolvente con esquinas vivas para 3 pilotes en triángulo.',
      make: () => {
        const i = defaultPileInput('concrete');
        i.name = 'Cabezal CP-3';
        i.layout = standardLayout(3, 1.5);
        i.cap.shape = 'miter';
        i.cap.cornerR = 0.4;
        i.cap.edge = 0.6;
        i.combos = i.combos.map((c) => ({ ...c, P: c.P * 0.6, My: c.My * 0.6, Vx: c.Vx * 0.6 }));
        return i;
      },
    },
    {
      title: 'Cabezal circular de 7 pilotes',
      desc: 'Anillo de 6 pilotes más uno central en un cabezal circular.',
      make: () => {
        const i = defaultPileInput('concrete');
        i.name = 'Cabezal CP-C7';
        i.layout = standardLayout(7, 1.5);
        i.cap.shape = 'circle';
        i.cap.edge = 0.6;
        i.cap.h = 1.2;
        i.combos = i.combos.map((c) => ({ ...c, P: c.P * 1.2, My: c.My * 1.0, Vx: c.Vx * 1.0 }));
        return i;
      },
    },
    {
      title: 'Cabezal en L de esquina',
      desc: 'Cabezal en forma de L con 5 pilotes junto a un lindero.',
      make: () => {
        const i = defaultPileInput('concrete');
        i.name = 'Cabezal CP-L';
        i.layout = { ...i.layout, mode: 'custom', pts: [{ x: -1.5, y: -1.5 }, { x: 0, y: -1.5 }, { x: 1.5, y: -1.5 }, { x: -1.5, y: 0 }, { x: -1.5, y: 1.5 }] };
        i.cap.edge = 0.6;
        i.cap.shape = 'L';
        i.cap.preset = { ...i.cap.preset, B: 4, L: 4, t1: 1.6, t2: 1.6 };
        i.column = { ...i.column, x: -0.9, y: -0.9 };
        i.combos = i.combos.map((c) => ({ ...c, P: c.P * 0.45, My: c.My * 0.3, Vx: c.Vx * 0.3 }));
        return i;
      },
    },
    {
      title: 'Cabezal corrido de 3 columnas',
      desc: '10 pilotes en dos filas bajo tres columnas alineadas, con sismo en X.',
      make: () => {
        const i = defaultPileInput('concrete');
        i.name = 'Cabezal CP-3C';
        i.layout = { ...i.layout, mode: 'grid', nx: 5, ny: 2, sx: 1.5, sy: 1.5 };
        i.cap.edge = 0.9;
        i.cap.h = 1.1;
        i.cap.topSteel = true;
        i.column = { ...i.column, name: 'C1', x: -3, y: 0 };
        i.moreColumns = [
          { id: 'c2', name: 'C2', geom: { ...i.column.geom }, x: 0, y: 0 },
          { id: 'c3', name: 'C3', geom: { ...i.column.geom }, x: 3, y: 0 },
        ];
        const L = (P: number, Vx = 0, My = 0) => ({ P, Vx, Vy: 0, Mx: 0, My });
        i.combos = [
          { id: 'S1', name: 'D + L', kind: 'service', ...L(900), qaFactor: 1, extra: { c2: L(1400), c3: L(900) } },
          { id: 'S2', name: 'D + 0.7E', kind: 'service', ...L(650, 40, 80), qaFactor: 1.33, eq: true, extra: { c2: L(1000, 60, 120), c3: L(650, 40, 80) } },
          { id: 'U1', name: '1.2D + 1.6L', kind: 'ultimate', ...L(1250), qaFactor: 1, extra: { c2: L(1950), c3: L(1250) } },
          { id: 'U2', name: '1.2D + L + E', kind: 'ultimate', ...L(1050, 60, 120), qaFactor: 1, eq: true, extra: { c2: L(1600, 90, 180), c3: L(1050, 60, 120) } },
          { id: 'U3', name: '0.9D + E', kind: 'ultimate', ...L(450, 60, 120), qaFactor: 1, eq: true, extra: { c2: L(700, 90, 180), c3: L(450, 60, 120) } },
        ];
        return i;
      },
    },
    {
      title: 'Cabezal con pilotes de tubo de acero',
      desc: 'Tubo Ø356 mm (e = 9.5 mm), 10 pilotes hincados.',
      make: () => {
        const i = defaultPileInput('pipe');
        i.name = 'Cabezal CP-T';
        i.layout = { ...i.layout, mode: 'custom', pts: [0, 1].flatMap((j) => [0, 1, 2, 3, 4].map((k) => ({ x: (k - 2) * 1.1, y: (j - 0.5) * 1.1 }))) };
        i.cap.h = 0.9;
        i.cap.edge = 0.5;
        i.combos = i.combos.map((c) => ({ ...c, P: c.P * 0.85, My: c.My * 0.85, Vx: c.Vx * 0.85 }));
        return i;
      },
    },
    {
      title: 'Cabezal con pilotes H de acero',
      desc: 'Perfiles HP12x74 hincados a rechazo, grupo de 6.',
      make: () => {
        const i = defaultPileInput('hpile');
        i.name = 'Cabezal CP-H';
        i.layout = { ...i.layout, mode: 'grid', nx: 3, ny: 2, sx: 1.1, sy: 1.1 };
        i.cap.h = 0.9;
        i.cap.edge = 0.5;
        i.geo.mode = 'user';
        i.geo.QaC = 600;
        i.geo.QaT = 150;
        return i;
      },
    },
  ];
  return raw.map((e) => ({ ...e, make: () => fitCap(e.make()) }));
}

export function normalizeWall(raw: any): WallInput {
  const t: WallType = raw?.type ?? 'cantilever';
  return deepMerge(defaultWall(t), raw);
}

const KEY = 'terrastruct.project.v1';

export function loadProject(): Project {
  try {
    const s = localStorage.getItem(KEY);
    if (s) return normalizeProject(JSON.parse(s));
  } catch {
    /* almacenamiento no disponible */
  }
  return newProject();
}

export function saveProject(p: Project) {
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* sin espacio o bloqueado */
  }
}

// ---------------------------------------------------------------------------
// Ejemplos
// ---------------------------------------------------------------------------
export function exampleFootings(): { title: string; desc: string; make: () => FootingInput }[] {
  return [
    {
      title: 'Zapata aislada rectangular',
      desc: 'Columna 40×40 cm con carga axial y momento sísmico.',
      make: () => defaultFooting(),
    },
    {
      title: 'Zapata combinada (2 columnas)',
      desc: 'Dos columnas de distinta carga sobre una zapata rectangular.',
      make: () => {
        const f = defaultFooting();
        f.name = 'Zapata combinada ZC-1';
        const pp = { ...defaultPresetParams(), B: 5.2, L: 2.4 };
        f.preset = 'rect';
        f.presetParams = pp;
        f.vertices = footingPresetPoly('rect', pp);
        f.h = 0.8;
        const a = defaultColumn('c1', 'C1', -1.4, 0);
        const b = defaultColumn('c2', 'C2', 1.4, 0);
        b.loads.D.P = 900;
        b.loads.L.P = 450;
        b.geom.b = 0.5;
        b.geom.h = 0.5;
        f.columns = [a, b];
        f.qa = 220;
        return f;
      },
    },
    {
      title: 'Zapata en L con columna en L',
      desc: 'Zapata de esquina con columna en forma de L y flexión biaxial.',
      make: () => {
        const f = defaultFooting();
        f.name = 'Zapata esquinera ZL-1';
        const pp = { ...defaultPresetParams(), B: 3.4, L: 3.4, t1: 1.7, t2: 1.7 };
        f.preset = 'L';
        f.presetParams = pp;
        f.vertices = footingPresetPoly('L', pp);
        f.h = 0.7;
        const c = defaultColumn('c1', 'C1', -0.85, -0.85, 'L');
        c.geom.b = 0.55;
        c.geom.h = 0.55;
        c.geom.t = 0.2;
        c.loads.D.Mx = 25;
        c.loads.D.My = -18;
        f.columns = [c];
        return f;
      },
    },
    {
      title: 'Zapata circular con columna circular',
      desc: 'Fundación circular de 2.8 m de diámetro.',
      make: () => {
        const f = defaultFooting();
        f.name = 'Zapata circular ZC-2';
        const pp = { ...defaultPresetParams(), D: 2.8 };
        f.preset = 'circle';
        f.presetParams = pp;
        f.vertices = footingPresetPoly('circle', pp);
        const c = defaultColumn('c1', 'C1', 0, 0, 'circle');
        c.geom.D = 0.5;
        f.columns = [c];
        return f;
      },
    },
    {
      title: 'Zapata trapezoidal con columna en T',
      desc: 'Zapata de colindancia con columna excéntrica en forma de T.',
      make: () => {
        const f = defaultFooting();
        f.name = 'Zapata de medianería ZM-1';
        const pp = { ...defaultPresetParams(), B: 2.2, L: 3.2, b2: 1.4 };
        f.preset = 'trapezoid';
        f.presetParams = pp;
        f.vertices = footingPresetPoly('trapezoid', pp);
        f.h = 0.7;
        const c = defaultColumn('c1', 'C1', 0, -0.7, 'T');
        c.geom.b = 0.6;
        c.geom.h = 0.5;
        c.geom.t = 0.2;
        c.geom.tw = 0.2;
        f.columns = [c];
        return f;
      },
    },
  ];
}

export function exampleWalls(): { type: WallType; title?: string; desc?: string; make: () => WallInput }[] {
  const base = (['cantilever', 'counterfortInt', 'counterfortExt', 'gravityConcrete', 'gravityMasonry', 'masonryReinforced', 'masonryCfInt', 'masonryCfExt', 'gabion'] as WallType[]).map((t) => ({ type: t, make: () => defaultWall(t) }));
  const pool = (title: string, desc: string, type: WallType, hwi: number) => ({
    type,
    title,
    desc,
    make: () => {
      const w = defaultWall(type);
      w.name = type === 'cantilever' ? 'Muro de piscina' : 'Muro de piscina (bloque)';
      w.pool = { on: true, hwi };
      return w;
    },
  });
  const basement = {
    type: 'cantilever' as WallType,
    title: 'Muro de sótano de dos niveles',
    desc: 'Pantalla arriostrada por dos losas (viga continua), empuje en reposo K0 y losa de piso.',
    make: () => {
      const w = defaultWall('cantilever');
      Object.assign(w, { name: 'Muro de sótano', H: 6.0, tTop: 0.25, tBot: 0.25, Lt: 0.6, Lh: 0.6, hb: 0.5, hbTip: 0.5, Df: 0.6 });
      w.brace = { on: true, levels: [3.0, 6.0], base: 'pinned', k0: true, floor: true };
      w.passive = { ...w.passive, use: false };
      return w;
    },
  };
  return [
    ...base,
    basement,
    pool('Muro de piscina de concreto', 'Voladizo con agua en el lado interior: se evalúan piscina vacía y llena.', 'cantilever', 2.4),
    pool('Muro de piscina de bloque', 'Mampostería reforzada con agua interior: vacía y llena.', 'masonryReinforced', 2.0),
  ];
}
