// Regresiones de las pruebas de aceptación del 10 y 11 de diciembre (TS-P07 … TS-P20).
import { describe, it, expect } from 'vitest';
import { defaultFooting, defaultColumn, analyzeFooting, type FootingInput } from '../src/core/footing';
import { footingPresetPoly } from '../src/core/shapes';
import { defaultPileInput, defaultLayers } from '../src/core/pileTypes';
import { analyzePile } from '../src/core/pile';
import { analyzeWall } from '../src/core/wall';
import { defaultWall } from '../src/core/wallTypes';
import { analyzeSlope } from '../src/core/slope';
import { exampleSlopes } from '../src/state';
import { INPUT_CHECK } from '../src/core/validate';

/** Zapata 7×7×0.9 con 4 columnas en (±2, ±2): D = 214 kN; E = ∓800 kN (tracción en x < 0) y Vx = 76 kN. */
function tsP20(): FootingInput {
  const f = defaultFooting();
  f.presetParams = { ...f.presetParams, B: 7, L: 7 };
  f.vertices = footingPresetPoly('rect', f.presetParams);
  f.h = 0.9;
  f.columns = [[-2, -2], [-2, 2], [2, -2], [2, 2]].map(([x, y], i) => {
    const c = defaultColumn('c' + (i + 1), 'C' + (i + 1), x, y);
    c.loads.D = { P: 214, Vx: 0, Vy: 0, Mx: 0, My: 0 };
    c.loads.L = { P: 0, Vx: 0, Vy: 0, Mx: 0, My: 0 };
    c.loads.E = { P: x < 0 ? -800 : 800, Vx: 76, Vy: 0, Mx: 0, My: 0 };
    return c;
  });
  return f;
}

const inputCheck = (checks: { name: string; ok: boolean }[]) => checks.find((c) => c.name === INPUT_CHECK);
const noNaN = (o: unknown) => expect(JSON.stringify(o)).not.toMatch(/NaN|Infinity/);

describe('TS-P20: volcamiento con columnas en tracción', () => {
  it('la tracción de una columna se suma al momento de vuelco (FS < 2, NO CUMPLE)', () => {
    const r = analyzeFooting(tsP20());
    const ot = r.checks.find((c) => /volcamiento/i.test(c.name))!;
    expect(ot.ok).toBe(false);
    const worst = r.service.reduce((a, s) => (s.FSot < a.FSot ? s : a));
    // Antes daba FS = 12.47 (la tracción se restaba del momento resistente).
    expect(worst.FSot).toBeLessThan(2);
    expect(worst.FSot).toBeGreaterThan(1);
    // FS = Mres / Mot con ambos momentos positivos
    expect(worst.Mres / worst.Mot).toBeCloseTo(worst.FSot, 6);
    expect(r.ok).toBe(false);
  });

  it('0.6D ± 0.7E está entre las combinaciones por defecto y reduce también el peso propio', () => {
    const f = tsP20();
    const r = analyzeFooting(f);
    const names = r.service.map((s) => s.combo.name);
    expect(names).toContain('0.6D + 0.7E');
    expect(names).toContain('0.6D − 0.7E');
    const s = r.service.find((x) => x.combo.name === '0.6D + 0.7E')!;
    // A mano alrededor de x = +3.5: W = zapata + relleno + pedestales (×0.6); columnas 0.6·214 ∓ 560
    const W = 0.6 * (24 * 49 * 0.9 + 17 * 0.6 * (49 - 4 * 0.16) + 24 * 0.6 * 4 * 0.16);
    const Mres = W * 3.5 + 2 * (0.6 * 214 + 560) * 1.5;
    const Mot = 2 * (560 - 0.6 * 214) * 5.5 + 4 * 0.7 * 76 * f.Df;
    expect(s.Mres).toBeCloseTo(Mres, 1);
    expect(s.Mot).toBeCloseTo(Mot, 1);
    expect(s.FSot).toBeCloseTo(1.055, 2);
    // El volcamiento exige FS 2.0 también en 0.6D ± 0.7E (el deslizamiento conserva 1.0)
    expect(s.combo.fsOverturning).toBeUndefined();
    expect(s.combo.fsSliding).toBe(1);
    const row = r.checks.find((c) => /volcamiento/i.test(c.name))!;
    expect(row.ok).toBe(false);
    const ot = row;
    expect(ot.ok).toBe(false);
  });

  it('a mano: en la dirección x el vuelco de D + 0.7E alrededor del borde x = +3.5 m', () => {
    const f = tsP20();
    const r = analyzeFooting(f);
    const s = r.service.find((x) => x.combo.name === 'D + 0.7E')!;
    // Columnas 0.40×0.40 m. Peso: zapata 24·7·7·0.9 + relleno 17·(1.5 − 0.9)·(49 − 4·0.16) + pedestales 24·0.6·4·0.16
    const W = 24 * 49 * 0.9 + 17 * 0.6 * (49 - 4 * 0.16) + 24 * 0.6 * 4 * 0.16;
    // Resistente alrededor de x = +3.5: W·3.5 + columnas comprimidas (214 + 560)·2·1.5
    const Mres = W * 3.5 + 2 * (214 + 560) * 1.5;
    // Vuelco: columnas en tracción (560 − 214)·2·5.5 + cortante 4·0.7·76·Df
    const Mot = 2 * (560 - 214) * 5.5 + 4 * 0.7 * 76 * f.Df;
    expect(s.Mot).toBeCloseTo(Mot, 1);
    expect(s.Mres).toBeCloseTo(Mres, 1);
    expect(s.FSot).toBeCloseTo(Mres / Mot, 3);
    expect(s.FSot).toBeCloseTo(1.887, 2);
  });
});

