import React, { useEffect, useState } from 'react';
import { Settings2, Mountain, Layers, Droplets, ArrowDownToLine, Activity, Search, Eye, ListChecks, FileText, Table2, Plus, Trash2, CheckCircle2, XCircle, ArrowUp, ArrowDown, Crosshair } from 'lucide-react';
import { SlopeInput, SlopeLayer, SlopeResults, analyzeSlope, SLOPE_METHODS, SlopeMethod, SlopeShape, defaultSlopeCases, mAlpha } from '../core/slope';
import { Pt } from '../core/geometry';
import { Acc, Alert, Card, Check, CheckCard, CellNum, CellText, Kpi, Num, Sel, Tabs, Tbl, Txt, useUnits } from './common';
import { DARK, LIGHT } from '../draw/svg';
import { slopeSectionSvg, soilColor } from '../draw/slopeDraw';
import { ReportButtons } from './ReportButtons';
import { ProjectInfo } from '../state';

type Tab = 'seccion' | 'resultados' | 'dovelas' | 'memoria';

/** Tabla editable de puntos (x, y) de una polilínea. */
function PtsTable({ pts, onChange, min = 2 }: { pts: Pt[]; onChange: (p: Pt[]) => void; min?: number }) {
  const { fmt } = useUnits();
  const upd = (i: number, patch: Partial<Pt>) => onChange(pts.map((q, j) => (j === i ? { ...q, ...patch } : q)));
  return (
    <div className="tbl-wrap">
      <table className="tbl">
        <thead><tr><th>#</th><th className="r">x ({fmt.l('len')})</th><th className="r">y ({fmt.l('len')})</th><th /></tr></thead>
        <tbody>
          {pts.map((q, i) => (
            <tr key={i}>
              <td>{i + 1}</td>
              <td><CellNum q="len" value={q.x} onChange={(x) => upd(i, { x })} decimals={2} /></td>
              <td><CellNum q="len" value={q.y} onChange={(y) => upd(i, { y })} decimals={2} /></td>
              <td>{pts.length > min && <button className="icon-btn danger" title="Quitar punto" onClick={() => onChange(pts.filter((_, j) => j !== i))}><Trash2 size={14} /></button>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <button className="btn small" onClick={() => { const l = pts[pts.length - 1] ?? { x: 0, y: 0 }; onChange([...pts, { x: +(l.x + 5).toFixed(2), y: l.y }]); }}><Plus size={14} /> Punto</button>
    </div>
  );
}

export function SlopePage({ data, onChange, theme, info }: { data: SlopeInput; onChange: (s: SlopeInput) => void; theme: 'light' | 'dark'; info: ProjectInfo }) {
  const { fmt } = useUnits();
  const [tab, setTab] = useState<Tab>('seccion');
  const [ci, setCi] = useState(0);
  const [showSurf, setShowSurf] = useState(true);
  const [showSlices, setShowSlices] = useState(true);
  // el análisis se recalcula poco después de la última edición (las superficies no circulares son más costosas)
  const compute = (d: SlopeInput): SlopeResults | { error: string } => {
    try {
      return analyzeSlope(d);
    } catch (e: any) {
      console.error(e);
      return { error: e?.message ?? String(e) };
    }
  };
  const [st, setSt] = useState(() => ({ inp: data, res: compute(data) }));
  useEffect(() => {
    if (st.inp === data) return;
    const t = setTimeout(() => setSt({ inp: data, res: compute(data) }), data.search.shape === 'noncircular' ? 450 : 120);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data]);
  const deferred = st.inp;
  const res = st.res;
  const ok = !('error' in res) ? res : null;
  const th = theme === 'dark' ? DARK : LIGHT;
  const set = (patch: Partial<SlopeInput>) => onChange({ ...data, ...patch });
  const setSearch = (patch: Partial<SlopeInput['search']>) => set({ search: { ...data.search, ...patch } });
  const setLayer = (k: number, patch: Partial<SlopeLayer>) => set({ layers: data.layers.map((l, j) => (j === k ? { ...l, ...patch } : l)) });
  const caseIdx = Math.min(ci, Math.max((ok?.cases.length ?? 1) - 1, 0));
  const cr = ok?.cases[caseIdx];
  const x0 = Math.min(...data.surface.map((q) => q.x)), x1 = Math.max(...data.surface.map((q) => q.x));

  const addLayer = () => {
    const n = data.layers.length;
    const prevBottom = n >= 2 ? data.layers[n - 2].bottom : data.surface;
    const yb = Math.min(...prevBottom.map((q) => q.y)) - 3;
    const nl: SlopeLayer = { id: 'l' + Date.now().toString(36), name: `Estrato ${n + 1}`, gamma: 18, gammaSat: 19, c: 5, phi: 28, bottom: [{ x: x0, y: yb }, { x: x1, y: yb }], bedrock: false };
    // se inserta antes del último (que no tiene fondo)
    set({ layers: n ? [...data.layers.slice(0, n - 1), nl, data.layers[n - 1]] : [nl] });
  };
  const move = (k: number, d: number) => {
    const j = k + d;
    if (j < 0 || j >= data.layers.length) return;
    const L = [...data.layers];
    [L[k], L[j]] = [L[j], L[k]];
    // el fondo pertenece a la posición: se intercambian los contornos para conservar la estratigrafía
    const bk = L[k].bottom, bj = L[j].bottom;
    L[k] = { ...L[k], bottom: bj };
    L[j] = { ...L[j], bottom: bk };
    set({ layers: L });
  };

  return (
    <div className="split">
      <div className="left stack">
        <Acc title="Datos generales" icon={<Settings2 size={18} />} open>
          <Txt label="Nombre" value={data.name} onChange={(v) => set({ name: v })} />
          <div className="hint" style={{ marginTop: 6 }}>Sección 2D por metro de ancho. Coordenadas x horizontal, y = cota. El talud puede descender hacia la derecha o hacia la izquierda.</div>
        </Acc>

        <Acc title="Superficie del terreno" icon={<Mountain size={18} />} open>
          <div className="hint">Puntos de la superficie de izquierda a derecha (cresta, cara del talud y pie). El modelo debe extenderse lo suficiente a ambos lados.</div>
          <PtsTable pts={data.surface} onChange={(p) => set({ surface: p })} />
        </Acc>

        <Acc title="Estratos" icon={<Layers size={18} />} open>
          <div className="hint">De arriba hacia abajo. Cada estrato termina en su contorno inferior (polilínea); el último se prolonga hacia abajo. Con φ = 0, c es la resistencia no drenada su.</div>
          <div className="stack" style={{ gap: 10 }}>
            {data.layers.map((l, k) => (
              <div key={l.id} className="card" style={{ padding: 10, borderLeft: `6px solid ${soilColor(th, k, l.bedrock)}` }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 6 }}>
                  <div style={{ flex: 1 }}><Txt value={l.name} onChange={(v) => setLayer(k, { name: v })} /></div>
                  <button className="icon-btn" title="Subir" disabled={k === 0} onClick={() => move(k, -1)}><ArrowUp size={14} /></button>
                  <button className="icon-btn" title="Bajar" disabled={k === data.layers.length - 1} onClick={() => move(k, 1)}><ArrowDown size={14} /></button>
                  {data.layers.length > 1 && <button className="icon-btn danger" title="Quitar estrato" onClick={() => set({ layers: data.layers.filter((_, j) => j !== k) })}><Trash2 size={14} /></button>}
                </div>
                <div className="grid2">
                  <Num label="γ (sobre el N.F.)" q="uw" value={l.gamma} onChange={(v) => setLayer(k, { gamma: v })} min={1} />
                  <Num label="γsat (bajo el N.F.)" q="uw" value={l.gammaSat} onChange={(v) => setLayer(k, { gammaSat: v })} min={1} />
                  <Num label="Cohesión c′ (o su)" q="press" value={l.c} onChange={(v) => setLayer(k, { c: v })} min={0} />
                  <Num label="Ángulo de fricción φ′" q="angle" value={l.phi} onChange={(v) => setLayer(k, { phi: v })} min={0} max={60} />
                  <div style={{ gridColumn: '1 / -1' }}>
                    <Check label="Impenetrable (roca)" value={l.bedrock} onChange={(v) => setLayer(k, { bedrock: v })} hint="La superficie de falla no puede entrar en este estrato" />
                  </div>
                </div>
                {k < data.layers.length - 1 && (
                  <>
                    <b style={{ fontSize: 12 }}>Contorno inferior</b>
                    <PtsTable pts={l.bottom} onChange={(p) => setLayer(k, { bottom: p })} />
                  </>
                )}
              </div>
            ))}
            <button className="btn small" onClick={addLayer}><Plus size={14} /> Estrato</button>
          </div>
        </Acc>

        <Acc title="Nivel freático" icon={<Droplets size={18} />}>
          <Check label="Considerar nivel freático (línea piezométrica)" value={data.water.on} onChange={(v) => set({ water: { ...data.water, on: v } })} hint="u = γw·(cota del N.F. − cota de la base de la dovela); sobre la superficie actúa como carga de agua" />
          {data.water.on && <PtsTable pts={data.water.pts} onChange={(p) => set({ water: { ...data.water, pts: p } })} min={1} />}
        </Acc>

        <Acc title="Sobrecargas" icon={<ArrowDownToLine size={18} />}>
          <div className="hint">Cargas verticales uniformes sobre la superficie, entre x1 y x2.</div>
          <div className="tbl-wrap">
            <table className="tbl">
              <thead><tr><th className="r">x1 ({fmt.l('len')})</th><th className="r">x2 ({fmt.l('len')})</th><th className="r">q ({fmt.l('press')})</th><th /></tr></thead>
              <tbody>
                {data.loads.map((q, i) => (
                  <tr key={i}>
                    <td><CellNum q="len" value={q.x1} onChange={(v) => set({ loads: data.loads.map((w, j) => (j === i ? { ...w, x1: v } : w)) })} decimals={2} /></td>
                    <td><CellNum q="len" value={q.x2} onChange={(v) => set({ loads: data.loads.map((w, j) => (j === i ? { ...w, x2: v } : w)) })} decimals={2} /></td>
                    <td><CellNum q="press" value={q.q} onChange={(v) => set({ loads: data.loads.map((w, j) => (j === i ? { ...w, q: v } : w)) })} decimals={1} /></td>
                    <td><button className="icon-btn danger" onClick={() => set({ loads: data.loads.filter((_, j) => j !== i) })}><Trash2 size={14} /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button className="btn small" onClick={() => set({ loads: [...data.loads, { x1: x0, x2: x0 + 3, q: 10 }] })}><Plus size={14} /> Sobrecarga</button>
          </div>
        </Acc>

        <Acc title="Casos de carga" icon={<Activity size={18} />} open>
          <div className="hint">Cada caso se analiza con su propia búsqueda. Sismo pseudoestático: fuerza horizontal kh·W hacia el pie y vertical kv·W (positiva hacia arriba).</div>
          <div className="tbl-wrap">
            <table className="tbl">
              <thead><tr><th>Caso</th><th className="r">kh</th><th className="r">kv</th><th className="r">FS mín.</th><th title="Considerar el nivel freático">N.F.</th><th /></tr></thead>
              <tbody>
                {data.cases.map((c, i) => {
                  const upd = (patch: Partial<typeof c>) => set({ cases: data.cases.map((w, j) => (j === i ? { ...w, ...patch } : w)) });
                  return (
                    <tr key={c.id}>
                      <td><CellText value={c.name} onChange={(v) => upd({ name: v })} /></td>
                      <td><CellNum value={c.kh} onChange={(v) => upd({ kh: v })} decimals={3} /></td>
                      <td><CellNum value={c.kv} onChange={(v) => upd({ kv: v })} decimals={3} /></td>
                      <td><CellNum value={c.FSmin} onChange={(v) => upd({ FSmin: v })} decimals={2} /></td>
                      <td style={{ textAlign: 'center' }}><input type="checkbox" checked={c.water} onChange={(e) => upd({ water: e.target.checked })} /></td>
                      <td>{data.cases.length > 1 && <button className="icon-btn danger" onClick={() => set({ cases: data.cases.filter((_, j) => j !== i) })}><Trash2 size={14} /></button>}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button className="btn small" onClick={() => set({ cases: [...data.cases, { id: 'c' + Date.now().toString(36), name: 'Caso nuevo', kh: 0, kv: 0, FSmin: 1.5, water: true }] })}><Plus size={14} /> Caso</button>
              <button className="btn small ghost" onClick={() => set({ cases: defaultSlopeCases() })}>Restablecer</button>
            </div>
          </div>
        </Acc>

        <Acc title="Búsqueda de la superficie crítica" icon={<Search size={18} />}>
          <Sel<SlopeMethod> label="Método de búsqueda" value={data.search.method} onChange={(v) => setSearch({ method: v })} options={SLOPE_METHODS.map((m) => ({ id: m.id, label: m.label }))} hint="Los demás métodos se evalúan sobre la superficie crítica encontrada" />
          <Sel<SlopeShape> label="Forma de las superficies" value={data.search.shape} onChange={(v) => setSearch(v === 'noncircular' && (data.search.method === 'bishop' || data.search.method === 'fellenius') ? { shape: v, method: 'spencer' } : { shape: v })} options={[{ id: 'circular', label: 'Circulares' }, { id: 'noncircular', label: 'No circulares (poligonales optimizadas)' }]} hint={data.search.shape === 'noncircular' ? 'Parte de los círculos críticos y de bloques por los contactos entre estratos, y mueve los vértices hasta el FS mínimo. Recomendado: Spencer.' : undefined} />
          {data.search.shape === 'noncircular' && (
            <div className="grid2">
              <Num label="Tramos de la poligonal" value={data.search.nVertices} onChange={(v) => setSearch({ nVertices: Math.max(3, Math.min(20, Math.round(v))) })} min={3} max={20} />
              <div style={{ alignSelf: 'end' }}><Check label="Bloques por los contactos" value={data.search.block} onChange={(v) => setSearch({ block: v })} hint="Base a lo largo del contacto inferior de cada estrato" /></div>
            </div>
          )}
          <div className="grid2">
            <Num label="Puntos de entrada" value={data.search.nEntry} onChange={(v) => setSearch({ nEntry: Math.max(3, Math.round(v)) })} min={3} />
            <Num label="Puntos de salida" value={data.search.nExit} onChange={(v) => setSearch({ nExit: Math.max(3, Math.round(v)) })} min={3} />
            <Num label="Radios por par" value={data.search.nRadius} onChange={(v) => setSearch({ nRadius: Math.max(2, Math.round(v)) })} min={2} />
            <Num label="Número de dovelas" value={data.search.nSlices} onChange={(v) => setSearch({ nSlices: Math.max(8, Math.round(v)) })} min={8} />
            <Num label="Profundidad mínima" q="len" value={data.search.minDepth} onChange={(v) => setSearch({ minDepth: v })} min={0} hint="Descarta deslizamientos superficiales menores" />
          </div>
          <Check label="Afinar con búsqueda local" value={data.search.refine} onChange={(v) => setSearch({ refine: v })} />
          <Check label="Entrada y salida en toda la superficie" value={data.search.auto} onChange={(v) => setSearch({ auto: v })} />
          {!data.search.auto && (
            <div className="grid2">
              <Num label="Entrada desde x" q="len" value={data.search.entry.x1} onChange={(v) => setSearch({ entry: { ...data.search.entry, x1: v } })} />
              <Num label="Entrada hasta x" q="len" value={data.search.entry.x2} onChange={(v) => setSearch({ entry: { ...data.search.entry, x2: v } })} />
              <Num label="Salida desde x" q="len" value={data.search.exit.x1} onChange={(v) => setSearch({ exit: { ...data.search.exit, x1: v } })} />
              <Num label="Salida hasta x" q="len" value={data.search.exit.x2} onChange={(v) => setSearch({ exit: { ...data.search.exit, x2: v } })} />
            </div>
          )}
        </Acc>

        <Acc title="Superficie definida por el usuario" icon={<Crosshair size={18} />}>
          <Check label="Evaluar además una superficie dada" value={data.manual.on} onChange={(v) => set({ manual: { ...data.manual, on: v } })} />
          {data.manual.on && <Sel label="Tipo" value={data.manual.kind} onChange={(v) => set({ manual: { ...data.manual, kind: v } })} options={[{ id: 'circle', label: 'Círculo (centro y radio)' }, { id: 'poly', label: 'Poligonal (vértices)' }]} />}
          {data.manual.on && data.manual.kind === 'poly' && (
            <>
              <div className="hint">Vértices de izquierda a derecha; el primero y el último se llevan a la superficie del terreno. No se exige admisibilidad cinemática.</div>
              <PtsTable pts={data.manual.pts} onChange={(p) => set({ manual: { ...data.manual, pts: p } })} />
              {ok?.cases[0]?.critical?.kind === 'poly' && (
                <button className="btn small ghost" onClick={() => set({ manual: { ...data.manual, pts: ok.cases[0].critical!.pts.map((q) => ({ x: +q.x.toFixed(2), y: +q.y.toFixed(2) })) } })}>Copiar la crítica</button>
              )}
            </>
          )}
          {data.manual.on && data.manual.kind === 'circle' && (
            <div className="grid2">
              <Num label="Centro xc" q="len" value={data.manual.xc} onChange={(v) => set({ manual: { ...data.manual, xc: v } })} />
              <Num label="Centro yc" q="len" value={data.manual.yc} onChange={(v) => set({ manual: { ...data.manual, yc: v } })} />
              <Num label="Radio R" q="len" value={data.manual.R} onChange={(v) => set({ manual: { ...data.manual, R: v } })} min={0.5} />
              {ok?.cases[0]?.critical?.circle && (
                <button className="btn small ghost" style={{ alignSelf: 'end' }} onClick={() => { const c = ok.cases[0].critical!.circle!; set({ manual: { ...data.manual, on: true, kind: 'circle', xc: +c.xc.toFixed(2), yc: +c.yc.toFixed(2), R: +c.R.toFixed(2) } }); }}>Copiar el crítico</button>
              )}
            </div>
          )}
        </Acc>
      </div>

      <div className="stack right" style={{ minWidth: 0 }}>
        <Tabs<Tab>
          value={tab}
          onChange={setTab}
          items={[
            { id: 'seccion', label: 'Sección y superficie crítica', icon: <Eye size={16} /> },
            { id: 'resultados', label: 'Resultados', icon: <ListChecks size={16} /> },
            { id: 'dovelas', label: 'Dovelas', icon: <Table2 size={16} /> },
            { id: 'memoria', label: 'Memoria de cálculo', icon: <FileText size={16} /> },
          ]}
        />
        {'error' in res && <Alert>No fue posible calcular con los datos actuales: {res.error}</Alert>}
        {ok && (tab === 'seccion' || tab === 'dovelas') && ok.cases.length > 1 && (
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <span className="hint">Caso:</span>
            {ok.cases.map((c, j) => <button key={c.case.id} className={'btn small' + (j === caseIdx ? ' primary' : ' ghost')} onClick={() => setCi(j)}>{c.case.name}{c.critical ? ` · FS ${c.critical.F.toFixed(3)}` : ''}</button>)}
          </div>
        )}
        {ok && tab === 'seccion' && cr && (
          <>
            <div className="draw">
              <div className="draw-tools" style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
                <label className="hint" style={{ display: 'flex', gap: 4, alignItems: 'center' }}><input type="checkbox" checked={showSurf} onChange={(e) => setShowSurf(e.target.checked)} /> Superficies evaluadas</label>
                <label className="hint" style={{ display: 'flex', gap: 4, alignItems: 'center' }}><input type="checkbox" checked={showSlices} onChange={(e) => setShowSlices(e.target.checked)} /> Dovelas</label>
                <span className="spacer" />
                {data !== deferred && <span className="hint">Calculando…</span>}
              </div>
              <div dangerouslySetInnerHTML={{ __html: slopeSectionSvg(deferred, ok, { W: 860, H: 520, theme: th, fmt, caseIdx, showSurfaces: showSurf, showSlices }) }} />
            </div>
            {cr.critical ? (
              <div className="grid3" style={{ gap: 12 }}>
                <Kpi label={`FS (${SLOPE_METHODS.find((m) => m.id === data.search.method)?.short})`} value={<span style={{ color: cr.ok ? 'var(--ok)' : 'var(--bad)' }}>{cr.critical.F.toFixed(3)}</span>} sub={`mínimo exigido ${cr.case.FSmin.toFixed(2)}`} />
                {cr.critical.circle
                  ? <Kpi label="Círculo crítico" value={`R = ${fmt.u('len', cr.critical.circle.R, 2)}`} sub={`centro (${fmt.n('len', cr.critical.circle.xc, 2)}; ${fmt.n('len', cr.critical.circle.yc, 2)})`} />
                  : <Kpi label="Superficie crítica" value="No circular" sub={`${cr.critical.pts.length} vértices · x = ${fmt.n('len', cr.critical.xEntry, 2)} a ${fmt.n('len', cr.critical.xExit, 2)}`} />}
                <Kpi label="Masa deslizante" value={fmt.u('lforce', cr.critical.Wtot, 0)} sub={`profundidad máx. ${fmt.n('len', cr.critical.maxDepth, 2)} m · ${cr.nValid} superficies válidas`} />
              </div>
            ) : <Alert>No se encontró ninguna superficie válida para este caso.</Alert>}
          </>
        )}
        {ok && tab === 'resultados' && (
          <>
            <div className={'banner ' + (ok.ok ? 'ok' : 'bad')}>
              {ok.ok ? <CheckCircle2 /> : <XCircle />}
              {ok.ok ? 'El talud cumple el factor de seguridad mínimo en todos los casos.' : 'El factor de seguridad NO cumple en algún caso.'}
            </div>
            {ok.warnings.length > 0 && <div className="stack" style={{ gap: 8 }}>{ok.warnings.map((w, i) => <Alert key={i}>{w}</Alert>)}</div>}
            <Card title="Verificaciones" icon={<ListChecks size={18} />}>
              <div className="checks">{ok.checks.map((c, i) => <CheckCard key={i} name={c.name} ratio={c.ratio} ok={c.ok} detail={c.detail} advisory={c.advisory} />)}</div>
            </Card>
            <Card title="Factores de seguridad por método (superficie crítica de cada caso)" icon={<Activity size={18} />}>
              <Tbl
                head={['Caso', 'kh / kv', 'Fellenius', 'Bishop', 'Janbu (f0)', 'Spencer (θ)', 'FS mín.', 'Resultado']}
                align={['l', 'c', 'r', 'r', 'r', 'r', 'r', 'c']}
                rows={ok.cases.map((c) => {
                  const f = c.critical?.fs;
                  return [
                    c.case.name, `${c.case.kh} / ${c.case.kv}`,
                    f ? f.fellenius.toFixed(3) : '—', f ? f.bishop.toFixed(3) : '—', f ? `${f.janbu.toFixed(3)} (${f.f0.toFixed(3)})` : '—',
                    f ? (f.spencer !== null ? `${f.spencer.toFixed(3)} (${((f.theta! * 180) / Math.PI).toFixed(1)}°)` : 'sin solución') : '—',
                    c.case.FSmin.toFixed(2), c.critical ? (c.ok ? 'Cumple' : 'No cumple') : '—',
                  ];
                })}
              />
            </Card>
          </>
        )}
        {ok && tab === 'dovelas' && cr?.critical && (
          <Card title={`Dovelas de la superficie crítica — ${cr.case.name} (Bishop, F = ${cr.critical.fs.bishop.toFixed(3)})`} icon={<Table2 size={18} />}>
            <Tbl
              head={['#', `x (${fmt.l('len')})`, `b (${fmt.l('len')})`, `h (${fmt.l('len')})`, 'α (°)', `W (${fmt.l('lforce')})`, `Q (${fmt.l('lforce')})`, `u (${fmt.l('press')})`, `c (${fmt.l('press')})`, 'φ (°)', 'mα']}
              align={['c', 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'r', 'r']}
              rows={cr.critical.slices.map((s, i) => [String(i + 1), fmt.n('len', s.x, 2), fmt.n('len', s.b, 3), fmt.n('len', s.ys - s.yb, 2), ((s.alpha * 180) / Math.PI).toFixed(1), fmt.n('lforce', s.W, 1), fmt.n('lforce', s.Q, 1), fmt.n('press', s.u, 1), fmt.n('press', s.c, 1), ((s.phi * 180) / Math.PI).toFixed(1), mAlpha(s, cr.critical!.fs.bishop).toFixed(3)])}
            />
          </Card>
        )}
        {tab === 'memoria' && <ReportButtons kind="slope" slope={data} info={info} />}
      </div>
    </div>
  );
}
