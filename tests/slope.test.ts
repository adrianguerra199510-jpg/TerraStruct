import { describe, it, expect } from 'vitest';
import { analyzeSlope, defaultSlope, SlopeInput, SlopeLayer, fsBishop, fsJanbu0, spencer, mAlpha } from '../src/core/slope';

const layer = (o: Partial<SlopeLayer>): SlopeLayer => ({ id: 'a', name: 'Suelo', gamma: 18, gammaSat: 18, c: 0, phi: 30, bottom: [], bedrock: false, ...o });

function simple(H: number, beta: number, L: SlopeLayer[], o: Partial<SlopeInput> = {}): SlopeInput {
  const run = H / Math.tan((beta * Math.PI) / 180);
  const base = defaultSlope();
  return {
    ...base,
    surface: [{ x: -3 * H, y: H }, { x: 0, y: H }, { x: run, y: 0 }, { x: run + 4 * H, y: 0 }],
    layers: L,
    water: { on: false, pts: [] },
    loads: [],
    cases: [{ id: 's', name: 'Estático', kh: 0, kv: 0, FSmin: 1.5, water: false }],
    search: { ...base.search, nEntry: 24, nExit: 24, nRadius: 10, minDepth: 0.3, auto: true },
    manual: { on: false, kind: 'circle', xc: 0, yc: 0, R: 0, pts: [] },
    ...o,
  };
}

