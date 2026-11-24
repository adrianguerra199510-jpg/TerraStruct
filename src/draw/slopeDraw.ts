// Dibujo de la sección del talud: estratos, nivel freático, sobrecargas y superficies de falla.
import { SlopeInput, SlopeResults, SurfaceResult, Circle, polyY, slopeLayerBottom, SLOPE_METHODS } from '../core/slope';
import { Pt } from '../core/geometry';
import { Fmt } from '../core/units';
import { Theme, LIGHT, line, poly, text, svgWrap, niceStep, arrow } from './svg';

const SOIL_LIGHT = ['#ecd3a2', '#cfdcae', '#bfd3e3', '#e0bba5', '#d2c9e0', '#e6d890', '#c7e0cf', '#e7c1c9'];
const SOIL_DARK = ['#6b5630', '#4d5d35', '#36506a', '#6a4636', '#4c4366', '#6a6030', '#35584a', '#64404a'];

export function soilColor(th: Theme, k: number, bedrock = false): string {
  if (bedrock) return th.bg === '#ffffff' ? '#b9bec7' : '#4a5160';
  const pal = th.bg === '#ffffff' ? SOIL_LIGHT : SOIL_DARK;
  return pal[k % pal.length];
}

/** Color de una superficie según su FS relativo al mínimo (rojo = crítica). */
function fsColor(F: number, Fmin: number): string {
  const t = Math.min(Math.max((F - Fmin) / Math.max(0.5 * Fmin, 1e-6), 0), 1);
  const stops: [number, number[]][] = [[0, [214, 40, 57]], [0.35, [240, 140, 50]], [0.7, [220, 200, 60]], [1, [90, 170, 110]]];
  for (let i = 1; i < stops.length; i++) {
    if (t <= stops[i][0]) {
      const [t0, a] = stops[i - 1], [t1, b] = stops[i];
      const k = (t - t0) / (t1 - t0);
      return `rgb(${a.map((v, j) => Math.round(v + (b[j] - v) * k)).join(',')})`;
    }
  }
  return 'rgb(90,170,110)';
}

export interface SlopeDrawOpts {
  W?: number;
  H?: number;
  theme?: Theme;
  fmt: Fmt;
  /** índice del caso de carga a dibujar */
  caseIdx?: number;
  /** superficies evaluadas en colores (mapa de FS) */
  showSurfaces?: boolean;
  showSlices?: boolean;
  /** dibujar la superficie crítica (y la del usuario) */
  showCritical?: boolean;
  title?: string;
}

