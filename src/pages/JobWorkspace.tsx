import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { supabase, must } from '../lib/supabase';
import { loadCatalog, loadEstimateForJob, STATUS_LABEL, type Catalog } from '../lib/data';
import type { Design, DesignItem, Estimate, EstimateLine, Geometry, Job, JobStatus } from '../lib/types';
import { ITEM_TYPES, LAYERS, NON_PRICED, typeDef } from '../lib/catalog';
import { buildAutoLines, computeTotals, money, priceChanges, type PricingContext } from '../lib/calc';
import MapDesigner, { type NewItem } from '../components/MapDesigner';
import ItemPanel from '../components/ItemPanel';
import EstimateView from '../components/EstimateView';
import { downloadInternalPdf, downloadQuotePdf } from '../pdf/download';

type JobFull = Job & { properties: { id: string; address: string; lat: number | null; lng: number | null; customers: { id: string; name: string; phone: string | null; email: string | null } } };

type Tab = 'design' | 'estimate' | '3d';

export default function JobWorkspace() {
  const { id } = useParams();
  const [job, setJob] = useState<JobFull | null>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [design, setDesign] = useState<Design | null>(null);
  const [items, setItems] = useState<DesignItem[]>([]);
  const [estimate, setEstimate] = useState<Estimate | null>(null);
  const [lines, setLines] = useState<EstimateLine[]>([]);
  const [tab, setTab] = useState<Tab>('design');
  const [tool, setTool] = useState<string | null>(null);
  const [shapeMode, setShapeMode] = useState<'Polygon' | 'Rectangle'>('Polygon');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [phaseFilter, setPhaseFilter] = useState<'all' | 'existing' | 'proposed'>('all');
  const [panelOpen, setPanelOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [pdfBusy, setPdfBusy] = useState<string | null>(null);

  const reloadCatalog = useCallback(() => loadCatalog().then(setCatalog), []);

  // Load everything for this job
  useEffect(() => {
    (async () => {
      try {
        const j = must(await supabase.from('jobs')
          .select('*, properties(id, address, lat, lng, customers(id, name, phone, email))').eq('id', id!).single()) as unknown as JobFull;
        const [cat, est] = await Promise.all([loadCatalog(), loadEstimateForJob(id!)]);
        let d = must(await supabase.from('designs').select('*').eq('job_id', id!).order('created_at').limit(1)) as Design[];
        if (!d.length) {
          d = [must(await supabase.from('designs').insert({ job_id: id, center_lat: j.properties.lat, center_lng: j.properties.lng }).select().single()) as Design];
        }
        const its = must(await supabase.from('design_items').select('*').eq('design_id', d[0].id).order('sort').order('created_at')) as DesignItem[];
        const ls = est ? must(await supabase.from('estimate_lines').select('*').eq('estimate_id', est.id).order('sort')) as EstimateLine[] : [];
        setJob(j); setCatalog(cat); setDesign(d[0]); setItems(its); setEstimate(est);
        setLines(ls.map(normLine));
        persistedSig.current = signature(ls.filter((l) => l.source !== 'manual').map(normLine));
      } catch (e) { setError((e as Error).message); }
    })();
  }, [id]);

  /* ---------- pricing ---------- */
  const maps = useMemo(() => ({
    priceItems: new Map((catalog?.priceItems ?? []).map((p) => [p.id, p])),
    laborRates: new Map((catalog?.laborRates ?? []).map((l) => [l.id, l])),
    recipes: new Map((catalog?.recipes ?? []).map((r) => [r.id, r])),
  }), [catalog]);

  const manualLines = useMemo(() => lines.filter((l) => l.source === 'manual'), [lines]);

  const autoLines = useMemo(() => {
    if (!catalog || !estimate) return [];
    const locked = new Map<string, number>();
    for (const l of lines) {
      if (l.price_item_id) locked.set(l.price_item_id, Number(l.unit_cost));
      if (l.labor_rate_id) locked.set(l.labor_rate_id, Number(l.unit_cost));
    }
    const ctx: PricingContext = {
      ...maps, lockedCosts: locked,
      materialMarkupPct: Number(estimate.material_markup_pct ?? catalog.settings.default_material_markup_pct),
    };
    return buildAutoLines(items, ctx);
  }, [items, lines, maps, catalog, estimate]);

  const allLines = useMemo(() => [...autoLines, ...manualLines], [autoLines, manualLines]);
  const totals = useMemo(() => computeTotals(allLines, {
    jobMarkupPct: Number(estimate?.job_markup_pct ?? 0),
    cardSurchargePct: estimate?.card_surcharge_pct ?? null,
    depositOverride: estimate?.deposit_override ?? null,
  }), [allLines, estimate]);
  const changes = useMemo(() => priceChanges(allLines, maps.priceItems, maps.laborRates), [allLines, maps]);

  /* ---------- save automatic lines and totals in the background ---------- */
  const persistedSig = useRef<string>('');
  useEffect(() => {
    if (!estimate) return;
    const sig = signature(autoLines);
    const t = window.setTimeout(async () => {
      try {
        if (sig !== persistedSig.current) {
          setSaving(true);
          must(await supabase.from('estimate_lines').delete().eq('estimate_id', estimate.id).neq('source', 'manual').select('id'));
          if (autoLines.length) {
            const ins = must(await supabase.from('estimate_lines')
              .insert(autoLines.map((l) => ({ ...stripId(l), estimate_id: estimate.id }))).select()) as EstimateLine[];
            setLines((cur) => [...ins.map(normLine), ...cur.filter((l) => l.source === 'manual')]);
          } else {
            setLines((cur) => cur.filter((l) => l.source === 'manual'));
          }
          persistedSig.current = sig;
        }
        await supabase.from('estimates').update({ totals: totals as unknown as Record<string, number>, priced_at: new Date().toISOString() }).eq('id', estimate.id);
      } catch (e) { setError((e as Error).message); }
      setSaving(false);
    }, 1200);
    return () => window.clearTimeout(t);
  }, [autoLines, totals, estimate]);

  /* ---------- design items ---------- */
  async function createItem(n: NewItem) {
    if (!design || !catalog) return;
    const def = typeDef(n.item_type);
    const suggested = catalog.recipes.filter((r) => r.applies_to.includes(n.item_type));
    const { heads, head_price_item_id, ...base } = n;
    const zoneCount = items.filter((i) => i.item_type === 'sprinkler_zone').length;
    const row = {
      design_id: design.id, ...base, phase: 'proposed', quantity: 1, sort: items.length,
      name: n.item_type === 'sprinkler_zone' ? `Zone ${zoneCount + 1}` : undefined,
      recipe_id: def.kind === 'area' && suggested.length === 1 ? suggested[0].id : null,
    };
    try {
      const it = must(await supabase.from('design_items').insert(row).select().single()) as DesignItem;
      let made: DesignItem[] = [it];
      if (heads?.length) {
        const rows = heads.map((h, i) => ({
          design_id: design.id, kind: 'point', item_type: 'sprinkler', phase: 'proposed', quantity: 1,
          geometry: { type: 'Point', coordinates: h }, zone_id: it.id, price_item_id: head_price_item_id ?? null, sort: items.length + 1 + i,
        }));
        made = [...made, ...(must(await supabase.from('design_items').insert(rows).select()) as DesignItem[])];
      }
      setItems((cur) => [...cur, ...made]);
      if (def.kind !== 'point') { setSelectedId(it.id); setPanelOpen(true); }
    } catch (e) { setError((e as Error).message); }
  }

  const updateItem = useCallback(async (itemId: string, patch: Partial<DesignItem>) => {
    setItems((cur) => cur.map((i) => (i.id === itemId ? { ...i, ...patch } : i)));
    const r = await supabase.from('design_items').update(patch).eq('id', itemId);
    if (r.error) setError(r.error.message);
  }, []);

  const selectedRef = useRef<string | null>(null);
  selectedRef.current = selectedId;
  const [undo, setUndo] = useState<DesignItem[] | null>(null);
  const undoTimer = useRef<number | undefined>(undefined);

  async function deleteItem(itemId: string) {
    const gone = items.filter((i) => i.id === itemId || i.zone_id === itemId);
    setItems((cur) => cur.filter((i) => i.id !== itemId && i.zone_id !== itemId));
    setSelectedId(null); setEditingId(null);
    const r = await supabase.from('design_items').delete().eq('id', itemId);
    if (r.error) { setError(r.error.message); return; }
    if (gone.length) {
      setUndo(gone);
      window.clearTimeout(undoTimer.current);
      undoTimer.current = window.setTimeout(() => setUndo(null), 8000);
    }
  }

  async function undoDelete() {
    const gone = undo;
    if (!gone) return;
    setUndo(null);
    const rows = gone.map((it) => {
      const { created_at: _c, updated_at: _u, ...row } = it as DesignItem & { created_at?: string; updated_at?: string };
      void _c; void _u;
      return row;
    });
    try {
      // The zone (or single item) goes back first, then its heads
      const first = must(await supabase.from('design_items').insert(rows[0]).select().single()) as DesignItem;
      let back = [first];
      if (rows.length > 1) back = [...back, ...(must(await supabase.from('design_items').insert(rows.slice(1)).select()) as DesignItem[])];
      setItems((cur) => [...cur, ...back]);
      setSelectedId(first.id);
    } catch (e) { setError((e as Error).message); }
  }

  // Delete or Backspace removes the selected item (not while typing in a field)
  const deleteRef = useRef(deleteItem);
  deleteRef.current = deleteItem;
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key !== 'Delete' && e.key !== 'Backspace') return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      const sid = selectedRef.current;
      if (sid) { e.preventDefault(); deleteRef.current(sid); }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  async function duplicateItem(it: DesignItem) {
    if (!design) return;
    let geometry: Geometry = it.geometry;
    const off = 0.00002;
    if (geometry.type === 'Point') geometry = { type: 'Point', coordinates: [geometry.coordinates[0] + off, geometry.coordinates[1]] };
    else if (geometry.type === 'LineString') geometry = { type: 'LineString', coordinates: geometry.coordinates.map(([x, y]) => [x + off, y]) };
    else geometry = { type: 'Polygon', coordinates: geometry.coordinates.map((r) => r.map(([x, y]) => [x + off, y])) };
    const { id: _omit, ...rest } = it;
    void _omit;
    try {
      const n = must(await supabase.from('design_items').insert({ ...rest, geometry, sort: items.length }).select().single()) as DesignItem;
      setItems((cur) => [...cur, n]);
      setSelectedId(n.id);
    } catch (e) { setError((e as Error).message); }
  }

  /* ---------- design settings ---------- */
  const designTimer = useRef<number | undefined>(undefined);
  const updateDesign = useCallback((patch: Partial<Design>) => {
    setDesign((d) => {
      if (!d) return d;
      const next = { ...d, ...patch };
      window.clearTimeout(designTimer.current);
      designTimer.current = window.setTimeout(() => {
        supabase.from('designs').update(patch).eq('id', d.id).then((r) => r.error && setError(r.error.message));
      }, 600);
      return next;
    });
  }, []);

  /* ---------- estimate ---------- */
  async function updateEstimate(patch: Partial<Estimate>) {
    if (!estimate) return;
    setEstimate({ ...estimate, ...patch });
    const r = await supabase.from('estimates').update(patch).eq('id', estimate.id);
    if (r.error) setError(r.error.message);
    if (patch.material_markup_pct != null) {
      await supabase.from('settings').update({ last_used_markup_pct: patch.material_markup_pct }).eq('id', 1);
    }
  }

  async function saveManualLine(l: EstimateLine) {
    if (!estimate) return;
    try {
      if (l.id) {
        const { id: lid, ...rest } = l;
        must(await supabase.from('estimate_lines').update(rest).eq('id', lid).select());
        setLines((cur) => cur.map((x) => (x.id === lid ? l : x)));
      } else {
        const n = must(await supabase.from('estimate_lines').insert({ ...l, source: 'manual', estimate_id: estimate.id }).select().single()) as EstimateLine;
        setLines((cur) => [...cur, normLine(n)]);
      }
    } catch (e) { setError((e as Error).message); }
  }

  async function deleteManualLine(lid: string) {
    setLines((cur) => cur.filter((x) => x.id !== lid));
    const r = await supabase.from('estimate_lines').delete().eq('id', lid);
    if (r.error) setError(r.error.message);
  }

  async function reprice() {
    if (!estimate) return;
    try {
      const fresh = await loadCatalog();
      setCatalog(fresh);
      const pi = new Map(fresh.priceItems.map((p) => [p.id, p]));
      const lr = new Map(fresh.laborRates.map((x) => [x.id, x]));
      const updated: EstimateLine[] = [];
      for (const l of manualLines) {
        const cur = l.price_item_id ? pi.get(l.price_item_id)?.cost : l.labor_rate_id ? lr.get(l.labor_rate_id)?.rate : undefined;
        if (cur != null && Number(cur) !== Number(l.unit_cost) && l.id) {
          must(await supabase.from('estimate_lines').update({ unit_cost: cur }).eq('id', l.id).select());
          updated.push({ ...l, unit_cost: Number(cur) });
        } else updated.push(l);
      }
      // Dropping the automatic lines unlocks their prices; they are rebuilt at today's prices
      persistedSig.current = '';
      setLines(updated);
    } catch (e) { setError((e as Error).message); }
  }

  async function setStatus(status: JobStatus) {
    if (!job) return;
    setJob({ ...job, status });
    const r = await supabase.from('jobs').update({ status }).eq('id', job.id);
    if (r.error) setError(r.error.message);
    if (estimate && (status === 'quoted' || status === 'won' || status === 'lost')) {
      updateEstimate({ status: status === 'quoted' ? 'sent' : status });
    }
  }

  async function pdf(kind: 'quote' | 'internal') {
    if (!job || !catalog || !estimate || !design) return;
    setPdfBusy(kind);
    try {
      const args = {
        settings: catalog.settings, estimate, totals, lines: allLines, items, design,
        customer: job.properties.customers, address: job.properties.address, jobTitle: job.title,
        priceItems: maps.priceItems, vendors: new Map(catalog.vendors.map((v) => [v.id, v])),
        canopyFt,
      };
      if (kind === 'quote') await downloadQuotePdf(args);
      else await downloadInternalPdf(args);
    } catch (e) { setError(`Couldn't make the PDF: ${(e as Error).message}`); }
    setPdfBusy(null);
  }

  const canopyFt = useCallback((it: DesignItem) => {
    if (it.size_ft) return Number(it.size_ft);
    const pi = it.price_item_id ? maps.priceItems.get(it.price_item_id) : undefined;
    if (pi?.mature_width_ft) return Number(pi.mature_width_ft);
    return typeDef(it.item_type).sizeFt ?? null;
  }, [maps]);

  if (error && !job) return <div className="page"><div className="error">{error}</div></div>;
  if (!job || !design || !catalog) return <div className="page">Loading…</div>;

  const selected = items.find((i) => i.id === selectedId) ?? null;
  const fallback = job.properties.lat != null && job.properties.lng != null ? { lat: job.properties.lat, lng: job.properties.lng } : null;
  const hidden = new Set(design.hidden_layers);

  return (
    <div className="workspace">
      <div className="ws-head">
        <div style={{ minWidth: 0 }}>
          <div className="title">{job.title}</div>
          <div className="faint">
            <Link to={`/customers/${job.properties.customers.id}`}>{job.properties.customers.name}</Link> · {job.properties.address}
            {estimate ? ` · Quote #${estimate.quote_number}` : ''}
          </div>
        </div>
        <select style={{ width: 130, minHeight: 40 }} value={job.status} onChange={(e) => setStatus(e.target.value as JobStatus)}>
          {Object.entries(STATUS_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <div className="ws-tabs">
          <button className={tab === 'design' ? 'active' : ''} onClick={() => setTab('design')}>Design</button>
          <button className={tab === 'estimate' ? 'active' : ''} onClick={() => { setTab('estimate'); setTool(null); }}>Estimate</button>
          <button className={tab === '3d' ? 'active' : ''} onClick={() => { setTab('3d'); setTool(null); }}>3D</button>
          <button className="primary" disabled={!!pdfBusy} onClick={() => pdf('quote')}>{pdfBusy === 'quote' ? 'Making PDF…' : 'Quote PDF'}</button>
        </div>
      </div>
      {error && <div className="error" style={{ margin: 8 }}>{error} <button className="small ghost" onClick={() => setError(null)}>Dismiss</button></div>}

      <div className="ws-body">
        {tab === 'design' && (
          <div className="designer">
            <div className="toolbar">
              <button className="tool" title="Select and move" onClick={() => setTool(null)} style={!tool ? { background: 'var(--green-bg)', color: 'var(--green)' } : undefined}>
                <span style={{ fontSize: 18 }}>↖</span>Select
              </button>
              <div className="sep">Areas</div>
              <button className="tool small" style={{ minHeight: 36 }} onClick={() => setShapeMode(shapeMode === 'Polygon' ? 'Rectangle' : 'Polygon')} title="Switch between outline and rectangle drawing">
                {shapeMode === 'Polygon' ? 'Outline ▾' : 'Rectangle ▾'}
              </button>
              {ITEM_TYPES.filter((t) => t.kind === 'area').map((t) => (
                <button key={t.key} className={`tool${tool === t.key ? ' active' : ''}`} onClick={() => { setTool(tool === t.key ? null : t.key); setSelectedId(null); setEditingId(null); }}>
                  <span className="swatch" style={{ background: t.fill === 'transparent' ? '#fff' : t.fill, borderColor: t.stroke }} />{t.label}
                </button>
              ))}
              <div className="sep">Lines</div>
              {ITEM_TYPES.filter((t) => t.kind === 'line').map((t) => (
                <button key={t.key} className={`tool${tool === t.key ? ' active' : ''}`} onClick={() => { setTool(tool === t.key ? null : t.key); setSelectedId(null); setEditingId(null); }}>
                  <span className="swatch" style={{ background: t.fill, borderColor: t.stroke, height: 4, borderRadius: 2 }} />{t.label}
                </button>
              ))}
              <div className="sep">Items</div>
              {ITEM_TYPES.filter((t) => t.kind === 'point').map((t) => (
                <button key={t.key} className={`tool${tool === t.key ? ' active' : ''}`} onClick={() => { setTool(tool === t.key ? null : t.key); setSelectedId(null); setEditingId(null); }}>
                  <span className="swatch dot" style={{ background: t.fill, borderColor: t.stroke }} />{t.label}
                </button>
              ))}
            </div>

            <MapDesigner
              design={design} items={items} fallbackCenter={fallback} tool={tool} shapeMode={shapeMode}
              selectedId={selectedId} editingId={editingId} phaseFilter={phaseFilter} canopyFt={canopyFt}
              onSelect={(sid) => { setSelectedId(sid); setEditingId(null); if (sid) setPanelOpen(true); }}
              onCreate={createItem}
              onGeometry={(gid, geometry, meas) => updateItem(gid, { geometry, ...meas })}
              onView={(c, z) => updateDesign({ center_lat: c.lat, center_lng: c.lng, zoom: z })}
              onOpacity={(v) => updateDesign({ satellite_opacity: v })}
              onToolDone={() => setTool(null)}
              onDelete={deleteItem}
              priceItems={catalog.priceItems}
            />

            <aside className={`side${panelOpen ? ' open' : ''}`}>
              <div className="drawer-handle" onClick={() => setPanelOpen(!panelOpen)}>
                <span style={{ fontWeight: 600 }}>{selected ? (selected.name || typeDef(selected.item_type).label) : 'Estimate'}</span>
                <span className="big-total" style={{ fontSize: 20 }}>{money(totals.cashTotal)}</span>
              </div>
              {selected ? (
                <ItemPanel
                  key={selected.id} item={selected} catalog={catalog} items={items} canopyFt={canopyFt(selected)}
                  editing={editingId === selected.id}
                  onEdit={(on) => setEditingId(on ? selected.id : null)}
                  onChange={(patch) => updateItem(selected.id, patch)}
                  onDelete={() => deleteItem(selected.id)}
                  onZoneHeads={async (priceId) => {
                    setItems((cur) => cur.map((i) => (i.zone_id === selected.id ? { ...i, price_item_id: priceId } : i)));
                    const r = await supabase.from('design_items').update({ price_item_id: priceId }).eq('zone_id', selected.id);
                    if (r.error) setError(r.error.message);
                  }}
                  onDuplicate={() => duplicateItem(selected)}
                  onClose={() => { setSelectedId(null); setEditingId(null); }}
                  onCatalogChanged={reloadCatalog}
                  lines={allLines.filter((l) => l.design_item_id === selected.id)}
                />
              ) : (
                <>
                  <section>
                    <div className="faint">Total, cash or check</div>
                    <div className="big-total">{money(totals.cashTotal)}</div>
                    {totals.cardTotal != null && <div className="muted">By card: {money(totals.cardTotal)}</div>}
                    <div className="muted">Deposit: {money(totals.deposit)}</div>
                    <div className="faint">{saving ? 'Saving…' : 'Saved'}</div>
                    {changes.length > 0 && (
                      <div className="notice mt" style={{ fontSize: 13 }}>
                        Prices updated since this quote. <button className="small" onClick={reprice}>Re-price</button>
                      </div>
                    )}
                  </section>
                  <section>
                    <h3>Spaces</h3>
                    {totals.groups.length === 0 && <p className="faint">Draw an area or place items, then pick what goes in them. Totals show up here.</p>}
                    {totals.groups.map((g) => (
                      <div key={g.name} className="row between" style={{ padding: '4px 0' }}>
                        <span>{g.name}</span><span style={{ fontVariantNumeric: 'tabular-nums' }}>{money(g.subtotal)}</span>
                      </div>
                    ))}
                    {unpriced(items).length > 0 && (
                      <div className="notice mt" style={{ cursor: 'pointer' }} onClick={() => setSelectedId(unpriced(items)[0].id)}>
                        <b>Not priced yet:</b> {unpricedSummary(items)}. Nothing is added to the estimate until you pick what each one is. Tap to start with the first.
                      </div>
                    )}
                  </section>
                  <section>
                    <h3>View</h3>
                    <label className="check"><input type="checkbox" checked={design.show_canopy} onChange={(e) => updateDesign({ show_canopy: e.target.checked })} />Mature canopy circles</label>
                    <label className="field" style={{ marginBottom: 8 }}>Show
                      <select value={phaseFilter} onChange={(e) => setPhaseFilter(e.target.value as typeof phaseFilter)}>
                        <option value="all">Existing and proposed</option>
                        <option value="proposed">Proposed only</option>
                        <option value="existing">Existing only</option>
                      </select>
                    </label>
                    {LAYERS.map((l) => (
                      <label key={l.key} className="check">
                        <input type="checkbox" checked={!hidden.has(l.key)} onChange={(e) => {
                          const next = new Set(hidden);
                          if (e.target.checked) next.delete(l.key); else next.add(l.key);
                          updateDesign({ hidden_layers: [...next] });
                        }} />{l.label}
                      </label>
                    ))}
                  </section>
                  <section>
                    <h3>On the map</h3>
                    {items.length === 0 && <p className="faint">Nothing drawn yet. Pick a tool on the left.</p>}
                    {items.filter((i) => !i.zone_id).map((i) => (
                      <div key={i.id} className="row between" style={{ padding: '6px 0', cursor: 'pointer' }} onClick={() => setSelectedId(i.id)}>
                        <span>{i.name || typeDef(i.item_type).label}{i.phase === 'existing' ? ' (existing)' : ''}</span>
                        <span className="row" style={{ gap: 8 }}>
                          <span className="faint">{i.kind === 'area' ? `${Math.round(i.area_sqft ?? 0)} sq ft` : i.item_type === 'sprinkler_zone' ? `${items.filter((h) => h.zone_id === i.id && h.item_type === 'sprinkler').length} heads` : i.kind === 'line' ? `${Math.round(i.perimeter_ft ?? 0)} ft` : `× ${i.quantity}`}</span>
                          <button className="ghost small danger" aria-label="Delete" onClick={(e) => { e.stopPropagation(); deleteItem(i.id); }}>✕</button>
                        </span>
                      </div>
                    ))}
                  </section>
                </>
              )}
            </aside>
          </div>
        )}

        {tab === 'estimate' && estimate && (
          <div className="main" style={{ flex: 1 }}>
            <EstimateView
              estimate={estimate} catalog={catalog} autoLines={autoLines} manualLines={manualLines} totals={totals}
              changes={changes} items={items}
              onEstimate={updateEstimate} onSaveLine={saveManualLine} onDeleteLine={deleteManualLine} onReprice={reprice}
              onPdf={pdf} pdfBusy={pdfBusy}
            />
          </div>
        )}

        {tab === '3d' && (
          <div className="main" style={{ flex: 1 }}>
            <div className="page">
              <div className="card stack" style={{ maxWidth: 560 }}>
                <h2>3D view comes in Phase Two</h2>
                <p className="muted">
                  Everything you draw now is saved with real positions, species, and mature sizes, so the 3D view will build
                  straight from this design when it's added. No redrawing.
                </p>
              </div>
            </div>
          </div>
        )}
      </div>
      {undo && (
        <div className="undo-toast">
          <span>Deleted {(undo[0].name || typeDef(undo[0].item_type).label).toLowerCase()}{undo.length > 1 ? ` and ${undo.length - 1} heads` : ''}</span>
          <button onClick={undoDelete}>Undo</button>
        </div>
      )}
    </div>
  );
}

function unpriced(items: DesignItem[]) {
  // A zone is just the path the heads sit on, so it never needs a price of its own
  return items.filter((i) => i.phase === 'proposed' && !NON_PRICED.has(i.item_type) && i.item_type !== 'sprinkler_zone' && !i.price_item_id && !i.recipe_id);
}

function unpricedSummary(items: DesignItem[]) {
  const counts = new Map<string, number>();
  for (const i of unpriced(items)) counts.set(i.item_type, (counts.get(i.item_type) ?? 0) + 1);
  return [...counts].map(([k, n]) => `${n} ${typeDef(k).label.toLowerCase()}${n > 1 ? (k === 'sprinkler' ? 's' : k.endsWith('s') ? '' : 's') : ''}`).join(', ');
}

function normLine(l: EstimateLine): EstimateLine {
  return { ...l, quantity: Number(l.quantity), unit_cost: Number(l.unit_cost), markup_pct: Number(l.markup_pct) };
}

function stripId(l: EstimateLine) {
  const { id: _i, estimate_id: _e, ...rest } = l as EstimateLine & { created_at?: string };
  void _i; void _e;
  delete (rest as { created_at?: string }).created_at;
  return rest;
}

function signature(ls: EstimateLine[]) {
  return JSON.stringify(ls.map((l) => [l.design_item_id, l.group_name, l.kind, l.description, l.price_item_id, l.labor_rate_id, Number(l.quantity), Number(l.unit_cost), Number(l.markup_pct), l.unit]));
}