describe('estabilidad de taludes', () => {
  it('arcilla φ = 0, talud de 60°: número de estabilidad de Taylor (m = 0.191, círculo de pie)', () => {
    const H = 10, c = 40, g = 18;
    const r = analyzeSlope(simple(H, 60, [layer({ c, phi: 0, gamma: g, gammaSat: g })]));
    const F = r.cases[0].critical!.F;
    const taylor = c / (0.191 * g * H);
    expect(Math.abs(F - taylor) / taylor).toBeLessThan(0.04);
    // con φ = 0 todos los métodos de momentos coinciden
    const fs = r.cases[0].critical!.fs;
    expect(fs.fellenius).toBeCloseTo(fs.bishop, 6);
    // con la entrada tan empinada Spencer (θ constante) puede no tener solución; si la tiene, coincide
    if (fs.spencer !== null) expect(fs.spencer).toBeCloseTo(fs.bishop, 3);
  });

  it('arcilla φ = 0, talud 2:1: todos los métodos de momentos coinciden y se acerca a Taylor (Ns = 5.53)', () => {
    const H = 10, c = 40, g = 18;
    const r = analyzeSlope(simple(H, Math.atan(0.5) * 180 / Math.PI, [layer({ c, phi: 0, gamma: g, gammaSat: g })]));
    const fs = r.cases[0].critical!.fs;
    expect(fs.spencer).not.toBeNull();
    expect(fs.spencer!).toBeCloseTo(fs.bishop, 4);
    expect(fs.fellenius).toBeCloseTo(fs.bishop, 6);
    const taylor = (5.53 * c) / (g * H);
    expect(fs.bishop).toBeGreaterThan(taylor * 0.99); // el modelo finito no admite el círculo infinitamente profundo
    expect(fs.bishop).toBeLessThan(taylor * 1.05);
  });

  it('arena seca: tiende al talud infinito FS = tanφ / tanβ', () => {
    const r = analyzeSlope(simple(6, 30, [layer({ c: 0, phi: 35 })]));
    const F = r.cases[0].critical!.F;
    const inf = Math.tan((35 * Math.PI) / 180) / Math.tan((30 * Math.PI) / 180);
    expect(F).toBeGreaterThan(inf * 0.99);
    expect(F).toBeLessThan(inf * 1.06);
  });

  it('Spencer con θ = 0 equivale a Bishop (momentos) y a Janbu sin corregir (fuerzas)', () => {
    const r = analyzeSlope(simple(8, 40, [layer({ c: 12, phi: 25 })]));
    const c = r.cases[0].critical!;
    const fs = c.fs;
    // Spencer queda entre ambos y muy cerca de Bishop
    expect(fs.spencer!).toBeGreaterThan(Math.min(fs.bishop, fs.janbu0) - 1e-3);
    expect(Math.abs(fs.spencer! - fs.bishop) / fs.bishop).toBeLessThan(0.03);
    expect(fs.fellenius).toBeLessThanOrEqual(fs.bishop + 1e-6);
    expect(fs.janbu).toBeGreaterThan(fs.janbu0); // f0 > 1
  });

  it('el resultado no depende del sentido del talud (geometría reflejada)', () => {
    const a = simple(8, 40, [layer({ c: 12, phi: 25 })]);
    const b: SlopeInput = { ...a, surface: a.surface.map((q) => ({ x: -q.x, y: q.y })).reverse() };
    const ra = analyzeSlope(a), rb = analyzeSlope(b);
    expect(rb.mirrored).toBe(true);
    expect(rb.cases[0].critical!.F).toBeCloseTo(ra.cases[0].critical!.F, 4);
    expect(rb.cases[0].critical!.circle!.xc).toBeCloseTo(-ra.cases[0].critical!.circle!.xc, 4);
  });

  it('el agua, la sobrecarga y el sismo reducen el FS', () => {
    const L = [layer({ c: 10, phi: 28, gamma: 18, gammaSat: 20 })];
    const dry = analyzeSlope(simple(8, 35, L)).cases[0].critical!.F;
    const wet = analyzeSlope(simple(8, 35, L, { water: { on: true, pts: [{ x: -30, y: 6 }, { x: 0, y: 6 }, { x: 11.4, y: 0 }, { x: 50, y: 0 }] }, cases: [{ id: 's', name: 'Con agua', kh: 0, kv: 0, FSmin: 1.5, water: true }] })).cases[0].critical!.F;
    const load = analyzeSlope(simple(8, 35, L, { loads: [{ x1: -6, x2: 0, q: 40 }] })).cases[0].critical!.F;
    const eq = analyzeSlope(simple(8, 35, L, { cases: [{ id: 's', name: 'Sismo', kh: 0.15, kv: 0, FSmin: 1.1, water: false }] })).cases[0].critical!.F;
    expect(wet).toBeLessThan(dry);
    expect(load).toBeLessThan(dry);
    expect(eq).toBeLessThan(dry);
  });

  it('un estrato impenetrable limita la profundidad de la superficie', () => {
    const L = [layer({ c: 30, phi: 0, bottom: [{ x: -50, y: -1 }, { x: 80, y: -1 }] }), layer({ id: 'r', name: 'Roca', c: 500, phi: 40, bedrock: true })];
    const r = analyzeSlope(simple(8, 30, L));
    const c = r.cases[0].critical!;
    expect(c.slices.every((s) => s.yb >= -1 - 1e-6)).toBe(true);
  });

  it('ejemplo por defecto: dos casos, superficies y verificaciones', () => {
    const r = analyzeSlope(defaultSlope());
    expect(r.cases).toHaveLength(2);
    for (const cr of r.cases) {
      expect(cr.critical).not.toBeNull();
      expect(cr.surfaces.length).toBeGreaterThan(5);
      expect(cr.critical!.slices.length).toBeGreaterThan(10);
    }
    expect(r.cases[1].critical!.F).toBeLessThan(r.cases[0].critical!.F);
    expect(r.checks.length).toBe(2);
  });

  it('Bishop y Janbu satisfacen sus propias ecuaciones', () => {
    const r = analyzeSlope(simple(8, 40, [layer({ c: 12, phi: 25 })]));
    const c = r.cases[0].critical!;
    const ld = { kh: 0, kv: 0 };
    const F = fsBishop(c.slices.map((s) => ({ ...s, x: s.x })), { ...c.circle! }, ld);
    const num = c.slices.reduce((a, s) => a + (s.c * s.b + (s.W + s.Q - s.u * s.b) * Math.tan(s.phi)) / mAlpha(s, F), 0);
    const den = c.slices.reduce((a, s) => a + (s.W + s.Q) * Math.sin(s.alpha), 0);
    expect(num / den).toBeCloseTo(F, 4);
    expect(fsJanbu0(c.slices, ld)).toBeCloseTo(c.fs.janbu0, 6);
    expect(spencer(c.slices, { x: c.circle!.xc, y: c.circle!.yc }, ld)!.F).toBeCloseTo(c.fs.spencer!, 4);
  });
});