describe('TS-P10/P20: combinaciones últimas con peso propio y resultante total', () => {
  it('ninguna combinación última se descarta y la flexión no la rige 1.4D', () => {
    const r = analyzeFooting(tsP20());
    for (const u of r.ultimate) expect(u.usable, u.combo.name).toBe(true);
    for (const u of r.ultimate) expect(u.Wu).toBeGreaterThan(0);
    // el sismo actúa en x: la flexión X la rige una combinación con E (antes solo 1.4D era utilizable)
    const flexX = r.checks.find((c) => c.name === 'Flexión dirección X')!;
    expect(flexX.detail).toMatch(/E/);
    expect(r.checks.find((c) => /sin verificar/.test(c.name))).toBeUndefined();
    noNaN(r.checks);
  });

  it('una combinación última imposible de verificar impide el CUMPLE', () => {
    const f = defaultFooting();
    f.columns[0].loads.E = { P: 0, Vx: 0, Vy: 0, Mx: 0, My: 6000 };
    const r = analyzeFooting(f);
    const unchecked = r.checks.find((c) => /sin verificar/.test(c.name))!;
    expect(unchecked.ok).toBe(false);
    expect(r.ok).toBe(false);
  });

  it('el peso propio mayorado se incluye en la reacción (1.4D sobre zapata + relleno)', () => {
    const f = defaultFooting();
    const r = analyzeFooting(f);
    const u = r.ultimate.find((x) => x.combo.name === '1.4D')!;
    const A = 2.4 * 2.4;
    expect(u.wu).toBeCloseTo(1.4 * (f.gammaC * f.h + f.gammaS * (f.Df - f.h)), 6);
    expect(u.Wu).toBeCloseTo(u.wu * A, 6);
  });

  it('el ejemplo por defecto sigue cumpliendo', () => {
    expect(analyzeFooting(defaultFooting()).ok).toBe(true);
  });
});

describe('TS-P07/P17: rangos de los datos de entrada', () => {
  const bad: [string, (f: FootingInput) => void, RegExp][] = [
    ['ancho negativo', (f) => { f.presetParams = { ...f.presetParams, B: -2 }; f.vertices = footingPresetPoly('rect', f.presetParams); }, /./],
    ['h = 0', (f) => { f.h = 0; }, /espesor|h/i],
    ['f′c negativo', (f) => { f.fc = -28; }, /f′c|fc/i],
    ['qa negativo', (f) => { f.qa = -150; }, /admisible|qa/i],
  ];
  for (const [name, mut, re] of bad) {
    it(`zapata: ${name} → NO CUMPLE con mensaje claro`, () => {
      const f = defaultFooting();
      mut(f);
      const r = analyzeFooting(f);
      expect(r.ok).toBe(false);
      const c = inputCheck(r.checks)!;
      expect(c).toBeDefined();
      expect(c.ok).toBe(false);
      expect(r.warnings.some((w) => w.startsWith('Dato no válido') && re.test(w))).toBe(true);
    });
  }

  it('pilote con D y L negativos → NO CUMPLE', () => {
    const p = defaultPileInput('concrete');
    p.pile.D = -0.5;
    p.pile.L = -18;
    const r = analyzePile(p);
    expect(r.ok).toBe(false);
    expect(inputCheck(r.checks)!.ok).toBe(false);
    expect(r.warnings.join(' ')).toMatch(/diámetro|D/i);
    expect(r.warnings.join(' ')).toMatch(/longitud|L/i);
  });

  it('muro con altura negativa → NO CUMPLE', () => {
    const w = defaultWall();
    w.H = -3;
    const r = analyzeWall(w);
    expect(r.ok).toBe(false);
    expect(inputCheck(r.checks)!.ok).toBe(false);
  });

  it('los ejemplos válidos no generan errores de datos', () => {
    expect(inputCheck(analyzeFooting(defaultFooting()).checks)).toBeUndefined();
    expect(inputCheck(analyzePile(defaultPileInput('concrete')).checks)).toBeUndefined();
    expect(inputCheck(analyzeWall(defaultWall()).checks)).toBeUndefined();
  });
});

