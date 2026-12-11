import { PileInput, capColumns, comboColumnLoads } from '../core/pileTypes';
import { pileStm3dSvg } from '../draw/pile3d';
import { PileResults, ComboRes } from '../core/pile';
import { PILE_KINDS, CAP_SHAPES } from '../core/pileTypes';
import { concreteCurve, concreteShearDepth, hpShape } from '../core/pileStruct';
import { COLUMN_SHAPES, columnPoly } from '../core/shapes';
import { findBar } from '../core/materials';
import { bbox } from '../core/geometry';
import { Fmt } from '../core/units';
import { ProjectInfo } from '../state';
import { DocBuilder, ReportDoc } from './model';
import { LIGHT, lineChart, Series } from '../draw/svg';
import { cabezalDiagram } from '../core/pileDiagram';
import { pileDiagramSvg, pilePlanSvg, pileRebarPlanSvg, pileSectionSvg, pileStmElevationSvg, pileStmPlanSvg, pileProfileSvg, liquefactionChartSvg, settlementChartSvg } from '../draw/pileDraw';

export function pileBlocks(inp: PileInput, res: PileResults, fmt: Fmt, d: DocBuilder) {
  const u = fmt.u;
  const n = fmt.n;
  const f = fmt.d;
  const th = LIGHT;
  const p = inp.pile;
  const cap = inp.cap;
  const kind = PILE_KINDS.find((k) => k.id === p.kind)!.label.toLowerCase();
  const steel = p.kind !== 'concrete';
  const rect = res.capRect;
  const cols = capColumns(inp);
  const multi = cols.length > 1;

  // ------------------------------------------------------------------ 1
  d.h1('Generalidades');
  d.h2('Objeto y alcance');
  d.p(
    `Esta memoria presenta el análisis y diseño del grupo de ${res.n} ${kind}${res.n > 1 ? 's' : ''} y del cabezal «${inp.name}»${multi ? `, que recibe ${cols.length} columnas (${cols.map((c) => c.name).join(', ')})` : ''}. Se determina la reacción de cada pilote con el método elástico del cabezal rígido, se verifican la capacidad geotécnica y estructural de los pilotes (compresión, tracción, flexión por carga lateral y cortante) y se diseña el cabezal por flexión, cortante y punzonamiento según ACI 318.`,
    { align: 'justify' },
  );
  d.h2('Normas y referencias');
  d.bullets([
    `${inp.cap.code === 'ACI318_19' ? 'ACI 318-19 (cortante con efecto de tamaño)' : 'ACI 318-14 / NSR-10'}: concreto estructural; cap. 13 (cimentaciones sobre pilotes) y cap. 22 (cortante y punzonamiento). Puntales y tirantes: ACI 318-19, cap. 23.`,
    steel ? 'AISC 360: Specification for Structural Steel Buildings, método LRFD (cap. E, F, H).' : 'ACI 318: resistencia de elementos a compresión con flexión (diagrama de interacción por compatibilidad de deformaciones).',
    'API RP 2GEO / Bowles / Das: capacidad de carga axial de pilotes (método α para arcillas, método β / K·tanδ para arenas).',
    'Matlock y Reese (1961): pilotes cargados lateralmente con módulo de reacción creciente linealmente nh.',
    ...(res.lateral.model === 'socket' ? ['Vesic (1961): módulo de reacción horizontal de la roca; Reese (1997): resistencia lateral de la roca débil; AASHTO LRFD 10.5.5.2.4 (φ = 1.0 en resistencia lateral).'] : []),
  ]);
  d.h2('Hipótesis de cálculo');
  d.bullets([
    'El cabezal es infinitamente rígido y los pilotes se comportan elásticamente: Ri = P/n + Mx·(yi−ȳ)/… (ecuaciones de flexión biaxial del grupo).',
    'Las cargas se aplican en la cara superior del cabezal; el cortante genera un momento adicional V·h respecto al plano de las cabezas de los pilotes.',
    ...(multi ? ['Con varias columnas, las reacciones se calculan con la resultante de todas ellas; la flexión y el cortante del cabezal se revisan en las caras de cada columna y entre columnas (momento negativo), y el punzonamiento alrededor de cada columna (o del grupo de columnas cuyos perímetros críticos se solapan).'] : []),
    'La fuerza horizontal se reparte por igual entre los pilotes (cabezal rígido, mismo comportamiento lateral).',
    'La capacidad geotécnica a compresión es Qa = (Qs + Qb)/FS; en tracción solo interviene la fricción lateral reducida más el peso del pilote.',
    'El diseño del cabezal usa las reacciones producidas por las cargas mayoradas de la columna (sin peso propio). Se aplica la regla de ACI 318 de contribución fraccionada de los pilotes que cruzan la sección crítica.',
    'El cabezal puede tener cualquier contorno poligonal; las secciones de flexión y cortante usan el ancho real (cuerda) del cabezal en cada sección crítica y el punzonamiento recorta el perímetro con el contorno.',
    res.lateral.model === 'socket'
      ? 'Con socket en roca, la flexión del pilote se calcula con una viga elástica sobre resortes de Winkler (elementos finitos): suelo con Es = p·nh·z y roca con el módulo de Vesic; la carga horizontal se reparte según la rigidez lateral de cada pilote.'
      : 'La flexión del pilote se estima con el modelo lineal de Matlock y Reese, con reducción de la reacción del suelo por efecto de grupo (p-múltiples).',
  ]);
  d.h2('Convención de signos y unidades');
  d.p(`Unidades: ${fmt.sys === 'SI' ? 'kN, m, kPa, MPa' : 'tonf, m, tonf/m², kgf/cm²'}. P positiva hacia abajo; Mx (My) aumenta la reacción de los pilotes con y (x) positiva. R positiva = compresión en el pilote; negativa = tracción.`);

  // ------------------------------------------------------------------ 2
  d.h1('Datos de entrada');
  d.h2('Pilote');
  const pk: [string, string][] = [['Tipo', PILE_KINDS.find((k) => k.id === p.kind)!.label], ['Sección', res.props.label], ['Longitud embebida L', u('len', p.L, 2)], ['Longitud libre sobre el terreno', u('len', p.Lu, 2)]];
  if (p.kind === 'concrete') {
    const bar = findBar(p.bar);
    pk.push(['f′c del pilote', u('stress', p.fc, 1)], ['fy del refuerzo', u('stress', p.fy, 0)], ['Refuerzo longitudinal', `${p.nBars} ${bar.id} (${f(res.conc!.ratio.Ast, 1)} cm², ρ = ${f(res.conc!.ratio.rho * 100, 2)} %)`], ['Refuerzo transversal', `${p.tieBar} @ ${f(p.tieS * 100, 0)} cm (${p.spiral ? 'espiral' : 'estribos'})`], ['Recubrimiento', u('lencm', p.cover, 1)]);
  } else {
    pk.push(['Fy del acero', u('stress', p.Fy, 0)], ['Pérdida por corrosión por cara', `${f(p.tc * 1000, 1)} mm`], ['Área neta A', `${f(res.props.A * 1e4, 1)} cm²`], ['Módulo plástico Z', `${f(res.props.Z * 1e6, 0)} cm³`], ['Radio de giro r', `${f(res.props.r * 100, 2)} cm`]);
    if (p.kind === 'hpile') pk.push(['Perfil', `${p.hp} (d = ${f(hpShape(p.hp).d * 25.4, 0)} mm, bf = ${f(hpShape(p.hp).bf * 25.4, 0)} mm); propiedades sin filetes`]);
  }
  pk.push(['Cabeza', p.head === 'fixed' ? 'Empotrada en el cabezal' : 'Libre'], ['nh (reacción horizontal del suelo)', `${f(p.nh, 0)} kN/m³`], ['Deflexión lateral admisible', `${f(p.yAllow * 1000, 1)} mm`]);
  d.kv(pk, 2);

  d.h2('Distribución de los pilotes y cabezal');
  d.table(
    ['Pilote', `x (${fmt.l('len')})`, `y (${fmt.l('len')})`],
    res.pts.map((q, i) => [String(i + 1), n('len', q.x, 3), n('len', q.y, 3)]),
    { align: ['c', 'r', 'r'], widths: [4, 8, 8], caption: 'Tabla. Coordenadas de los pilotes' },
  );
  d.kv(
    [
      ['Forma del cabezal', CAP_SHAPES.find((c) => c.id === cap.shape)?.label ?? cap.shape],
      [cap.shape === 'rect' ? 'Dimensiones B × L' : 'Caja envolvente B × L', `${u('len', rect.B, 2)} × ${u('len', rect.L, 2)}`],
      ...(cap.cornerR > 0 ? ([['Radio de redondeo de esquinas', u('len', cap.cornerR, 2)]] as [string, string][]) : []),
      ['Área en planta', `${f(res.capArea, 3)} m²`],
      ['Espesor h', u('len', cap.h, 2)],
      ['f′c / fy del cabezal', `${u('stress', cap.fc, 1)} / ${u('stress', cap.fy, 0)}`],
      ['Recubrimiento / penetración del pilote', `${u('lencm', cap.cover, 1)} / ${u('lencm', cap.embed, 1)}`],
      ['Peso propio del cabezal', u('force', res.Wcap, 1)],
      ['Peso del relleno sobre el cabezal', u('force', res.Wsoil, 1)],
      ['Separación mínima entre pilotes', `${u('len', res.minSpacing, 2)} (${f(res.minSpacing / res.props.Dp, 1)}·D)`],
    ],
    2,
  );
  if (cap.shape !== 'rect' || cap.cornerR > 0) {
    d.table(
      ['Vértice', `x (${fmt.l('len')})`, `y (${fmt.l('len')})`],
      res.capPoly.map((q, i) => [String(i + 1), n('len', q.x, 3), n('len', q.y, 3)]),
      { align: ['c', 'r', 'r'], widths: [4, 8, 8], small: true, caption: 'Tabla. Vértices del contorno del cabezal' },
    );
  }
  const colDesc = (c: (typeof cols)[number]) => {
    const cb = bbox(columnPoly(c.geom, c.x, c.y));
    return { shape: COLUMN_SHAPES.find((q) => q.id === c.geom.shape)?.label ?? c.geom.shape, dims: `${f((cb.xmax - cb.xmin) * 100, 0)} × ${f((cb.ymax - cb.ymin) * 100, 0)} cm` };
  };
  if (!multi) {
    const cd = colDesc(cols[0]);
    d.p(`Columna: ${cd.shape}, de ${cd.dims}, ubicada en (${n('len', inp.column.x, 2)}; ${n('len', inp.column.y, 2)}) ${fmt.l('len')}.`);
  } else {
    d.table(
      ['Columna', 'Forma', 'Dimensiones', `x (${fmt.l('len')})`, `y (${fmt.l('len')})`],
      cols.map((c) => { const cd = colDesc(c); return [c.name, cd.shape, cd.dims, n('len', c.x, 2), n('len', c.y, 2)]; }),
      { align: ['l', 'l', 'l', 'r', 'r'], caption: 'Tabla. Columnas apoyadas en el cabezal (posición del centroide)' },
    );
  }
  d.img(pilePlanSvg(inp, res, { W: 800, H: 560, theme: th, fmt, showDims: true }), `Figura 1. Planta del cabezal, pilotes y ${multi ? 'columnas' : 'columna'}.`);
  d.h2('Cargas (envolvente de servicio y última)');
  const loadRows = inp.combos.flatMap((c) => comboColumnLoads(inp, c).map((l, k) => [
    ...(multi ? [k === 0 ? c.name : '', cols[k].name] : [c.name]), k === 0 ? (c.kind === 'service' ? 'ES' : 'EU') : '', n('force', l.P, 1), n('force', l.Vx, 1), n('force', l.Vy, 1), n('moment', l.Mx, 1), n('moment', l.My, 1), k === 0 && c.kind === 'service' ? f(c.qaFactor, 2) : k === 0 ? '—' : '',
  ]));
  d.table(
    [...(multi ? ['Combinación', 'Columna'] : ['Combinación']), 'Tipo', `P (${fmt.l('force')})`, `Vx (${fmt.l('force')})`, `Vy (${fmt.l('force')})`, `Mx (${fmt.l('moment')})`, `My (${fmt.l('moment')})`, 'Aum. Qa'],
    loadRows,
    { align: [...(multi ? ['l', 'l'] : ['l']), 'l', 'r', 'r', 'r', 'r', 'r', 'r'] as any, small: multi, caption: `Tabla. Cargas ${multi ? 'de cada columna' : 'de la columna'} en la cara superior del cabezal` },
  );

  // ------------------------------------------------------------------ 3
  d.h1('Capacidad geotécnica del pilote');
  const g = res.geo;
  if (g.mode === 'user') {
    d.p(`Se adoptan las capacidades admisibles suministradas por el estudio geotécnico: a compresión Qa = ${u('force', g.QaC, 0)} y a tracción Qta = ${u('force', g.QaT, 0)} por pilote.`);
  } else {
    d.h2('Método estático');
    d.eq(
      [
        'Qs = Σ fs · p · Δz   (p = perímetro, Δz = 0.25 m)',
        'Arcilla:  fs = α · su   (α por API: 0.5·(su/σ′v)^-0.5 si su/σ′v ≤ 1; 0.5·(su/σ′v)^-0.25 si > 1)',
        `Arena:  fs = K · σ′v · tan δ ≤ fs,máx   (δ = ${p.kind === 'concrete' ? '0.75 φ' : 'φ − 5°'}; σ′v limitada a la profundidad crítica 15·D)`,
        'Qb = qb · Ab   (arcilla: qb = 9·su; arena: qb = Nq·σ′v ≤ qb,máx)',
        'Qa = (Qs + Qb) / FS      Qta = η·Qs / FSt + Wpilote',
      ],
      'Ecuaciones',
    );
    d.table(
      ['Estrato', `z desde (${fmt.l('len')})`, `z hasta (${fmt.l('len')})`, `fs medio (${fmt.l('press')})`, `Qs (${fmt.l('force')})`, 'Criterio'],
      g.rows.map((r) => [r.layer, n('len', r.z0, 2), n('len', r.z1, 2), n('press', r.fs, 1), n('force', r.Qs, 0), r.note]),
      { align: ['l', 'r', 'r', 'r', 'r', 'l'], caption: 'Tabla. Fricción lateral por estrato' },
    );
    d.kv(
      [
        ['Perímetro p', u('len', g.perim, 3)],
        ['Área de punta Ab', `${f(g.Atip, 4)} m²`],
        ['Resistencia lateral Qs', u('force', g.Qs, 0)],
        ['Resistencia por punta Qb', `${u('force', g.Qb, 0)} (${g.qbNote})`],
        ['Capacidad última Qu', u('force', g.Qult, 0)],
        [`Qa = Qu / ${f(inp.geo.FS, 1)}`, u('force', g.QaC, 0)],
        [`Qta = ${f(inp.geo.etaT, 2)}·Qs / ${f(inp.geo.FSt, 1)} + W`, `${u('force', g.QaT, 0)} (W = ${u('force', g.Wpile, 0)})`],
      ],
      1,
    );
  }
  if (g.rock) {
    const rk = g.rock;
    d.h2('Socket en roca');
    d.eq(
      [
        `Fricción lateral (AASHTO 10.8.3.5.4b):  fs = C·pa·√(qu/pa)·ηm  ≤ fs,máx  y  ≤ 7.8·pa·√(f′c/pa)    (C = ${f(rk.C, 2)} ${rk.C > 0.6 ? 'socket rugoso, Horvath–Kenney' : 'socket liso, C reducido'};  pa = 101.3 kPa;  ηm = ${f(rk.etaM, 2)} por RQD = ${f(rk.rqd, 0)} %;  qu ≤ f′c)`,
        'Punta (Canadian Foundation Engineering Manual):  qb = 3·Ksp·d·qu·ηm ≤ 0.33·f′c (concreto) ó 0.5·Fy (acero)',
        'Ksp = (3 + s/D) / [10·√(1 + 300·δ/s)];   d = 1 + 0.4·Ls/D ≤ 3   (s = espaciamiento y δ = abertura de las juntas; válido para 0.05 ≤ s/D ≤ 2, δ/s ≤ 0.02, s > 0.3 m, δ < 5 mm, D > 0.3 m)',
        'Verificaciones: Ls ≥ 1·D;  roca continua bajo la punta ≥ 3·D;  esfuerzo de servicio R/Ag ≤ 0.33·f′c',
        `Qa = (Qs + ${f(rk.mob, 2)}·Qb) / FS   (la punta se moviliza parcialmente en servicio por compatibilidad de desplazamientos)`,
        'Asentamiento: w = δe + Q·Iρ/(Em·D),  Iρ = 0.45 (L/D ≥ 2) ó 0.60',
      ],
      'Ecuaciones',
    );
    d.kv(
      [
        ['Longitud del socket Ls', `${u('len', rk.Ls, 2)} (${f(rk.Ls / rk.D, 1)}·D)`],
        ['qu de la roca', `${f(rk.qu, 1)} MPa; RQD = ${f(rk.rqd, 0)} %${rk.quSide < rk.qu ? ` (en la fricción se usa f′c = ${f(rk.quSide, 1)} MPa)` : ''}`],
        ['Fricción lateral en el socket fs', `${u('press', rk.fs, 0)}${isFinite(rk.fsConc) ? ` (límite del concreto ${u('press', rk.fsConc, 0)})` : ''}`],
        ['Ksp / factor de profundidad d', `${f(rk.Ksp, 3)} / ${f(rk.dFac, 2)}  (s/D = ${f(rk.sD, 2)}, δ/s = ${f(rk.dS, 4)})`],
        ['Validez del método de punta', rk.cfemIssues.length ? `fuera de rango: ${rk.cfemIssues.join('; ')}` : 'dentro del rango de aplicación'],
        ['Roca continua bajo la punta', `${u('len', rk.below, 2)} (${f(rk.below / rk.D, 1)}·D; mínimo 3·D)`],
        ['qb calculado / límite del material', `${u('press', rk.qbRock, 0)} / ${u('press', rk.qbLimit, 0)}`],
        ['Punta movilizada en servicio', `${u('force', rk.QbEff, 0)} (${f(rk.mob * 100, 0)} % de Qb)`],
      ],
      1,
    );
  }
  if (res.Eg.applicable) {
    d.p(`Eficiencia de grupo (Converse–Labarre): Eg = ${f(res.Eg.Eg, 3)}${inp.geo.groupEff ? `; Qa del grupo = ${u('force', res.QaCeff, 0)} por pilote.` : ' (informativa, no aplicada a la capacidad).'}`);
  }

  // ------------------------------------------------------------------ 4
  d.h1('Reacciones en los pilotes');
  d.eq(
    [
      'Ptot = P + Wcabezal + Wrelleno   (Wrelleno = γ·(Df − h)·(Acabezal − Acolumnas))',
      'Ri = Ptot/n + a·(xi − x̄) + b·(yi − ȳ)',
      'Σ Ri (xi − x̄) = Qx − Ptot·x̄ ;  Σ Ri (yi − ȳ) = Qy − Ptot·ȳ',
      'Qx = P·xc + My + Vx·h + W·xW ;  Qy = P·yc + Mx + Vy·h + W·yW',
    ],
    'Método elástico del cabezal rígido',
  );
  d.h2('Combinaciones de servicio');
  d.table(
    ['Combinación', `Ptot (${fmt.l('force')})`, `R máx (${fmt.l('force')})`, `R mín (${fmt.l('force')})`, `Qa adm. (${fmt.l('force')})`, 'R máx / Qa'],
    res.service.map((s) => [s.combo.name, n('force', s.Ptot, 0), n('force', s.Rmax, 0), n('force', s.Rmin, 0), n('force', res.QaCeff * s.combo.qaFactor, 0), f(s.ratioC, 2)]),
    { align: ['l', 'r', 'r', 'r', 'r', 'r'], caption: 'Tabla. Reacciones de servicio' },
  );
  const gs = res.service.reduce<ComboRes | null>((a, b) => (!a || b.ratioC > a.ratioC ? b : a), null);
  if (gs) d.img(pilePlanSvg(inp, res, { W: 800, H: 560, theme: th, fmt, combo: gs, showDims: false }), `Figura 2. Reacciones de los pilotes — ${gs.combo.name} (azul = tracción).`);
  d.h2('Combinaciones últimas');
  d.table(
    ['Combinación', `Pu máx (${fmt.l('force')})`, `Pu mín (${fmt.l('force')})`, `Hu por pilote (${fmt.l('force')})`, `Mu cabeza (${fmt.l('moment')})`],
    res.ultimate.map((s) => [s.combo.name, n('force', s.Pu?.max ?? 0, 0), n('force', s.Pu?.min ?? 0, 0), n('force', s.Hpile, 1), n('moment', s.Mu ?? 0, 1)]),
    { align: ['l', 'r', 'r', 'r', 'r'], caption: 'Tabla. Reacciones últimas (incluye 1.2·W del cabezal en compresión y 0.9·W en tracción)' },
  );

  // ------------------------------------------------------------------ 5
  d.h1('Análisis lateral y diseño estructural del pilote');
  const sk = res.lateral.socket;
  if (res.lateral.model === 'socket' && sk) {
    d.h2('Comportamiento lateral con socket en roca (viga sobre resortes)');
    const rockL = inp.geo.layers.find((l) => l.kind === 'rock');
    d.eq(
      [
        'EI·y⁗ + k(z)·y = 0,  resuelta por elementos finitos de viga (Euler–Bernoulli) con resortes concentrados en los nudos',
        `Suelo: k = p·nh·z  (nh = ${f(p.nh, 0)} kN/m³);  roca: k = 0.65·(Em·D⁴/EI)^(1/12)·Em/(1 − ν²) = ${n('press', sk.kRock, 0)} ${fmt.l('press')} (ν = 0.25${rockL ? `, Em = ${n('press', rockL.Es, 0)} ${fmt.l('press')}` : ''})`,
        `Cabeza ${p.head === 'fixed' ? 'empotrada en el cabezal (giro nulo)' : 'libre'}${p.Lu > 0 ? `, tramo libre Lu = ${f(p.Lu, 2)} m` : ''}; punta libre`,
        'Resistencia lateral de la roca (Reese, 1997): pur = αr·qu·D·(1 + 1.4·xr/D) para xr ≤ 3D;  pur = 5.2·αr·qu·D para xr > 3D;  αr = 1 − (2/3)·RQD/100',
        'Empotramiento equivalente Ld: ménsula con la misma deflexión en la cabeza, y = H·(Lu + Ld)³ / (c·EI), c = 12 (cabeza empotrada) ó 3 (libre)',
      ],
      'Ecuaciones',
    );
    const wr = res.ultimate.filter((q) => q.H > 0 && q.latRock?.socket).reduce<ComboRes | null>((a, b) => (!a || b.latRock!.socket!.pRatio > a.latRock!.socket!.pRatio ? b : a), null);
    const wm = res.ultimate.filter((q) => q.H > 0).reduce<ComboRes | null>((a, b) => (!a || b.Mmax > a.Mmax ? b : a), null);
    d.kv(
      [
        ['Techo de la roca', `${u('len', sk.zRock, 2)} bajo el terreno`],
        ['Empotramiento equivalente Ld', u('len', res.lateral.Ld, 2)],
        ...(wm?.lat.socket ? [['Momento máximo (última)', `${u('moment', wm.lat.M, 1)} a ${u('len', wm.lat.socket.zM, 2)} (${wm.combo.name}); en el techo de la roca ${u('moment', wm.lat.socket.Mrock, 1)}`] as [string, string]] : []),
        ...(wm ? [['Cortante máximo en el fuste', u('force', wm.Vpile, 1)] as [string, string]] : []),
        ...(wr?.latRock?.socket ? [['Presión lateral sobre la roca', `p = ${f(wr.latRock.socket.p, 0)} kN/m ≤ pur = ${f(wr.latRock.socket.pur, 0)} kN/m a ${u('len', wr.latRock.socket.zP, 2)} → ${f(wr.latRock.socket.pRatio, 2)} (${wr.combo.name})`] as [string, string]] : []),
      ],
      1,
    );
    const ls = wm?.lat.socket;
    if (ls && ls.H > 0) {
      const zs = ls.prof.z;
      const sM = [{ name: 'Mu', xs: ls.prof.M.map((v) => +n('moment', v * ls.H, 2)), ys: zs, color: th.bad }];
      const sY = [{ name: 'y', xs: ls.prof.y.map((v) => v * ls.H * 1000), ys: zs, color: th.concreteStroke }];
      d.img(lineChart({ w: 640, h: 380, theme: th, series: sM, xLabel: `M (${fmt.l('moment')})`, yLabel: 'z bajo el terreno (m)', title: `Momento en el pilote — ${wm!.combo.name}`, invertY: true }), `Figura. Momento flector a lo largo del pilote con socket (techo de la roca a ${f(ls.zRock, 2)} m).`, 0.75);
      d.img(lineChart({ w: 640, h: 380, theme: th, series: sY, xLabel: 'y (mm)', yLabel: 'z bajo el terreno (m)', title: `Deflexión del pilote — ${wm!.combo.name}`, invertY: true }), 'Figura. Deflexión lateral a lo largo del pilote con socket (cargas últimas).', 0.75);
    }
  } else {
    d.h2('Comportamiento lateral (Matlock–Reese)');
    d.eq(
      [
        `T = (EI / nh)^(1/5) = (${f(res.props.EI, 0)} / ${f(p.nh, 0)})^0.2 = ${f(res.lateral.T, 2)} m`,
        `y = ${p.head === 'fixed' ? '0.93' : '2.435'}·H·T³ / EI${p.Lu > 0 ? ' + deformación del tramo libre' : ''}`,
        `M = ${p.head === 'fixed' ? '0.93·H·T (en la cabeza, empotrada)' : '0.77·H·T (máximo en el fuste)'}${p.Lu > 0 ? ' — con tramo libre: M = H·(Lu + 1.85·T)/2' : ''}`,
      ],
      'Ecuaciones',
    );
  }
  d.p(`Deflexión máxima de servicio: ${f(res.lateral.y * 1000, 2)} mm (${res.lateral.combo}); admisible ${f(p.yAllow * 1000, 1)} mm.`);
  if (p.kind === 'concrete') {
    d.h2('Pilote de concreto reforzado');
    d.eq(
      [
        `φPn,máx = ${p.spiral ? '0.75·0.85' : '0.65·0.80'}·[0.85·f′c·(Ag − Ast) + fy·Ast] = ${n('force', res.conc!.phiPnMax, 0)} ${fmt.l('force')}`,
        `φPt = 0.90·fy·Ast = ${n('force', -res.conc!.phiPt, 0)} ${fmt.l('force')} (tracción)`,
        `Interacción P–M (sección ${p.shape === 'circle' ? 'circular' : 'cuadrada'}, ${p.nBars} barras distribuidas en el perímetro): compatibilidad de deformaciones, εcu = 0.003, bloque de Whitney, φ variable según εt.`,
        `φVn = φ·[0.17·(1 + Nu/14Ag)·√f′c·bw·d + Av·fyt·d/s],  ${p.shape === 'circle' ? 'bw = D,  d = 0.8·D (sección circular)' : `bw = b = ${u('len', p.D, 3)},  d = b − recubrimiento − estribo − db/2 = ${u('len', concreteShearDepth(p), 3)}`}`,
      ],
      'Resistencias',
    );
    const cv = concreteCurve(p);
    const phiC = p.spiral ? 0.75 : 0.65;
    const xs = [0, ...cv.pts.map((q) => q.phi * q.Mn), 0];
    const ys = [res.conc!.phiPt, ...cv.pts.map((q) => Math.min(q.phi * q.Pn, phiC * cv.PnMax)), phiC * cv.PnMax];
    const dispF = (v: number) => fmt.n('force', v, 0);
    const dispM = (v: number) => fmt.n('moment', v, 0);
    const ser: Series[] = [{ name: 'φPn–φMn', xs: xs.map((v) => +dispM(v)), ys: ys.map((v) => +dispF(v)), color: th.concreteStroke }];
    // demandas: un punto (Pu, Mu) por cada extremo de la carga axial (Pu máx y Pu mín) de cada combinación última
    const pts = res.ultimate.flatMap((s) => (s.Pu ? (s.Pu.min < s.Pu.max - 1e-9 ? [s.Pu.max, s.Pu.min] : [s.Pu.max]).map((P) => ({ P, M: s.Mu ?? 0 })) : []));
    if (pts.length) ser.push({ name: 'Demandas (Pu, Mu)', xs: pts.map((q) => +dispM(q.M)), ys: pts.map((q) => +dispF(q.P)), color: th.bad, points: true });
    const crit = [res.worstC, res.worstT].filter((w): w is NonNullable<typeof w> => !!w);
    if (crit.length) ser.push({ name: 'Crítica', xs: crit.map((w) => +dispM(w.Mu)), ys: crit.map((w) => +dispF(w.Pu)), color: th.ink, points: true, r: 5.5, labels: crit.map((w) => `${w.res.combo.name} (${f(w.ratio, 2)})`) });
    d.img(lineChart({ w: 640, h: 360, theme: th, series: ser, xLabel: `φMn (${fmt.l('moment')})`, yLabel: `φPn (${fmt.l('force')})`, title: 'Diagrama de interacción del pilote' }), 'Figura 3. Diagrama de interacción φPn–φMn del pilote.', 0.8);
    if (res.worstC) d.p(`Condición crítica a compresión: ${res.worstC.res.combo.name}, Pu = ${n('force', res.worstC.Pu, 0)} ${fmt.l('force')}, Mu = ${n('moment', res.worstC.Mu, 1)} ${fmt.l('moment')}, φMn(Pu) = ${n('moment', res.worstC.phiMn, 1)} ${fmt.l('moment')} → relación ${f(res.worstC.ratio, 2)}.`);
    if (res.worstT) d.p(`Condición crítica a tracción: ${res.worstT.res.combo.name}, Pu = ${n('force', res.worstT.Pu, 0)} ${fmt.l('force')}, relación ${f(res.worstT.ratio, 2)}.`);
    if (res.shear) d.p(`Cortante: Vu = ${n('force', res.shear.Vu, 1)} ${fmt.l('force')} ≤ φVn = ${n('force', res.shear.phiVn, 0)} ${fmt.l('force')} con ${res.shear.text}.`);
  } else {
    const s = res.steel!;
    d.h2('Pilote de acero');
    d.eq(
      [
        `KL/r = ${f(s.KLr, 1)} ;  Fe = π²·E/(KL/r)² = ${s.Fe === Infinity ? '∞' : f(s.Fe, 0)} MPa`,
        'Fcr = 0.658^(Fy/Fe)·Fy  si KL/r ≤ 4.71·√(E/Fy);  Fcr = 0.877·Fe  en otro caso',
        `φPn = 0.90·Fcr·Ag = ${n('force', s.phiPn, 0)} ${fmt.l('force')} ;  φPt = 0.90·Fy·Ag = ${n('force', s.phiPt, 0)} ${fmt.l('force')}`,
        `φMn = 0.90·Fy·Z = ${n('moment', s.phiMn, 1)} ${fmt.l('moment')} (sección compacta: ${s.compact ? 'sí' : 'no'})`,
        'Interacción AISC H1-1:  Pr/Pc ≥ 0.2 → Pr/Pc + (8/9)·Mr/Mc ≤ 1;  Pr/Pc < 0.2 → Pr/(2Pc) + Mr/Mc ≤ 1',
      ],
      'Resistencias',
    );
    if (res.worstC) d.p(`Condición crítica a compresión: ${res.worstC.res.combo.name}, Pu = ${n('force', res.worstC.Pu, 0)} ${fmt.l('force')}, Mu = ${n('moment', res.worstC.Mu, 1)} ${fmt.l('moment')} → ${res.worstC.eq}: relación ${f(res.worstC.ratio, 2)}.`);
    if (res.worstT) d.p(`Condición crítica a tracción: ${res.worstT.res.combo.name}, Pu = ${n('force', res.worstT.Pu, 0)} ${fmt.l('force')} → relación ${f(res.worstT.ratio, 2)}.`);
  }

  d.h2('Revisión de pilotes en tracción');
  const tn = res.tension;
  if (!tn.any) d.p('Ningún pilote trabaja a tracción en las combinaciones analizadas (todas las reacciones son de compresión).');
  else {
    d.eq(
      [
        'Servicio:  T = −R mín ≤ Qta·(aumento) ;   Qta = η·Qs/FSt + Wpilote',
        p.kind === 'concrete' ? 'Última:  Tu = −(R_col + 0.9·R_peso cabezal) ≤ φTn = 0.90·fy·Ast' : 'Última:  Tu = −(R_col + 0.9·R_peso cabezal) ≤ φTn = 0.90·Fy·Ag',
        p.kind === 'concrete'
          ? 'Anclaje de las barras del pilote en el cabezal:  ld (tracción, ACI 25.4.2) ó ldh (gancho 90°, ACI 25.4.3) ≤ h − penetración − recubrimiento'
          : 'Pernos de transferencia (Ø19, Fu = 450 MPa):  φQn = 0.75·Asa·Fu;   n ≥ Tu / φQn',
        'Extracción del pilote a través del cabezal:  vu = Tu / (bo·d) ≤ φ·vc,  bo a d/2 del pilote (recortado por los bordes), d = h − penetración − recubrimiento',
        'Levantamiento del grupo (solo con carga neta de tracción):  T neta ≤ Qs,bloque/FSt + W suelo + W pilotes + W cabezal',
      ],
      'Ecuaciones',
    );
    d.table(
      ['Combinación de servicio', `T máx por pilote (${fmt.l('force')})`, `Qta adm. (${fmt.l('force')})`, 'Relación'],
      tn.service.map((r) => [r.name, n('force', r.T, 0), n('force', r.Qta, 0), f(r.ratio, 2)]),
      { align: ['l', 'r', 'r', 'r'], caption: 'Tabla. Tracción de servicio por pilote' },
    );
    d.kv(
      [
        ['Tracción última máxima Tu', `${u('force', tn.Tu, 0)} (${tn.TuCombo})`],
        ['Resistencia a tracción φTn', u('force', tn.phiTn, 0)],
        ['Relación Tu / φTn', f(tn.ratioTn, 2)],
        [p.kind === 'concrete' ? 'Anclaje de las barras' : 'Pernos de transferencia', tn.anchor.text],
      ],
      1,
    );
    if (tn.pull) d.p(`Extracción por punzonamiento (pilote ${tn.pull.pile}): bo = ${u('len', tn.pull.bo, 2)}, d = ${u('len', tn.pull.d, 3)}, vu = ${f(tn.pull.vu, 2)} MPa ≤ φvc = ${f(tn.pull.phivc, 2)} MPa → relación ${f(tn.pull.ratio, 2)}.`);
    if (tn.block) {
      d.table(
        ['Concepto', `Valor (${fmt.l('force')})`],
        [
          [`Tracción neta del grupo (${tn.block.combo})`, n('force', tn.block.Tgroup, 0)],
          [`Fricción en el bloque (perímetro ${f(tn.block.perim, 1)} m) / FSt`, n('force', tn.block.Qs / inp.geo.FSt, 0)],
          ['Peso efectivo del suelo del bloque', n('force', tn.block.Wsoil, 0)],
          ['Peso de los pilotes', n('force', tn.block.Wpiles, 0)],
          ['Peso del cabezal', n('force', tn.block.Wcap, 0)],
          ['Resistencia total', n('force', tn.block.resist, 0)],
          ['Relación', f(tn.block.ratio, 2)],
        ],
        { align: ['l', 'r'], caption: 'Tabla. Levantamiento del grupo en bloque' },
      );
    }
  }

  // ------------------------------------------------------------------ 6
  d.h1('Diseño del cabezal');
  d.h2('Diagramas de momento y cortante del cabezal');
  {
    const dgx = cabezalDiagram(inp, res, 'x'), dgy = cabezalDiagram(inp, res, 'y');
    d.p('El cabezal se trata como un sólido rígido cargado por la columna (hacia abajo) y por las reacciones de los pilotes (hacia arriba), calculadas con las cargas mayoradas de la columna sin el peso propio. Se dibuja la envolvente de todas las combinaciones últimas; el momento positivo (tracción inferior) se dibuja hacia abajo. Los momentos de diseño son los de las caras de la columna.', { align: 'justify' });
    d.table(
      ['Dirección', `Mu(+) máx. (${fmt.l('moment')})`, 'Combinación', `Mu(−) máx. (${fmt.l('moment')})`, `V máx. (+/−) (${fmt.l('force')})`],
      ([['X', dgx], ['Y', dgy]] as const).map(([a, dg]) => [a, n('moment', dg.Mpos.v, 1), dg.Mpos.combo, n('moment', dg.Mneg.v, 1), `${n('force', dg.Vpos.v, 0)} / ${n('force', dg.Vneg.v, 0)}`]),
      { align: ['l', 'r', 'l', 'r', 'r'], caption: 'Tabla. Valores extremos de los diagramas' },
    );
    d.img(pileDiagramSvg(inp, res, dgx, { kind: 'M', W: 800, H: 380, theme: th, fmt }), 'Figura. Diagrama de momento a lo largo de X (envolvente).');
    d.img(pileDiagramSvg(inp, res, dgy, { kind: 'M', W: 800, H: 380, theme: th, fmt }), 'Figura. Diagrama de momento a lo largo de Y (envolvente).');
    d.img(pileDiagramSvg(inp, res, dgx, { kind: 'V', W: 800, H: 340, theme: th, fmt }), 'Figura. Diagrama de cortante a lo largo de X (envolvente).');
    d.img(pileDiagramSvg(inp, res, dgy, { kind: 'V', W: 800, H: 340, theme: th, fmt }), 'Figura. Diagrama de cortante a lo largo de Y (envolvente).');
  }
  d.h2('Flexión');
  d.eq(
    [
      'Mu = Σ Ri · fi · (xi − x_cara)   (pilotes fuera de la cara de la columna; fi = fracción por ACI 318)',
      'Rn = Mu/(φ·b·d²) ;  ρ = (0.85f′c/fy)·(1 − √(1 − 2Rn/0.85f′c)) ;  As = ρ·b·d',
      `As,mín = ${f(0.0018 * 420 / cap.fy > 0.0014 ? 0.0018 * 420 / cap.fy : 0.0014, 5)}·b·h (retracción y temperatura) ;  s máx = mín(3h, 45 cm)`,
    ],
    'Ecuaciones',
  );
  const rows: string[][] = [];
  for (const [a, fl] of [['X', res.flexX], ['Y', res.flexY]] as const) {
    if (!fl) continue;
    rows.push([`Barras en ${a} (inferior)`, f(fl.d, 3), n('moment', fl.Mpos, 0), f(fl.AsReq, 1), f(fl.AsMin, 1), fl.det.text, f(fl.asProv, 1), f(fl.ratio, 2), fl.ok ? 'Cumple' : 'No cumple']);
    if (fl.top) rows.push([`Barras en ${a} (superior)`, f(fl.dTop, 3), n('moment', fl.top.Mu, 0), f(fl.top.AsReq, 1), f(fl.AsMin, 1), fl.top.det.text, f(fl.top.asProv, 1), f(fl.top.ratio, 2), fl.top.ok ? 'Cumple' : 'No cumple']);
  }
  d.table(['Refuerzo', 'd (m)', `Mu (${fmt.l('moment')})`, 'As req (cm²)', 'As mín (cm²)', 'Colocado', 'As prov (cm²)', 'Relación', 'Estado'], rows, { align: ['l', 'r', 'r', 'r', 'r', 'l', 'r', 'r', 'c'], small: true, caption: 'Tabla. Diseño por flexión del cabezal' });
  d.h2('Cortante en una dirección');
  d.eq(['Vu = Σ Ri · fi  (pilotes más allá de la sección a d de la cara)', inp.cap.code === 'ACI318_19' ? 'φVc = 0.75·min[0.66·λs·λ·ρw^(1/3)·√f′c ; 0.42·λ·√f′c]·bw·d  (ACI 318-19)' : 'φVc = 0.75·0.17·λ·√f′c·bw·d  (ACI 318-14)'], 'Ecuaciones');
  d.table(
    ['Dirección', 'bw (m)', 'd (m)', `Vu (${fmt.l('force')})`, `φVc (${fmt.l('force')})`, 'Relación', 'Estado'],
    ([['X', res.shearX], ['Y', res.shearY]] as const).filter((x) => x[1]).map(([a, s]) => [a, f(s!.bw, 2), f(s!.d, 3), n('force', s!.Vu, 0), n('force', s!.phiVc, 0), f(s!.ratio, 2), s!.ok ? 'Cumple' : 'No cumple']),
    { align: ['l', 'r', 'r', 'r', 'r', 'r', 'c'], caption: 'Tabla. Cortante en una dirección' },
  );
  d.h2('Punzonamiento');
  d.eq(['Columna: perímetro crítico a d/2;  Vu = Pu − Σ Ri·(1 − fi) (pilotes dentro del perímetro)', 'vu = Vu/(bo·d) ≤ φ·vc,  vc = mín[0.33λ√f′c ; 0.17(1 + 2/β)λ√f′c ; 0.083(αs·d/bo + 2)λ√f′c]', 'Pilote: perímetro a d/2 del pilote, recortado por los bordes del cabezal; Ru = reacción última del pilote.'], 'Ecuaciones');
  const pr: string[][] = [];
  for (const q of res.punches) pr.push([multi ? q.label.replace(/^la(s)? /, '').replace(/^./, (c) => c.toUpperCase()) : 'Columna', f(q.bo, 2), f(q.d, 3), n('force', q.Vu, 0), f(q.vu, 2), f(q.phivc, 2), f(q.ratio, 2), q.ok ? 'Cumple' : 'No cumple']);
  const wp = res.pilePunch.reduce<(typeof res.pilePunch)[number] | null>((a, b) => (!a || b.ratio > a.ratio ? b : a), null);
  if (wp) pr.push([`Pilote ${wp.i + 1} (crítico)`, f(wp.bo, 2), f(res.punch?.d ?? 0, 3), n('force', wp.Ru, 0), f(wp.vu, 2), f(wp.phivc, 2), f(wp.ratio, 2), wp.ok ? 'Cumple' : 'No cumple']);
  d.table(['Elemento', 'bo (m)', 'd (m)', `V (${fmt.l('force')})`, 'vu (MPa)', 'φvc (MPa)', 'Relación', 'Estado'], pr, { align: ['l', 'r', 'r', 'r', 'r', 'r', 'r', 'c'], caption: 'Tabla. Punzonamiento' });
  d.p('El efecto del momento no balanceado en el punzonamiento ya está incluido en las reacciones diferenciales de los pilotes que se usan para calcular Vu.', { small: true, italic: true });
  d.h2('Desarrollo del refuerzo');
  d.table(
    ['Dirección', 'ld recto (cm)', 'ldh gancho (cm)', 'Disponible (cm)', 'Resultado'],
    ([['X', res.flexX], ['Y', res.flexY]] as const).filter((x) => x[1]).map(([a, fl]) => [a, f(fl!.ld * 100, 0), f(fl!.ldh * 100, 0), f(fl!.la * 100, 0), fl!.devText]),
    { align: ['l', 'r', 'r', 'r', 'l'], caption: 'Tabla. Longitud de desarrollo desde la cara de la columna hasta el borde del cabezal' },
  );

  const stm = res.stm;
  if (stm) {
    d.h2('Método de puntales y tirantes (ACI 318-19, cap. 23)');
    d.p(
      res.deep
        ? `El cabezal es profundo (luz de cortante a/d = ${f(stm.aOverD, 2)} < 2): ACI 318 exige diseñarlo con puntales y tirantes; los chequeos de cortante como viga se muestran solo como referencia.`
        : `El cabezal no es profundo (a/d = ${f(stm.aOverD, 2)} ≥ 2); el modelo de puntales y tirantes se presenta como verificación complementaria.`,
      { align: 'justify' },
    );
    d.eq(
      [
        multi
          ? 'Modelo espacial: un nudo superior por columna y un nudo inferior por pilote; la reacción de cada pilote se reparte entre las columnas (Rik ≥ 0, Σk Rik = Ri, Σi Rik = Pk) con la mínima trayectoria de carga Σ Rik²·(lik² + z²) y el equilibrio de momentos de cada columna: Σi Rik·(xi − xk) = Myk + Vxk·h.'
          : 'Modelo espacial: un puntal desde el nodo de la columna hasta el nodo de cada pilote; tirantes horizontales a nivel del acero inferior.',
        ...(multi ? ['Si una columna no puede equilibrarse con Rik ≥ 0 (columna en el borde o fuera del grupo), la fuerza horizontal que queda en su nudo se lleva con cordones horizontales superiores entre columnas vecinas (tirante = acero superior; puntal = concreto a la profundidad del nudo).'] : []),
        'Brazo interno:  z = d − wt/2,   wt = profundidad del nodo superior (hidrostático): wt = lb · l / z   (lb = √(Acol·Rik/Pk),  l = distancia horizontal columna–pilote)',
        'Ángulo y fuerza del puntal:  θik = atan(z / lik),   Cik = Rik / sen θik',
        'Nudo de la columna en el punto de aplicación de su resultante:  xk + (Myk + Vxk·h)/Pk ,  yk + (Mxk + Vyk·h)/Pk   (limitado al contorno de la columna).',
        'Empuje en el nudo de cada pilote:  Hi = Σk Rik·(pi − nk)/z.  Tirantes inferiores entre pilotes vecinos (lados del contorno y pares de Gabriel): cada nudo de pilote en equilibrio, Σ Fe·ue + Hi = 0, con la mínima energía Σ Le·Fe².',
        'Capacidad del tirante con la parrilla ortogonal:  φTn = φ·fy·(asX·cos²θ + asY·sen²θ)·w,   w = mín(D + d ; distancia al pilote vecino);   φ = 0.75',
        'Resistencia del puntal:  φ·Fns = φ·fce·Acs,   fce = 0.85·βc·βs·f′c,   βc = 1.0,   βs = ' + f(stm.betaS, 2) + (res.stm && inp.cap.crackMesh ? ' (con armadura de control de fisuración ΣAs·senγ/(b·s) ≥ 0.003)' : ' (puntal en botella sin armadura de control)'),
        'Anchura del puntal en cada extremo:  ws = lb·senθ + wt·cosθ   (nodo CCC en la columna; nodo CCT/CTT en el pilote con wt = 2·recubrimiento al centroide del acero)',
        `Zonas nodales:  fcu = 0.85·βn·f′c;  βn = 1.0 (columna, CCC) y ${f(stm.betaNPile, 1)} (pilote, ${stm.betaNPile === 0.6 ? 'CTT: tirantes en dos direcciones' : 'CCT: tirante en una dirección'});  φ = 0.75`,
      ],
      'Planteamiento',
    );
    d.kv(
      [
        ['Combinación gobernante', stm.combo],
        ['Brazo interno z', u('len', stm.z, 3)],
        ['Profundidad del nodo superior wt', u('len', stm.ay, 3)],
        ['fce del puntal', u('stress', stm.fce, 1)],
        ['Límite nodal en la columna', u('stress', stm.nodeColLimit, 1)],
        ['Límite nodal en el pilote', u('stress', stm.nodePileLimit, 1)],
      ],
      2,
    );
    d.table(
      [multi ? 'Columna → pilote' : 'Pilote', `R (${fmt.l('force')})`, 'l (m)', 'θ (°)', `C (${fmt.l('force')})`, 'Acs col (m²)', 'Acs pilote (m²)', `φFns (${fmt.l('force')})`, 'Relación'],
      stm.struts.map((q) => [multi ? `${stm.cols[q.k].name} → P${q.i + 1}` : String(q.i + 1), n('force', q.R, 0), f(q.l, 2), f((q.theta * 180) / Math.PI, 1), n('force', q.C, 0), f(q.AcsCol, 3), f(q.AcsPile, 3), n('force', q.phiFns, 0), f(q.ratio, 2)]),
      { align: ['c', 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'r'], small: true, caption: 'Tabla. Puntales' },
    );
    const tr: string[][] = stm.ties.map((t) => [`P${t.a + 1} – P${t.b + 1}`, `${f(((((Math.atan2(t.uy, t.ux) * 180) / Math.PI) % 180) + 180) % 180, 0)}°`, t.F >= 0 ? 'Tracción' : 'Compresión', n('force', Math.abs(t.F), 0), f(t.width, 2), t.F >= 0 ? f(t.asProv, 1) : '—', n('force', t.cap, 0), f(t.ratio, 2)]);
    d.table(['Elemento', 'Dirección', 'Trabajo', `F (${fmt.l('force')})`, 'Ancho de banda (m)', 'As efectivo (cm²)', `Capacidad (${fmt.l('force')})`, 'Relación'], tr, { align: ['l', 'r', 'l', 'r', 'r', 'r', 'r', 'r'], small: true, caption: 'Tabla. Tirantes inferiores entre pilotes (As efectivo = parrilla inferior en la dirección del tirante, asX·cos²θ + asY·sen²θ, dentro del ancho de la banda)' });
    if (stm.topChords.length) {
      d.table(
        ['Cordón superior', 'Trabajo', `F (${fmt.l('force')})`, 'Ancho (m)', `Capacidad (${fmt.l('force')})`, 'Relación'],
        stm.topChords.map((t) => [`${stm.cols[t.a].name} – ${stm.cols[t.b].name}`, t.F > 0 ? 'Tirante (acero superior)' : 'Puntal', n('force', Math.abs(t.F), 0), f(t.width, 2), n('force', t.cap, 0), f(t.ratio, 2)]),
        { align: ['l', 'l', 'r', 'r', 'r', 'r'], small: true, caption: 'Tabla. Cordones horizontales superiores entre columnas' },
      );
    }
    d.img(pileStm3dSvg(inp, res, { W: 800, H: 580, theme: th, fmt }), 'Figura. Vista 3D del modelo de puntales (gris) y tirantes (rojo).', 0.95);
    d.img(pileStmElevationSvg(inp, res, { axis: 'x', W: 800, H: 470, theme: th, fmt }), 'Figura. Modelo de puntales y tirantes, proyección sobre el eje X.', 0.95);
    d.img(pileStmElevationSvg(inp, res, { axis: 'y', W: 800, H: 470, theme: th, fmt }), 'Figura. Modelo de puntales y tirantes, proyección sobre el eje Y.', 0.95);
    d.img(pileStmPlanSvg(inp, res, { W: 800, H: 560, theme: th, fmt }), 'Figura. Planta del modelo de puntales y tirantes.');
  }

  // ------------------------------------------------------------------ efectos del suelo
  d.h1('Efectos del suelo y del grupo');
  d.h2('Efecto de grupo en la carga lateral (p-múltiples)');
  d.p(`La fuerza horizontal se reparte entre los pilotes con el mismo desplazamiento (cabezal rígido). La resistencia lateral del suelo de cada pilote se reduce con el multiplicador p de Brown et al. (1988): fila delantera 0.8, segunda 0.4 y siguientes 0.3 para s = 3D; 1.0, 0.85 y 0.7 para s = 5D; sin reducción para s ≥ 8D. ${res.lateral.model === 'socket' ? 'Con socket en roca, el multiplicador p se aplica a todos los resortes y la rigidez lateral de cada pilote se obtiene del modelo de viga sobre resortes.' : 'Rigidez lateral ∝ (p·nh)^0.6.'}`, { align: 'justify' });
  const lat = res.ultimate.filter((q) => q.H > 0).reduce<ComboRes | null>((a, b) => (!a || b.Mmax > a.Mmax ? b : a), null);
  if (lat) {
    d.table(
      ['Pilote', 'Multiplicador p', `H (${fmt.l('force')})`],
      lat.pm.map((m, i) => [String(i + 1), f(m, 2), n('force', lat.Hi[i], 1)]),
      { align: ['c', 'r', 'r'], widths: [4, 6, 6], caption: `Tabla. Reparto lateral — ${lat.combo.name}: H total = ${n('force', lat.H, 1)} ${fmt.l('force')}, Mu máx = ${n('moment', lat.Mmax, 1)} ${fmt.l('moment')}` },
    );
  } else d.p('No hay cargas horizontales en las combinaciones últimas.');

  d.h2('Perfil geotécnico');
  d.img(pileProfileSvg(inp, res, { W: 640, H: 520, theme: th, fmt }), 'Figura. Perfil geotécnico con el pilote, plano neutro y estratos licuables.', 0.7);

  d.h2('Fricción negativa');
  if (res.geo.mode === 'static' && res.geo.Qneg > 1e-6) {
    d.eq(['Qneg = Σ fs · p · Δz   en los estratos marcados como «arrastre», desde la cabeza hasta el plano neutro (z_n = ' + f(inp.geo.neutralFrac, 2) + '·L)', 'Qa,dd = (Qs − Qneg + Qb) / FS      Condición:  R + Qneg ≤ Qa,dd', 'Estructural:  Pu + Qneg (carga axial máxima en el plano neutro)'], 'Ecuaciones');
    d.kv([['Fricción negativa Qneg', u('force', res.geo.Qneg, 0)], ['Capacidad bajo el plano neutro Qa,dd', u('force', res.geo.QaDD, 0)], ['Plano neutro', u('len', inp.geo.neutralFrac * inp.pile.L, 2) + ' bajo el cabezal']], 1);
  } else d.p('No se marcó ningún estrato con fricción negativa: no se considera arrastre.');

  d.h2('Licuación');
  if (res.liq.enabled && res.liq.rows.length) {
    d.eq(
      [
        'CSR = 0.65·(amax/g)·(σv/σ′v)·rd      rd = 1 − 0.00765·z (z ≤ 9.15 m);  1.174 − 0.0267·z (9.15 < z ≤ 23 m)',
        '(N1)60cs = α + β·(N1)60   (α, β según contenido de finos FC);   CRR7.5 = 1/(34−N) + N/135 + 50/(10N+45)² − 1/200',
        'MSF = 10^2.24 / Mw^2.56;      FS = CRR7.5·MSF / CSR;   licúa si FS < ' + f(inp.geo.fsLiq, 2),
        'Asentamiento del terreno: Σ εv·Δz con εv(N1cs) de Ishihara–Yoshimine en franjas con FS < 1',
      ],
      'Procedimiento simplificado (Seed–Idriss; Youd et al. 2001)',
    );
    d.table(
      ['Estrato (franja crítica)', 'z (m)', 'σv (kPa)', 'σ′v (kPa)', 'rd', 'CSR', '(N1)60cs', 'CRR·MSF', 'FS', 'Resultado'],
      res.liq.rows.map((r) => [r.name, f(r.zGround, 1), f(r.sv, 0), f(r.svEff, 0), f(r.rd, 2), f(r.CSR, 3), f(r.N1cs, 1), f(r.CRR * r.MSF, 3), f(r.FS, 2), r.liquefies ? 'Licúa' : 'No licúa'],
      ),
      { align: ['l', 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'c'], small: true, caption: `Tabla. amax = ${f(inp.geo.amax, 2)} g, Mw = ${f(inp.geo.Mw, 1)}, nivel freático a ${f(inp.geo.gwt, 1)} m` },
    );
    d.p(`Espesor licuable: ${f(res.liq.Lliq, 1)} m. Asentamiento del terreno por licuación ≈ ${f(res.liq.settlement * 1000, 0)} mm. En los estratos que licúan la fricción lateral se reduce a ${f(inp.geo.liqResid * 100, 0)} % y se supone sin apoyo lateral para el pandeo y la flexión del pilote.`);
    d.img(liquefactionChartSvg(res, { W: 620, H: 420, theme: th }), 'Figura. Factor de seguridad frente a la licuación con la profundidad.', 0.75);
  } else d.p('No se evaluó la licuación (desactivada o sin estratos susceptibles).');

  d.h2('Asentamiento');
  if (res.settle) {
    const st = res.settle;
    d.eq(
      [
        'Pilote individual (Vesic):  δ = δe + δp + δs;   δe = (Qp + ξ·Qs)·L/(Ap·Ep),  ξ = 0.5;   δp = Cp·Qp/(D·qb);   δs = Cs·Qs/(L·qb),  Cs = (0.93 + 0.16·√(L/D))·Cp',
        'Grupo: zapata equivalente a la profundidad zr = L·(1 − Qs/(3·Qu)) con distribución 2V:1H;   Δσ = Q / ((B′ + z)(L′ + z))',
        'Estratos con Cc:  ΔH = Cc·H/(1 + e0)·log[(σ′v + Δσ)/σ′v];   resto:  ΔH = Δσ·H/Es',
      ],
      'Ecuaciones',
    );
    d.kv(
      [
        ['Carga sostenida del grupo Q', u('force', st.group.Q, 0)],
        ['Pilote: acortamiento / punta / fuste', `${f(st.pile.de * 1000, 1)} / ${f(st.pile.dp * 1000, 1)} / ${f(st.pile.ds * 1000, 1)} mm`],
        ['Pilote individual', `${f(st.pile.total * 1000, 1)} mm`],
        ['Zapata equivalente', `${f(st.group.Beq, 2)} × ${f(st.group.Leq, 2)} m a ${f(st.group.zRaft, 1)} m`],
        ['Asentamiento del grupo', `${f(st.group.total * 1000, 1)} mm`],
        ['Admisible', `${f(inp.geo.sAllow * 1000, 0)} mm`],
      ],
      2,
    );
    d.img(settlementChartSvg(res, { W: 620, H: 420, theme: th, fmt }), 'Figura. Asentamiento acumulado del grupo con la profundidad.', 0.75);
  } else d.p('No se calculó el asentamiento (faltan estratos).');

  // ------------------------------------------------------------------ 7
  d.h1('Cuadro de armado y planos');
  const arm: string[][] = [];
  if (res.flexX) arm.push(['Cabezal — inferior en X', res.flexX.det.text, f(res.flexX.asProv, 1)]);
  if (res.flexY) arm.push(['Cabezal — inferior en Y', res.flexY.det.text, f(res.flexY.asProv, 1)]);
  if (res.flexX?.top) arm.push(['Cabezal — superior en X', res.flexX.top.det.text, f(res.flexX.top.asProv, 1)]);
  if (res.flexY?.top) arm.push(['Cabezal — superior en Y', res.flexY.top.det.text, f(res.flexY.top.asProv, 1)]);
  if (p.kind === 'concrete') {
    arm.push(['Pilote — longitudinal', `${p.nBars} ${p.bar}`, f(res.conc!.ratio.Ast, 1)], ['Pilote — transversal', `${p.tieBar} @ ${f(p.tieS * 100, 0)} cm (${p.spiral ? 'espiral' : 'estribos'})`, '—']);
  } else arm.push(['Pilote', res.props.label, f(res.props.A * 1e4, 1)]);
  if (cap.crackMesh) arm.push(['Cabezal — control de fisuración (STM)', 'Malla en caras laterales: ΣAs·senγ/(b·s) ≥ 0.003', '—']);
  d.table(['Elemento', 'Armado', 'As (cm²) / cm² por m'], arm, { align: ['l', 'l', 'r'], caption: 'Tabla. Cuadro de armado' });
  d.img(pileRebarPlanSvg(inp, res, { W: 800, H: 560, theme: th, fmt }), 'Figura. Planta de armado inferior del cabezal.');
  if (cap.topSteel) d.img(pileRebarPlanSvg(inp, res, { W: 800, H: 560, theme: th, fmt, layer: 'top' }), 'Figura. Planta de armado superior del cabezal.');
  d.img(pileSectionSvg(inp, res, { W: 800, H: 520, theme: th, fmt }), 'Figura. Sección del cabezal y pilotes.', 0.92);
  d.kv([['Volumen de concreto del cabezal', `${f(res.concreteVolume, 2)} m³`], ['Longitud total de pilotes', `${f(res.pileLength, 1)} m`]], 1);

  d.h1('Resumen de verificaciones');
  d.status(res.checks.map((c) => ({ name: c.name, detail: c.detail, ratio: c.ratio, ok: c.ok, advisory: c.advisory })));
  d.p(res.ok ? 'CONCLUSIÓN: el grupo de pilotes y el cabezal cumplen todas las verificaciones realizadas.' : 'CONCLUSIÓN: alguna verificación NO se cumple; modifique el número de pilotes, la sección, la longitud o el armado.', { bold: true });
  if (res.warnings.length) {
    d.h2('Advertencias');
    d.bullets(res.warnings);
  }
  d.h2('Limitaciones');
  d.bullets([
    'La capacidad geotécnica es una estimación estática con parámetros ingresados; debe contrastarse con el estudio geotécnico y, de ser posible, con pruebas de carga.',
    'El modelo de puntales y tirantes es espacial simplificado (un puntal por pilote, tirantes ortogonales); en geometrías muy irregulares conviene un modelo detallado.',
    'El asentamiento del grupo usa la zapata equivalente y parámetros de deformabilidad ingresados; es una estimación, no un análisis suelo–estructura.',
    'La licuación se evalúa con el procedimiento simplificado de (N1)60; no incluye desplazamientos laterales (lateral spreading) ni cargas cinemáticas sobre los pilotes.',
  ]);
}

export function buildPileReport(inp: PileInput, res: PileResults, fmt: Fmt, info: ProjectInfo): ReportDoc {
  const d = new DocBuilder();
  pileBlocks(inp, res, fmt, d);
  return { title: `Diseño de pilotes y cabezal ${inp.name}`, subtitle: 'Cimentación profunda — ACI 318 / AISC 360', info, blocks: d.blocks, footer: `TerraStruct · ${inp.name}` };
}