describe('taludes: memoria, proyecto y servidor MCP', () => {
  it('la memoria se construye para todos los ejemplos (SI y TEC) sin NaN', async () => {
    const { exampleSlopes, defaultInfo } = await import('../src/state');
    const { reportForSlope } = await import('../src/report');
    const { makeFmt } = await import('../src/core/units');
    for (const sys of ['SI', 'TEC'] as const) {
      for (const e of exampleSlopes()) {
        const d = reportForSlope(e.make(), makeFmt(sys), defaultInfo());
        expect(d.blocks.length).toBeGreaterThan(25);
        const txt = JSON.stringify(d.blocks);
        expect(txt).not.toContain('NaN');
        expect(txt).not.toContain('undefined');
        expect(txt).not.toContain('Infinity');
      }
    }
  }, 60000);

  it('los taludes se guardan en el proyecto y entran en la memoria completa', async () => {
    const { newProject, normalizeProject, exampleSlopes } = await import('../src/state');
    const { reportForProject } = await import('../src/report');
    const { makeFmt } = await import('../src/core/units');
    const p = newProject();
    p.slopes = [{ id: 'a', data: exampleSlopes()[1].make() }];
    const q = normalizeProject(JSON.parse(JSON.stringify(p)));
    expect(q.slopes).toHaveLength(1);
    expect(q.slopes[0].data.layers).toHaveLength(3);
    expect(normalizeProject({}).slopes).toEqual([]);
    const doc = reportForProject(q, makeFmt('SI'));
    expect(JSON.stringify(doc.blocks)).toContain('Estabilidad del talud');
  });
});