export function slopeSectionSvg(inp: SlopeInput, res: SlopeResults, o: SlopeDrawOpts): string {
  const W = o.W ?? 860;
  const th = o.theme ?? LIGHT;
  const cr = res.cases[o.caseIdx ?? 0];
  const b = res.bounds;
  // margen superior extra para las flechas de sobrecarga sobre la cresta
  const m = { l: 54, r: 18, t: 34 + (inp.loads.some((q) => q.q > 0) ? 38 : 0), b: 40 };
  const sx = (W - m.l - m.r) / Math.max(b.x1 - b.x0, 1e-6);
  // alto máximo pedido; si la sección es más tendida, el dibujo se acorta (escala 1:1 sin franjas vacías)
  const H = Math.min(o.H ?? 520, Math.max(260, Math.ceil(m.t + m.b + (b.ymax - b.ymin) * sx)));
  const sy = (H - m.t - m.b) / Math.max(b.ymax - b.ymin, 1e-6);
  const s = Math.min(sx, sy);
  const ox = m.l + (W - m.l - m.r - (b.x1 - b.x0) * s) / 2;
  const oy = m.t + (H - m.t - m.b - (b.ymax - b.ymin) * s) / 2;
  const X = (x: number) => ox + (x - b.x0) * s;
  const Y = (y: number) => oy + (b.ymax - y) * s;
  let g = '';

  // rejilla y ejes
  const stp = niceStep(Math.max(b.x1 - b.x0, b.ymax - b.ymin), 10);
  for (let x = Math.ceil(b.x0 / stp) * stp; x <= b.x1 + 1e-9; x += stp) {
    g += line(X(x), Y(b.ymax), X(x), Y(b.ymin), th.grid, 1);
    g += text(X(x), Y(b.ymin) + 15, String(+x.toFixed(2)), { size: 10, fill: th.muted, anchor: 'middle' });
  }
  for (let y = Math.ceil(b.ymin / stp) * stp; y <= b.ymax + 1e-9; y += stp) {
    g += line(X(b.x0), Y(y), X(b.x1), Y(y), th.grid, 1);
    g += text(X(b.x0) - 6, Y(y) + 3.5, String(+y.toFixed(2)), { size: 10, fill: th.muted, anchor: 'end' });
  }
  g += text((X(b.x0) + X(b.x1)) / 2, H - 6, `x (${o.fmt.l('len')})`, { size: 10.5, fill: th.muted, anchor: 'middle' });
  g += text(14, (Y(b.ymax) + Y(b.ymin)) / 2, `Cota (${o.fmt.l('len')})`, { size: 10.5, fill: th.muted, anchor: 'middle', rotate: -90 });

  // estratos: entre su techo (superficie o fondo del anterior) y su fondo
  const xsSet = new Set<number>([b.x0, b.x1]);
  const nS = 240;
  for (let i = 0; i <= nS; i++) xsSet.add(b.x0 + ((b.x1 - b.x0) * i) / nS);
  for (const q of inp.surface) xsSet.add(q.x);
  inp.layers.forEach((l) => l.bottom.forEach((q) => xsSet.add(q.x)));
  const xs = [...xsSet].filter((x) => x >= b.x0 - 1e-9 && x <= b.x1 + 1e-9).sort((a, c) => a - c);
  const surf = [...inp.surface].sort((a, c) => a.x - c.x);
  const ys = (x: number) => polyY(surf, x);
  const topOf = (k: number, x: number) => {
    let t = ys(x);
    for (let j = 0; j < k; j++) t = Math.min(t, slopeLayerBottom(inp, j, x));
    return t;
  };
  inp.layers.forEach((l, k) => {
    const top = xs.map((x) => ({ x, y: topOf(k, x) }));
    const bot = xs.map((x) => ({ x, y: Math.max(Math.min(topOf(k, x), slopeLayerBottom(inp, k, x)), b.ymin) }));
    if (top.every((p, i) => p.y - bot[i].y < 1e-6)) return;
    const pts = [...top, ...bot.reverse()].map((p) => ({ x: X(p.x), y: Y(p.y) }));
    g += poly(pts, soilColor(th, k, l.bedrock), 'none', 0, 'fill-opacity="0.9"');
    if (l.bedrock) {
      // trama de roca
      const id = `rk${k}`;
      g += `<defs><pattern id="${id}" width="10" height="10" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="10" stroke="${th.muted}" stroke-width="1" stroke-opacity="0.45"/></pattern></defs>`;
      g += poly(pts, `url(#${id})`, 'none', 0);
    }
    // contorno inferior
    if (k < inp.layers.length - 1) {
      const bl = xs.map((x) => ({ x, y: Math.min(topOf(k, x), slopeLayerBottom(inp, k, x)) })).filter((p) => p.y > b.ymin);
      if (bl.length > 1) g += `<polyline points="${bl.map((p) => `${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join(' ')}" fill="none" stroke="${th.soilStroke}" stroke-width="1"/>`;
    }
  });
  // rótulos de estratos (en el centro de su franja visible, a la derecha)
  inp.layers.forEach((l, k) => {
    // rótulo en la zona más gruesa del estrato (la mediana de los puntos casi tan gruesos como el máximo)
    const th2 = xs.map((x) => {
      const t = topOf(k, x), bo = Math.max(Math.min(t, slopeLayerBottom(inp, k, x)), b.ymin);
      return { x, y: (t + bo) / 2, t: t - bo };
    });
    const tmax = Math.max(...th2.map((q) => q.t), 0);
    const near = th2.filter((q) => q.t >= 0.9 * tmax);
    const best = near[Math.floor(near.length / 2)];
    const lbl = `${l.name}${l.bedrock ? ' (impenetrable)' : ` · c = ${l.c} kPa · φ = ${l.phi}°`}`;
    if (best && best.t * s > 14) g += text(Math.min(Math.max(X(best.x), m.l + lbl.length * 3), W - m.r - lbl.length * 3), Y(best.y) + 4, lbl, { size: 10.5, fill: th.ink, anchor: 'middle', halo: th.bg, weight: 600 });
  });

  // superficie del terreno
  g += `<polyline points="${xs.map((x) => `${X(x).toFixed(1)},${Y(ys(x)).toFixed(1)}`).join(' ')}" fill="none" stroke="${th.ink}" stroke-width="2"/>`;

  // nivel freático
  if (inp.water.on && inp.water.pts.length && (cr?.case.water ?? true)) {
    const wp = [...inp.water.pts].sort((a, c) => a.x - c.x);
    const wl = xs.map((x) => ({ x, y: polyY(wp, x) }));
    // agua libre sobre la superficie
    const pond = xs.filter((x) => polyY(wp, x) > ys(x) + 1e-6);
    if (pond.length > 1) {
      const top = pond.map((x) => ({ x: X(x), y: Y(polyY(wp, x)) }));
      const bot = [...pond].reverse().map((x) => ({ x: X(x), y: Y(ys(x)) }));
      g += poly([...top, ...bot], th.water, 'none', 0, 'fill-opacity="0.25"');
    }
    g += `<polyline points="${wl.map((p) => `${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join(' ')}" fill="none" stroke="${th.water}" stroke-width="1.8" stroke-dasharray="8 4"/>`;
    const xw = wp[0].x + 0.06 * (b.x1 - b.x0), yw = polyY(wp, xw);
    g += `<polygon points="${X(xw) - 6},${Y(yw) - 10} ${X(xw) + 6},${Y(yw) - 10} ${X(xw)},${Y(yw) - 1}" fill="${th.water}"/>`;
  }

  // sobrecargas
  for (const ld of inp.loads) {
    if (!(ld.q > 0)) continue;
    const a = Math.min(ld.x1, ld.x2), c = Math.max(ld.x1, ld.x2);
    const n = Math.max(2, Math.round(((c - a) * s) / 22));
    const hh = 26;
    const top = (x: number) => Y(ys(x)) - hh - 4;
    g += line(X(a), top(a), X(c), top(c), th.accent, 1.6);
    for (let i = 0; i <= n; i++) {
      const x = a + ((c - a) * i) / n;
      g += arrow(X(x), top(x), X(x), Y(ys(x)) - 2, th.accent, 1.3, 6);
    }
    g += text((X(a) + X(c)) / 2, top((a + c) / 2) - 5, `q = ${o.fmt.u('press', ld.q, 1)}`, { size: 10.5, fill: th.accent, anchor: 'middle', weight: 600, halo: th.bg });
  }

  const arcPts = (c: Circle, xa: number, xb: number) => {
    const out: string[] = [];
    const n = 90;
    for (let i = 0; i <= n; i++) {
      const x = xa + ((xb - xa) * i) / n;
      const y = c.yc - Math.sqrt(Math.max(c.R * c.R - (x - c.xc) ** 2, 0));
      out.push(`${X(x).toFixed(1)},${Y(y).toFixed(1)}`);
    }
    return out.join(' ');
  };
  const polyPts = (p: Pt[]) => p.map((q) => `${X(q.x).toFixed(1)},${Y(q.y).toFixed(1)}`).join(' ');
  const traceOf = (circle: Circle | null, pts: Pt[] | null, xa: number, xb: number) => (circle ? arcPts(circle, Math.min(xa, xb), Math.max(xa, xb)) : polyPts(pts ?? []));

  // superficies evaluadas (mapa de FS)
  if (cr && o.showSurfaces !== false && cr.surfaces.length) {
    const Fmin = cr.surfaces[0].F;
    for (const sf of [...cr.surfaces].reverse()) g += `<polyline points="${traceOf(sf.circle, sf.pts, sf.xa, sf.xb)}" fill="none" stroke="${fsColor(sf.F, Fmin)}" stroke-width="1" stroke-opacity="0.75"/>`;
  }

  const drawSurface = (sr: SurfaceResult, col: string, label: string, dash?: string) => {
    const c = sr.circle;
    const sorted = [...sr.pts].sort((p, q) => p.x - q.x);
    const ybAt = (x: number) => (c ? c.yc - Math.sqrt(Math.max(c.R * c.R - (x - c.xc) ** 2, 0)) : polyY(sorted, x));
    if (o.showSlices !== false) {
      for (const sl of sr.slices) {
        const x0 = sl.x - sl.b / 2;
        const yb0 = ybAt(x0);
        if (ys(x0) > yb0 + 1e-6) g += line(X(x0), Y(ys(x0)), X(x0), Y(yb0), col, 0.7, undefined).replace('/>', ' stroke-opacity="0.55"/>');
      }
    }
    g += `<polyline points="${traceOf(c, sorted, sr.xEntry, sr.xExit)}" fill="none" stroke="${col}" stroke-width="3" stroke-linejoin="round"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`;
    if (!c) for (const q of sorted) g += `<circle cx="${X(q.x).toFixed(1)}" cy="${Y(q.y).toFixed(1)}" r="3.2" fill="${th.bg}" stroke="${col}" stroke-width="1.6"/>`;
    // centro y radios
    if (c && c.yc <= b.ymax + 1e-9 && c.xc >= b.x0 && c.xc <= b.x1) {
      for (const xe of [sr.xEntry, sr.xExit]) g += line(X(c.xc), Y(c.yc), X(xe), Y(ys(xe)), col, 0.9, '4 4');
      g += `<circle cx="${X(c.xc).toFixed(1)}" cy="${Y(c.yc).toFixed(1)}" r="4" fill="${col}"/>`;
      g += text(X(c.xc) + 8, Y(c.yc) + 4, label, { size: 12, fill: col, weight: 700, halo: th.bg });
    } else {
      // centro fuera del dibujo o superficie no circular: rótulo bajo el punto más profundo
      const deep = sorted.reduce((p, q) => (q.y < p.y ? q : p), sorted[0]);
      g += text(X(deep.x), Y(deep.y) + 16, label, { size: 12, fill: col, weight: 700, anchor: 'middle', halo: th.bg });
    }
  };
  const crit = o.showCritical !== false;
  if (crit && cr?.manual) drawSurface(cr.manual, th.bg === '#ffffff' ? '#7b3fbf' : '#c39bf0', `Usuario: FS = ${cr.manual.F.toFixed(3)}`, '9 5');
  if (crit && cr?.critical) drawSurface(cr.critical, th.bad, `FS = ${cr.critical.F.toFixed(3)}`);

  const method = SLOPE_METHODS.find((q) => q.id === inp.search.method)?.short ?? '';
  const ttl = o.title ?? (cr ? `${cr.case.name} — ${method}${cr.critical ? (cr.critical.circle ? ` · círculo crítico (${cr.critical.circle.xc.toFixed(2)}; ${cr.critical.circle.yc.toFixed(2)}) R = ${cr.critical.circle.R.toFixed(2)} m` : ` · superficie crítica no circular (${cr.critical.pts.length} vértices)`) : ''}` : inp.name);
  g += text(10, 20, ttl, { size: 12.5, fill: th.ink, weight: 600 });
  if (cr && o.showSurfaces !== false && cr.surfaces.length > 1) {
    const Fmin = cr.surfaces[0].F;
    const lx = W - m.r - 150, ly = H - 9;
    for (let i = 0; i < 40; i++) g += `<rect x="${lx + i * 3}" y="${ly - 7}" width="3" height="8" fill="${fsColor(Fmin * (1 + (0.5 * i) / 39), Fmin)}"/>`;
    g += text(lx - 4, ly, `FS ${Fmin.toFixed(2)}`, { size: 9.5, fill: th.muted, anchor: 'end' }) + text(lx + 124, ly, `${(Fmin * 1.5).toFixed(2)}+`, { size: 9.5, fill: th.muted });
  }
  return svgWrap(W, H, g, th.bg);
}
