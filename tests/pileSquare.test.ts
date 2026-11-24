import { describe, it, expect } from 'vitest';
import { defaultPileInput } from '../src/core/pileTypes';
import { analyzePile, pilePunchPerimeter } from '../src/core/pile';
import { concreteShear, concreteShearDepth } from '../src/core/pileStruct';
import { pileRebarPlanSvg, pileStmPlanSvg, pilePlanSvg } from '../src/draw/pileDraw';
import { makeFmt } from '../src/core/units';

function squareInput() {
  const inp = defaultPileInput();
  inp.pile.shape = 'square';
  inp.pile.D = 0.356;
  return inp;
}

describe('pilotes de sección cuadrada', () => {
  it('el punzonamiento por pilote usa un perímetro cuadrado de lado D + d', () => {
    const big = [{ x: -5, y: -5 }, { x: 5, y: -5 }, { x: 5, y: 5 }, { x: -5, y: 5 }];
    const e = 1.2;
    expect(pilePunchPerimeter({ x: 0, y: 0 }, e, false, big)).toBeCloseTo(4 * e, 9);
    expect(pilePunchPerimeter({ x: 0, y: 0 }, e, true, big)).toBeCloseTo(Math.PI * e, 9);
    // pilote cuadrado con el centro a 0.3 del borde x = 0.3: se pierde un lado completo y la mitad (menos 0.3) de dos lados
    const cut = [{ x: -5, y: -5 }, { x: 0.3, y: -5 }, { x: 0.3, y: 5 }, { x: -5, y: 5 }];
    expect(pilePunchPerimeter({ x: 0, y: 0 }, e, false, cut, 960)).toBeCloseTo(e + 2 * (e / 2 + 0.3), 2);
    // en el análisis, el pilote cuadrado ya no se trata como circular
    const sq = analyzePile(squareInput());
    const ci = analyzePile({ ...squareInput(), pile: { ...squareInput().pile, shape: 'circle' } });
    sq.pilePunch.forEach((q, i) => expect(q.bo).toBeGreaterThan(ci.pilePunch[i].bo));
  });

  it('el cortante del pilote cuadrado usa el peralte efectivo real', () => {
    const inp = squareInput();
    const p = inp.pile;
    const d = concreteShearDepth(p);
    // d = b − recubrimiento − estribo − db/2 (0.8·D es solo para secciones circulares)
    expect(d).toBeCloseTo(p.D - p.cover - 0.0095 - 0.0191 / 2, 3);
    expect(concreteShearDepth({ ...p, shape: 'circle' })).toBeCloseTo(0.8 * p.D, 9);
    const Vc = 0.75 * 0.17 * Math.sqrt(p.fc) * p.D * d * 1000;
    expect(concreteShear(p, 50, 0).phiVc).toBeCloseTo(Vc, 6);
  });

  it('los dibujos en planta muestran el pilote cuadrado', () => {
    const inp = squareInput();
    const r = analyzePile(inp);
    const fmt = makeFmt('SI');
    const dash = 'stroke-dasharray="4 3"';
    const rebar = pileRebarPlanSvg(inp, r, { fmt });
    expect(rebar).not.toMatch(new RegExp(`<circle[^>]*${dash}`));
    expect((rebar.match(new RegExp(`<rect[^>]*${dash}`, 'g')) ?? []).length).toBe(r.n);
    const stm = pileStmPlanSvg(inp, r, { fmt });
    const big = (svg: string) => (svg.match(/<circle[^>]*r="([\d.]+)"/g) ?? []).filter((c) => parseFloat(c.match(/r="([\d.]+)"/)![1]) > 8);
    expect(big(stm)).toHaveLength(0);
    expect(big(pilePlanSvg(inp, r, { fmt }))).toHaveLength(0);
    // con pilotes circulares siguen siendo círculos
    const ci = defaultPileInput();
    const rc = analyzePile(ci);
    expect((pileRebarPlanSvg(ci, rc, { fmt }).match(new RegExp(`<circle[^>]*${dash}`, 'g')) ?? []).length).toBe(rc.n);
  });
});

describe('diagrama de interacción del pilote', () => {
  it('las demandas se dibujan como puntos, no como una línea', async () => {
    const { reportForPile } = await import('../src/report');
    const { newProject } = await import('../src/state');
    const doc = reportForPile(defaultPileInput(), makeFmt('SI'), newProject().info);
    const im = doc.blocks.find((b: any) => b.t === 'img' && /interacci/.test(b.caption ?? '')) as any;
    expect(im).toBeTruthy();
    // una sola polilínea (la curva φPn–φMn); las demandas son círculos
    expect((im.svg.match(/<polyline/g) ?? []).length).toBe(1);
    expect((im.svg.match(/<circle/g) ?? []).length).toBeGreaterThan(2);
  });
});