describe('superficies no circulares', () => {
  const weak = (mirror = false): SlopeInput => {
    const base = simple(10, Math.atan(0.5) * 180 / Math.PI, [
      layer({ id: 'a', name: 'Arcilla firme', c: 30, phi: 30, gamma: 19, gammaSat: 19, bottom: [{ x: -40, y: -2 }, { x: 80, y: -2 }] }),
      layer({ id: 'b', name: 'Estrato débil', c: 2, phi: 8, gamma: 18, gammaSat: 18, bottom: [{ x: -40, y: -2.6 }, { x: 80, y: -2.6 }] }),
      layer({ id: 'c', name: 'Arena densa', c: 50, phi: 35, gamma: 20, gammaSat: 20 }),
    ]);
    const s: SlopeInput = { ...base, search: { ...base.search, method: 'spencer', shape: 'noncircular', nVertices: 8, block: true } };
    if (!mirror) return s;
    const m = (p: { x: number; y: number }[]) => p.map((q) => ({ x: -q.x, y: q.y })).reverse();
    return { ...s, surface: m(s.surface), layers: s.layers.map((l) => ({ ...l, bottom: m(l.bottom) })) };
  };

  it('deslizamiento plano: Janbu y Spencer dan exactamente tanφ / tanα', () => {
    const s = simple(10, Math.atan(0.5) * 180 / Math.PI, [layer({ c: 0, phi: 30 })]);
    // plano de la cresta (x = −10, y = 10) al pie (x = 20, y = 0): α = atan(10/30)
    const inp: SlopeInput = { ...s, manual: { on: true, kind: 'poly', xc: 0, yc: 0, R: 0, pts: [{ x: -10, y: 10 }, { x: 20, y: 0 }] } };
    const m = analyzeSlope(inp).cases[0].manual!;
    const exact = Math.tan(30 * Math.PI / 180) / (10 / 30);
    expect(m.kind).toBe('poly');
    expect(m.fs.janbu0).toBeCloseTo(exact, 6);
    expect(m.fs.f0).toBeCloseTo(1, 9); // sin curvatura no hay corrección
    expect(m.fs.spencer!).toBeCloseTo(exact, 3);
  });

  it('Spencer no depende del punto de momentos en una superficie no circular', () => {
    const c = analyzeSlope(weak()).cases[0].critical!;
    expect(c.kind).toBe('poly');
    const ld = { kh: 0, kv: 0 };
    const a = spencer(c.slices, { x: 0, y: 30 }, ld, 1.2)!;
    const b = spencer(c.slices, { x: 25, y: 12 }, ld, 1.2)!;
    expect(a.F).toBeCloseTo(b.F, 4);
    expect(a.F).toBeCloseTo(c.fs.spencer!, 3);
  });

  it('un estrato débil delgado: la superficie no circular lo sigue y da un FS mucho menor que el círculo', () => {
    const nc = weak();
    const rc = analyzeSlope({ ...nc, search: { ...nc.search, shape: 'circular' } }).cases[0].critical!;
    const t0 = Date.now();
    const rn = analyzeSlope(nc).cases[0].critical!;
    const ms = Date.now() - t0;
    expect(rn.kind).toBe('poly');
    expect(rn.F).toBeLessThan(0.85 * rc.F);
    // buena parte de la base corre por el estrato débil (índice 1)
    const inWeak = rn.slices.filter((s) => s.layer === 1).reduce((a, s) => a + s.b, 0);
    const total = rn.slices.reduce((a, s) => a + s.b, 0);
    expect(inWeak / total).toBeGreaterThan(0.35);
    expect(ms).toBeLessThan(15000);
  });

  it('el resultado no circular no depende del sentido del talud', () => {
    const a = analyzeSlope(weak()).cases[0].critical!;
    const b = analyzeSlope(weak(true)).cases[0].critical!;
    expect(b.F).toBeCloseTo(a.F, 4);
  });

  it('arcilla homogénea φ = 0 sobre base firme: la superficie no circular queda muy cerca del círculo crítico', () => {
    // (sin base firme el mecanismo crítico se profundiza hasta el borde del modelo, tipo Prandtl, y no es comparable)
    const s = simple(10, Math.atan(0.5) * 180 / Math.PI, [
      layer({ c: 40, phi: 0, bottom: [{ x: -40, y: -1 }, { x: 80, y: -1 }] }),
      layer({ id: 'r', name: 'Roca', c: 500, phi: 40, bedrock: true }),
    ]);
    const circ = analyzeSlope(s).cases[0].critical!.F;
    const non = analyzeSlope({ ...s, search: { ...s.search, method: 'spencer', shape: 'noncircular' } }).cases[0].critical!.F;
    expect(non).toBeLessThanOrEqual(circ + 1e-9);
    expect(non / circ).toBeGreaterThan(0.93);
  });

  it('la memoria de una superficie no circular incluye vértices, eje de giro y sumas sin NaN', async () => {
    const { buildSlopeReport } = await import('../src/report/slopeReport');
    const { makeFmt } = await import('../src/core/units');
    const { defaultInfo } = await import('../src/state');
    for (const mirror of [false, true]) {
      const inp = weak(mirror);
      const res = analyzeSlope(inp);
      const d = buildSlopeReport(inp, res, makeFmt('SI'), defaultInfo());
      const txt = JSON.stringify(d.blocks);
      expect(txt).toContain('Vértices de la superficie crítica');
      expect(txt).toContain('Eje de giro');
      expect(txt).not.toContain('NaN');
      expect(txt).not.toContain('undefined');
      // la tabla de dovelas reproduce el F de Bishop generalizado
      const p = d.blocks.find((b: any) => b.t === 'p' && String(b.text).startsWith('Bishop: F =')) as any;
      const m = String(p.text).match(/= ([\d.]+) [≥<]/);
      expect(parseFloat(m![1])).toBeCloseTo(res.cases[0].critical!.fs.bishop, 2);
    }
  });
});
