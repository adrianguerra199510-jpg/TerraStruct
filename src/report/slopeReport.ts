import { SlopeInput, SlopeResults, SLOPE_METHODS, mAlpha, GAMMA_W, surfaceLabel } from '../core/slope';
import { Fmt } from '../core/units';
import { ProjectInfo } from '../state';
import { DocBuilder, ReportDoc } from './model';
import { LIGHT } from '../draw/svg';
import { slopeSectionSvg } from '../draw/slopeDraw';

export function slopeBlocks(inp: SlopeInput, res: SlopeResults, fmt: Fmt, d: DocBuilder) {
  const u = fmt.u;
  const n = fmt.n;
  const f = fmt.d;
  const th = LIGHT;
  const mLabel = SLOPE_METHODS.find((m) => m.id === inp.search.method)?.short ?? inp.search.method;
  const deg = (r: number) => (r * 180) / Math.PI;

  // ------------------------------------------------------------------ 1
  d.h1('Generalidades');
  d.h2('Objeto y alcance');
  d.p(
    `Esta memoria presenta el análisis de estabilidad del talud «${inp.name}» por equilibrio límite, con superficies de falla ${inp.search.shape === 'noncircular' ? 'circulares y no circulares (poligonales)' : 'circulares'} y el método de las dovelas. Para cada caso de carga se busca la superficie de menor factor de seguridad con el método de ${mLabel} y, sobre ella, se calculan además los factores de seguridad de Fellenius, Bishop simplificado, Janbu simplificado y Spencer. El factor de seguridad se compara con el mínimo exigido en cada caso.`,
    { align: 'justify' },
  );
  d.h2('Normas y referencias');
  d.bullets([
    'Duncan, J. M., Wright, S. G. y Brandon, T. L. (2014). Soil Strength and Slope Stability, 2.ª ed. Wiley.',
    'USACE EM 1110-2-1902 (2003). Slope Stability. Factores de seguridad mínimos de referencia: 1.5 a largo plazo con flujo establecido, 1.3 al final de la construcción.',
    'Bishop, A. W. (1955). The use of the slip circle in the stability analysis of slopes. Géotechnique 5(1).',
    'Janbu, N. (1973). Slope stability computations. Embankment-Dam Engineering, Casagrande Volume.',
    'Spencer, E. (1967). A method of analysis of the stability of embankments assuming parallel inter-slice forces. Géotechnique 17(1).',
    'Análisis sísmico pseudoestático (Terzaghi, 1950; Kramer, 1996): fuerzas kh·W y kv·W aplicadas en el centro de gravedad de cada dovela.',
  ]);
  d.h2('Hipótesis de cálculo');
  d.bullets([
    'Problema plano (deformación plana), por metro de ancho del talud. Suelo rígido-plástico con criterio de Mohr–Coulomb τ = c′ + (σ − u)·tanφ′; con φ = 0, c es la resistencia no drenada su.',
    inp.search.shape === 'noncircular'
      ? 'Superficies de falla circulares y poligonales. Las poligonales deben ser cinemáticamente admisibles: la inclinación de la base no aumenta de la entrada a la salida. La masa deslizante se divide en dovelas verticales (con un borde en cada vértice); las propiedades de la base son las del estrato en el centro de la base.'
      : 'Superficies de falla circulares. La masa deslizante se divide en dovelas verticales de igual ancho; las propiedades de la base son las del estrato en el centro de la base.',
    'El factor de seguridad es el mismo en toda la superficie: F = resistencia al corte disponible / resistencia movilizada.',
    'La presión de poros en la base es u = γw·hw, con hw la altura vertical del nivel freático (línea piezométrica) sobre el centro de la base. Bajo el nivel freático se usa γsat; sobre él, γ. El agua libre sobre la superficie se considera como carga vertical.',
    'Las sobrecargas son verticales y uniformes sobre la superficie. En los casos sísmicos, kh·W actúa horizontalmente hacia el pie del talud en el centro de gravedad de cada dovela y kv·W verticalmente (positivo hacia arriba).',
    'La superficie no puede penetrar los estratos marcados como impenetrables. Se descartan las superficies con masa deslizante de profundidad menor que la mínima indicada.',
  ]);
  d.h2('Convención de signos y unidades');
  d.p(`Unidades: ${fmt.sys === 'SI' ? 'kN, m, kPa, kN/m³' : 'tonf, m, tonf/m², tonf/m³'}; fuerzas por metro de ancho. x horizontal, y = cota. α es la inclinación de la base de la dovela respecto de la horizontal, positiva en las dovelas del lado de la cresta (donde la base desciende en el sentido del movimiento). γw = ${f(GAMMA_W, 2)} kN/m³.`);

  // ------------------------------------------------------------------ 2
  d.h1('Datos de entrada');
  d.h2('Geometría del terreno');
  d.table(['Punto', `x (${fmt.l('len')})`, `y (${fmt.l('len')})`], inp.surface.map((q, i) => [String(i + 1), n('len', q.x, 2), n('len', q.y, 2)]), { align: ['c', 'r', 'r'], widths: [4, 8, 8], caption: 'Tabla. Puntos de la superficie del terreno' });
  d.h2('Estratos');
  d.table(
    ['Estrato', `γ (${fmt.l('uw')})`, `γsat (${fmt.l('uw')})`, `c′ (${fmt.l('press')})`, 'φ′ (°)', 'Contorno inferior'],
    inp.layers.map((l, k) => [l.name + (l.bedrock ? ' (impenetrable)' : ''), n('uw', l.gamma, 1), n('uw', l.gammaSat, 1), n('press', l.c, 1), f(l.phi, 1), k < inp.layers.length - 1 ? l.bottom.map((q) => `(${f(q.x, 1)}; ${f(q.y, 1)})`).join(' ') : 'se prolonga hacia abajo']),
    { align: ['l', 'r', 'r', 'r', 'r', 'l'], small: true, caption: 'Tabla. Propiedades de los estratos (de arriba hacia abajo)' },
  );
  d.h2('Nivel freático y sobrecargas');
  if (inp.water.on && inp.water.pts.length) d.p(`Línea piezométrica: ${inp.water.pts.map((q) => `(${f(q.x, 2)}; ${f(q.y, 2)})`).join(', ')} m.`);
  else d.p('No se considera nivel freático (suelo sin presión de poros).');
  if (inp.loads.length) d.table(['Sobrecarga', `x1 (${fmt.l('len')})`, `x2 (${fmt.l('len')})`, `q (${fmt.l('press')})`], inp.loads.map((q, i) => [String(i + 1), n('len', q.x1, 2), n('len', q.x2, 2), n('press', q.q, 1)]), { align: ['c', 'r', 'r', 'r'], caption: 'Tabla. Sobrecargas verticales' });
  else d.p('Sin sobrecargas en la superficie.');
  d.h2('Casos de carga');
  d.table(
    ['Caso', 'kh', 'kv', 'Nivel freático', 'FS mínimo'],
    inp.cases.map((c) => [c.name, f(c.kh, 3), f(c.kv, 3), c.water && inp.water.on ? 'Sí' : 'No', f(c.FSmin, 2)]),
    { align: ['l', 'r', 'r', 'c', 'r'], caption: 'Tabla. Casos de carga analizados' },
  );
  d.h2('Parámetros de la búsqueda');
  d.kv(
    [
      ['Método de búsqueda', mLabel],
      ['Forma de las superficies', inp.search.shape === 'noncircular' ? `no circulares: círculos críticos convertidos en poligonales de ${inp.search.nVertices} tramos${inp.search.block ? ' y superficies de bloque por los contactos entre estratos' : ''}, optimizados vértice a vértice` : 'circulares'],
      ['Malla', `${inp.search.nEntry} entradas × ${inp.search.nExit} salidas × ${inp.search.nRadius} radios${inp.search.refine ? ', afinada con búsqueda local' : ''}`],
      ['Zona de entrada', inp.search.auto ? 'toda la superficie' : `x = ${f(inp.search.entry.x1, 2)} a ${f(inp.search.entry.x2, 2)} m`],
      ['Zona de salida', inp.search.auto ? 'toda la superficie' : `x = ${f(inp.search.exit.x1, 2)} a ${f(inp.search.exit.x2, 2)} m`],
      ['Dovelas por superficie', String(inp.search.nSlices)],
      ['Profundidad mínima de la masa', u('len', inp.search.minDepth, 2)],
    ],
    2,
  );
  d.img(slopeSectionSvg(inp, res, { W: 860, H: 500, theme: th, fmt, caseIdx: 0, showSurfaces: false, showSlices: false, showCritical: false, title: `Sección del talud ${inp.name}` }), 'Figura 1. Sección del talud: estratos, nivel freático y sobrecargas.');

  // ------------------------------------------------------------------ 3
  d.h1('Método de cálculo');
  d.eq(
    [
      'Dovela i: ancho b, base de longitud l = b/cosα, peso W (γ o γsat por estrato), carga vertical Q, u en la base; Wv = W·(1 − kv) + Q;  H = kh·W.',
      'Fellenius:  F = Σ[c′·l + N′·tanφ′] / Σ[Wv·senα + H·(yc − yg)/R],   N′ = Wv·cosα − H·senα − u·l ≥ 0',
      'Bishop simplificado:  F = Σ{[c′·b + (Wv − u·b)·tanφ′] / mα} / Σ[Wv·senα + H·(yc − yg)/R],   mα = cosα + senα·tanφ′/F  (iterativo)',
      'Janbu simplificado:  F0 = Σ{[c′·b + (Wv − u·b)·tanφ′] / (cosα·mα)} / Σ[Wv·tanα + H];   F = f0·F0,  f0 = 1 + b1·[d/L − 1.4·(d/L)²]  (b1 = 0.69 c, 0.31 φ, 0.50 c-φ)',
      'Spencer: Qi = [c′·l + (Wv·cosα − H·senα − u·l)·tanφ′ − F·(Wv·senα + H·cosα)] / [F·cos(α+θ) + tanφ′·sen(α+θ)]',
      'Spencer: fuerzas ΣQi = 0;  momentos R·ΣQi·cos(α+θ) + ΣH·(yg − yb) = 0;  se busca θ (constante) que da el mismo F en ambas ecuaciones.',
    ],
    'Ecuaciones',
  );
  if (inp.search.shape === 'noncircular' || res.cases.some((c) => c.critical?.kind === 'poly' || c.manual?.kind === 'poly')) {
    d.eq(
      [
        'Momentos respecto de un punto O (xo, yo):  F = Σ[(c′·l + N′·tanφ′)·a] / Σ[τW + τH + τN]',
        'a = −[(x − xo)·senα + (yb − yo)·cosα];  τW = −(x − xo)·Wv;  τH = −(yg − yo)·H;  τN = (x − xo)·N·cosα − (yb − yo)·N·senα;  N = N′ + u·l',
        'Bishop generalizado:  N = [Wv − (c′·l − u·l·tanφ′)·senα/F] / mα;   Fellenius generalizado:  N′ = Wv·cosα − H·senα − u·l ≥ 0',
        'Spencer en superficie cualquiera: momentos ΣQi·[(x − xo)·senθ − (yb − yo)·cosθ] + ΣH·(yg − yb) = 0 (con ΣQi = 0 el resultado no depende de O)',
      ],
      'Superficies no circulares',
    );
    d.p('En las superficies no circulares O es el centro del círculo que pasa por la entrada, el punto más profundo y la salida. Bishop y Fellenius satisfacen solo el equilibrio de momentos respecto de ese punto, por lo que su resultado depende de él; Spencer satisface fuerzas y momentos y es el método de referencia para estas superficies. En un círculo con O en su centro, a = R y τN = 0, y las expresiones coinciden con las anteriores.', { align: 'justify' });
  }
  d.p('xc, yc y R son el centro y el radio del círculo; yg es la cota del centro de gravedad de la dovela y yb la del centro de su base; d es la profundidad máxima de la superficie bajo la cuerda entrada–salida de longitud L. Fellenius y Bishop satisfacen el equilibrio de momentos respecto del centro del círculo; Janbu, el de fuerzas horizontales; Spencer, ambos.', { align: 'justify' });

  // ------------------------------------------------------------------ 4
  d.h1('Resultados');
  res.cases.forEach((cr, k) => {
    d.h2(`Caso ${cr.case.name}`);
    const c = cr.critical;
    if (!c) {
      d.p('No se encontró ninguna superficie de falla válida para este caso.');
      return;
    }
    d.kv(
      [
        ...(c.circle
          ? ([['Centro del círculo crítico', `(${n('len', c.circle.xc, 2)}; ${n('len', c.circle.yc, 2)}) ${fmt.l('len')}`], ['Radio R', u('len', c.circle.R, 2)]] as [string, string][])
          : ([['Superficie crítica', `no circular, ${c.pts.length} vértices`], ['Eje de giro O (Bishop / Fellenius)', `(${n('len', c.pivot.x, 2)}; ${n('len', c.pivot.y, 2)}) ${fmt.l('len')}`]] as [string, string][])),
        ['Entrada / salida', `x = ${n('len', c.xEntry, 2)} / ${n('len', c.xExit, 2)} ${fmt.l('len')}`],
        ['Peso de la masa deslizante', u('lforce', c.Wtot, 0)],
        ['Profundidad máxima', u('len', c.maxDepth, 2)],
        ['Superficies evaluadas / válidas', `${cr.nTrials} / ${cr.nValid}`],
      ],
      2,
    );
    const fs = c.fs;
    d.table(
      ['Método', 'Equilibrio', 'F', 'Observación'],
      [
        ['Fellenius (ordinario)', 'Momentos', f(fs.fellenius, 3), '—'],
        ['Bishop simplificado', 'Momentos', f(fs.bishop, 3), '—'],
        ['Janbu simplificado', 'Fuerzas', f(fs.janbu, 3), `F0 = ${f(fs.janbu0, 3)}, f0 = ${f(fs.f0, 3)}`],
        ['Spencer', 'Fuerzas y momentos', fs.spencer !== null ? f(fs.spencer, 3) : '—', fs.theta !== null ? `θ = ${f(deg(fs.theta), 1)}°` : 'sin solución con θ constante'],
      ],
      { align: ['l', 'l', 'r', 'l'], caption: `Tabla. Factores de seguridad en la superficie crítica (búsqueda con ${mLabel})` },
    );
    d.img(slopeSectionSvg(inp, res, { W: 860, H: 520, theme: th, fmt, caseIdx: k }), `Figura. ${cr.case.name}: superficies evaluadas (colores según su FS) y superficie crítica con sus dovelas.`);
    // dovelas (Bishop)
    const Fb = fs.bishop;
    const ld = { kh: cr.case.kh, kv: cr.case.kv };
    let sNum = 0, sDen = 0;
    if (!c.circle) {
      d.table(['Vértice', `x (${fmt.l('len')})`, `y (${fmt.l('len')})`], c.pts.map((q, i) => [String(i + 1), n('len', q.x, 2), n('len', q.y, 2)]), { align: ['c', 'r', 'r'], widths: [4, 8, 8], caption: 'Tabla. Vértices de la superficie crítica no circular' });
    }
    // en el modelo interno la masa desliza hacia +x; con el talud reflejado se vuelven a reflejar las abscisas
    const sx = res.mirrored ? -1 : 1;
    const O = { x: sx * c.pivot.x, y: c.pivot.y };
    const rows = c.slices.map((s, i) => {
      const wv = s.W * (1 - ld.kv) + s.Q;
      const m = mAlpha(s, Fb);
      let num: number, den: number;
      if (c.circle) {
        num = (s.c * s.b + Math.max(wv - s.u * s.b, 0) * Math.tan(s.phi)) / m;
        den = wv * Math.sin(s.alpha) + (ld.kh * s.W * (c.circle.yc - s.yg)) / c.circle.R;
      } else {
        const ca = Math.cos(s.alpha), sa = Math.sin(s.alpha), tp = Math.tan(s.phi), U = s.u * s.l, H = ld.kh * s.W;
        const dx = sx * s.x - O.x, dy = s.yb - O.y, a = -(dx * sa + dy * ca);
        const N = (wv - ((s.c * s.l - U * tp) * sa) / Fb) / m;
        num = (s.c * s.l + Math.max(N - U, 0) * tp) * a;
        den = -dx * wv - (s.yg - O.y) * H + dx * N * ca - dy * N * sa;
      }
      sNum += num;
      sDen += den;
      return [String(i + 1), n('len', s.x, 2), n('len', s.ys - s.yb, 2), f(deg(s.alpha), 1), n('lforce', s.W, 1), n('lforce', s.Q, 1), n('press', s.u, 1), n('press', s.c, 1), f(deg(s.phi), 1), f(m, 3), n('lforce', num, 1), n('lforce', den, 1)];
    });
    rows.push(['Σ', '', '', '', n('lforce', c.slices.reduce((a, s) => a + s.W, 0), 1), n('lforce', c.slices.reduce((a, s) => a + s.Q, 0), 1), '', '', '', '', n('lforce', sNum, 1), n('lforce', sDen, 1)]);
    d.table(
      ['#', `x (${fmt.l('len')})`, `h (${fmt.l('len')})`, 'α (°)', `W (${fmt.l('lforce')})`, `Q (${fmt.l('lforce')})`, `u (${fmt.l('press')})`, `c′ (${fmt.l('press')})`, 'φ′ (°)', 'mα', 'Resist.', 'Motor'],
      rows,
      { align: ['c', 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'r'], small: true, boldLast: true, caption: c.circle ? `Tabla. Dovelas de la superficie crítica, ancho b = ${n('len', c.slices[0]?.b ?? 0, 3)} ${fmt.l('len')} (Bishop: Resist. = [c′·b + (Wv − u·b)·tanφ′]/mα; Motor = Wv·senα + H·(yc − yg)/R)` : `Tabla. Dovelas de la superficie crítica no circular (Bishop generalizado respecto de O: Resist. = (c′·l + N′·tanφ′)·a en kN·m/m; Motor = τW + τH + τN)` },
    );
    d.p(`Bishop: F = ΣResist. / ΣMotor = ${f(sNum, 1)} / ${f(sDen, 1)} = ${f(sNum / sDen, 3)}${cr.case.FSmin ? ` ${sNum / sDen >= cr.case.FSmin ? '≥' : '<'} FS mínimo ${f(cr.case.FSmin, 2)}` : ''}.`);
    if (cr.manual) {
      d.p(`Superficie definida por el usuario: ${surfaceLabel(cr.manual)} → F = ${f(cr.manual.F, 3)} (${mLabel}); Fellenius ${f(cr.manual.fs.fellenius, 3)}, Bishop ${f(cr.manual.fs.bishop, 3)}, Janbu ${f(cr.manual.fs.janbu, 3)}${cr.manual.fs.spencer !== null ? `, Spencer ${f(cr.manual.fs.spencer, 3)}` : ''}.`);
    }
  });

  // ------------------------------------------------------------------ 5
  d.h1('Resumen de verificaciones');
  d.status(res.checks.map((c) => ({ name: c.name, detail: c.detail, ratio: c.ratio, ok: c.ok, advisory: c.advisory })));
  d.p(res.ok ? 'CONCLUSIÓN: el talud cumple el factor de seguridad mínimo en todos los casos analizados.' : 'CONCLUSIÓN: el factor de seguridad NO cumple en algún caso; se requiere modificar la geometría (tender el talud, bermas), drenar o reforzar.', { bold: true });
  if (res.warnings.length) {
    d.h2('Advertencias');
    d.bullets(res.warnings);
  }
  d.h2('Limitaciones');
  d.bullets([
    inp.search.shape === 'noncircular'
      ? 'Las superficies no circulares se obtienen optimizando poligonales desde los círculos críticos y desde bloques por los contactos entre estratos; un estrato débil muy delgado que no coincida con un contacto definido puede requerir una superficie del usuario.'
      : 'Solo se analizan superficies circulares; en suelos con estratos débiles delgados o contactos inclinados pueden ser más críticas superficies no circulares o de bloque (active «superficies no circulares»).',
    'La búsqueda es por malla y afinamiento local: no garantiza el mínimo global. Revise que la superficie crítica no quede en los bordes de la zona de búsqueda ni del modelo.',
    'El análisis pseudoestático no estima desplazamientos; para taludes críticos ante sismo conviene un análisis de desplazamientos (Newmark) o dinámico.',
    'No se incluyen refuerzos (anclajes, clavos, geosintéticos), grietas de tracción ni presiones de poros por flujo no hidrostático distintas de la línea piezométrica.',
    'Los parámetros de resistencia deben provenir del estudio geotécnico, con la condición drenada o no drenada que corresponda a cada caso.',
  ]);
}

export function buildSlopeReport(inp: SlopeInput, res: SlopeResults, fmt: Fmt, info: ProjectInfo): ReportDoc {
  const d = new DocBuilder();
  slopeBlocks(inp, res, fmt, d);
  return { title: `Estabilidad del talud ${inp.name}`, subtitle: 'Equilibrio límite — Bishop, Janbu, Spencer', info, blocks: d.blocks, footer: `TerraStruct · ${inp.name}` };
}