describe('TS-P12: estratos de pilote con campos faltantes', () => {
  it('no aparece NaN y el mensaje dice qué falta', () => {
    const p = defaultPileInput('concrete');
    const L = defaultLayers();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    delete (L[0] as any).su;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    delete (L[1] as any).phi;
    p.geo.layers = L;
    const r = analyzePile(p);
    expect(r.ok).toBe(false);
    const msg = r.warnings.join('\n');
    expect(msg).toMatch(/Estrato 1.*su/);
    expect(msg).toMatch(/Estrato 2.*φ|Estrato 2.*phi/);
    noNaN(r.checks);
  });
});

describe('TS-P18: búsqueda automática del círculo crítico en taludes', () => {
  const inp = () => {
    const s = exampleSlopes()[0].make();
    s.manual = { ...s.manual, on: true, kind: 'circle', xc: 25.04, yc: 4.32, R: 4.33 };
    return s;
  };

  it('la búsqueda halla un círculo al menos tan crítico como el del usuario (sísmico ≤ 1.081)', () => {
    const r = analyzeSlope(inp());
    for (const c of r.cases) {
      expect(c.critical).toBeTruthy();
      if (c.manual) expect(c.critical!.F).toBeLessThanOrEqual(c.manual.F + 1e-3);
    }
    const seis = r.cases.find((c) => c.case.kh > 0)!;
    expect(seis.critical!.F).toBeLessThan(1.081);
    expect(seis.ok).toBe(false);
  });

  it('el FS automático no depende del círculo manual y este se verifica aparte', () => {
    const a = analyzeSlope(inp());
    const s0 = inp();
    s0.manual = { ...s0.manual, on: false };
    const b = analyzeSlope(s0);
    for (let i = 0; i < a.cases.length; i++) {
      expect(a.cases[i].critical!.F).toBeCloseTo(b.cases[i].critical!.F, 9);
      expect(a.cases[i].ratio).toBeCloseTo(b.cases[i].ratio, 9);
    }
    const auto = a.checks.filter((c) => /^Talud · /.test(c.name) && !/usuario/.test(c.name));
    const man = a.checks.filter((c) => /usuario/.test(c.name));
    expect(man.length).toBe(a.cases.length);
    for (const c of auto) {
      // el detalle y la relación se refieren al mismo FS (sin mezclar «1.111 < 1.10»)
      const m = /FS = ([\d.]+) \([^)]*\) ([≥<]) ([\d.]+)/.exec(c.detail!)!;
      const F = Number(m[1]);
      const FSmin = Number(m[3]);
      expect(c.ratio).toBeCloseTo(FSmin / F, 2);
      expect(c.ok).toBe(F >= FSmin);
      expect(m[2]).toBe(F >= FSmin ? '≥' : '<');
    }
  });
});

describe('TS-P19: suelo sobre el cabezal de pilotes', () => {
  it('el relleno entre el cabezal y el terreno se suma a las reacciones', () => {
    const p = defaultPileInput('concrete');
    const r = analyzePile(p);
    const hFill = p.geo.Df - p.cap.h;
    expect(hFill).toBeGreaterThan(0);
    expect(r.Wsoil).toBeGreaterThan(0);
    const s = r.service[0];
    expect(s.R.reduce((a, b) => a + b, 0)).toBeCloseTo(s.combo.P + r.Wcap + r.Wsoil, 6);
  });

  it('sin relleno (Df = h) el peso del suelo es nulo', () => {
    const p = defaultPileInput('concrete');
    p.geo.Df = p.cap.h;
    expect(analyzePile(p).Wsoil).toBe(0);
  });

  it('γ del relleno negativo es un dato no válido', () => {
    const p = defaultPileInput('concrete');
    p.geo.gammaFill = -18;
    const r = analyzePile(p);
    expect(inputCheck(r.checks)!.ok).toBe(false);
  });
});
