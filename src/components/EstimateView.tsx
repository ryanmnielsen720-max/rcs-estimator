import { useMemo, useState } from 'react';
import type { DesignItem, Estimate, EstimateLine, TextEntry } from '../lib/types';
import type { Catalog } from '../lib/data';
import { UNITS, UNIT_LABEL, typeDef, NON_PRICED } from '../lib/catalog';
import { compareGroups, lineCost, linePrice, money, num, splitGroup, type Totals } from '../lib/calc';

type Props = {
  estimate: Estimate;
  catalog: Catalog;
  autoLines: EstimateLine[];
  manualLines: EstimateLine[];
  totals: Totals;
  changes: { description: string; oldCost: number; newCost: number; diff: number }[];
  items: DesignItem[];
  onEstimate: (patch: Partial<Estimate>) => void;
  onSaveLine: (l: EstimateLine) => void;
  onDeleteLine: (id: string) => void;
  onReprice: () => void;
  onPdf: (kind: 'quote' | 'internal') => void;
  pdfBusy: string | null;
};

const blank = (group: string): EstimateLine => ({
  design_item_id: null, group_name: group, kind: 'fee', source: 'manual', description: '',
  price_item_id: null, labor_rate_id: null, quantity: 1, unit: 'each', unit_cost: 0, markup_pct: 0, sort: 999,
});

export default function EstimateView(p: Props) {
  const { estimate, totals } = p;
  const [editLine, setEditLine] = useState<EstimateLine | null>(null);
  const groups = useMemo(() => {
    const m = new Map<string, EstimateLine[]>();
    for (const l of [...p.autoLines, ...p.manualLines]) {
      const key = l.kind === 'fee' ? 'Fees and extras' : l.group_name;
      m.set(key, [...(m.get(key) ?? []), l]);
    }
    return [...m.entries()].sort(([a], [b]) => (a === 'Fees and extras' ? 1 : b === 'Fees and extras' ? -1 : compareGroups(a, b)));
  }, [p.autoLines, p.manualLines]);
  const groupNames = [...new Set([...p.autoLines.map((l) => l.group_name), ...p.manualLines.map((l) => l.group_name)])];
  const jm = 1 + Number(estimate.job_markup_pct || 0) / 100;

  function writeScope() {
    const byGroup = new Map<string, { area?: number; parts: Set<string> }>();
    for (const l of [...p.autoLines, ...p.manualLines]) {
      if (l.kind === 'fee') continue;
      const sp = splitGroup(l.group_name);
      const label = sp.sub ?? sp.category;
      const g = byGroup.get(label) ?? { parts: new Set<string>() };
      if (l.kind === 'material') g.parts.add(l.description.replace(/ \(.*\)$/, ''));
      byGroup.set(label, g);
    }
    for (const it of p.items) {
      if (it.kind !== 'area' || it.phase !== 'proposed' || NON_PRICED.has(it.item_type)) continue;
      const name = it.name?.trim() || typeDef(it.item_type).label;
      const g = byGroup.get(name);
      if (g) g.area = (g.area ?? 0) + Number(it.area_sqft ?? 0);
    }
    const lines = [...byGroup.entries()].map(([name, g]) =>
      `${name}${g.area ? ` (about ${num(g.area, 0)} sq ft)` : ''}: install ${[...g.parts].join(', ').toLowerCase() || 'as designed'}.`);
    const fees = p.manualLines.filter((l) => l.kind === 'fee').map((l) => l.description.toLowerCase());
    const text = [...lines, `Includes ${['cleanup', ...fees].join(', ')}.`].join('\n');
    if (!estimate.scope || window.confirm('Replace the current scope of work with one written from the design?')) {
      p.onEstimate({ scope: text });
    }
  }

  function setText(kind: 'terms' | 'notes' | 'exclusions', list: TextEntry[]) {
    p.onEstimate({ [kind]: list } as Partial<Estimate>);
  }

  return (
    <div className="page" style={{ maxWidth: 1000 }}>
      <div className="grid two mb" style={{ alignItems: 'start' }}>
        <div className="totals-box">
          <div className="line"><span>Materials</span><span>{money(totals.materialsPrice)}</span></div>
          <div className="line"><span>Labor</span><span>{money(totals.laborPrice)}</span></div>
          {totals.feesTotal > 0 && <div className="line"><span>Fees and extras</span><span>{money(totals.feesTotal)}</span></div>}
          <div className="line grand"><span>Total, cash or check</span><span>{money(totals.cashTotal)}</span></div>
          {totals.cardTotal != null
            ? <div className="line"><span>Total by card ({estimate.card_surcharge_pct}%)</span><span>{money(totals.cardTotal)}</span></div>
            : <div className="line faint"><span>Card surcharge not set</span><span /></div>}
          <div className="line"><span>Deposit{estimate.deposit_override == null ? ', covers materials' : ''}</span><span>{money(totals.deposit)}</span></div>
          <div className="line faint" style={{ borderTop: '1px solid rgba(0,0,0,0.08)', marginTop: 6, paddingTop: 6 }}>
            <span>Your cost {money(totals.totalCost)} · margin</span><span>{money(totals.margin)} ({totals.marginPct}%)</span>
          </div>
        </div>
        <div className="card stack">
          <button className="primary" disabled={!!p.pdfBusy} onClick={() => p.onPdf('quote')}>{p.pdfBusy === 'quote' ? 'Making PDF…' : 'Download customer quote'}</button>
          <button disabled={!!p.pdfBusy} onClick={() => p.onPdf('internal')}>{p.pdfBusy === 'internal' ? 'Making PDF…' : 'Download internal sheet'}</button>
          <p className="faint">The internal sheet shows your costs, markup, and margin, and works as the order list. Never send it to the customer.</p>
        </div>
      </div>

      {p.changes.length > 0 && (
        <div className="notice mb" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
          <div className="row between">
            <strong>Prices updated since this quote</strong>
            <button className="small" onClick={p.onReprice}>Re-price at today's prices</button>
          </div>
          {p.changes.slice(0, 6).map((c, i) => (
            <div key={i} className="row between" style={{ fontSize: 13 }}>
              <span>{c.description}: {money(c.oldCost)} → {money(c.newCost)}</span>
              <span>{c.diff >= 0 ? '+' : ''}{money(c.diff)}</span>
            </div>
          ))}
          <span style={{ fontSize: 13 }}>Nothing changes on this quote unless you tap Re-price.</span>
        </div>
      )}

      <div className="card mb">
        <h2>Pricing</h2>
        <div className="grid three">
          <label className="field">Materials markup %
            <input type="number" step="0.5" inputMode="decimal" defaultValue={estimate.material_markup_pct ?? ''} key={'mm' + estimate.material_markup_pct}
              onBlur={(e) => e.target.value !== '' && Number(e.target.value) !== Number(estimate.material_markup_pct) && p.onEstimate({ material_markup_pct: Number(e.target.value) })} />
          </label>
          <label className="field">Job markup % (built into prices)
            <input type="number" step="0.5" inputMode="decimal" defaultValue={estimate.job_markup_pct} key={'jm' + estimate.job_markup_pct}
              onBlur={(e) => Number(e.target.value || 0) !== Number(estimate.job_markup_pct) && p.onEstimate({ job_markup_pct: Number(e.target.value || 0) })} />
          </label>
          <label className="field">Card surcharge %
            <input type="number" step="0.01" inputMode="decimal" placeholder="Not set" defaultValue={estimate.card_surcharge_pct ?? ''} key={'cs' + estimate.card_surcharge_pct}
              onBlur={(e) => p.onEstimate({ card_surcharge_pct: e.target.value === '' ? null : Number(e.target.value) })} />
          </label>
          <label className="field">Deposit (blank = materials)
            <input type="number" step="1" inputMode="decimal" placeholder={money(totals.materialsPrice)} defaultValue={estimate.deposit_override ?? ''} key={'do' + estimate.deposit_override}
              onBlur={(e) => p.onEstimate({ deposit_override: e.target.value === '' ? null : Number(e.target.value) })} />
          </label>
          <label className="field">Quote date
            <input type="date" value={estimate.quote_date} onChange={(e) => p.onEstimate({ quote_date: e.target.value })} />
          </label>
          <label className="field">Good until
            <input type="date" value={estimate.expires_on ?? ''} onChange={(e) => p.onEstimate({ expires_on: e.target.value || null })} />
          </label>
        </div>
        <p className="faint mt">Markups never show on the customer quote. They're folded into the materials and labor numbers.</p>
      </div>

      <div className="row between mb">
        <h2 style={{ margin: 0 }}>Line items</h2>
        <button onClick={() => setEditLine(blank(groupNames[0] ?? 'General'))}>Add a line</button>
      </div>
      {editLine && (
        <LineForm line={editLine} catalog={p.catalog} groupNames={groupNames}
          onCancel={() => setEditLine(null)}
          onSave={(l) => { p.onSaveLine(l); setEditLine(null); }}
          onDelete={editLine.id ? () => { p.onDeleteLine(editLine.id!); setEditLine(null); } : undefined} />
      )}
      {groups.length === 0 && (
        <div className="card muted mb">No lines yet. Draw areas on the Design tab and pick recipes or materials, or add a line here.</div>
      )}
      {groups.map(([name, ls], gi) => {
        const g = totals.groups.find((x) => x.name === name);
        const sp = splitGroup(name);
        const newCategory = gi === 0 || splitGroup(groups[gi - 1][0]).category !== sp.category;
        return (
          <div key={name}>
            {newCategory && sp.sub !== null && <h3 style={{ margin: '18px 2px 8px' }}>{sp.category}</h3>}
          <div className="est-group">
            <header>
              <span>{sp.sub ?? sp.category}</span>
              <span>{g ? money(g.subtotal) : money(ls.reduce((s, l) => s + linePrice(l), 0))}</span>
            </header>
            <div className="table-wrap">
              <table>
                <thead><tr><th>Item</th><th className="num">Qty</th><th className="num">Cost</th><th className="num">Markup</th><th className="num">Customer price</th></tr></thead>
                <tbody>
                  {ls.map((l, i) => (
                    <tr key={l.id ?? `a${i}`} className={l.source === 'manual' ? 'click' : ''} onClick={() => l.source === 'manual' && setEditLine(l)}>
                      <td>
                        <div>{l.description}</div>
                        <div className="faint">{l.kind === 'labor' ? 'Labor' : l.kind === 'fee' ? 'Fee' : 'Material'} · {l.source === 'manual' ? 'added by hand, tap to edit' : 'from the design'}</div>
                      </td>
                      <td className="num">{num(l.quantity)} {UNIT_LABEL[l.unit ?? ''] ?? l.unit}</td>
                      <td className="num">{money(lineCost(l))}</td>
                      <td className="num">{l.kind === 'fee' ? (l.markup_pct ? `${l.markup_pct}%` : 'none') : `${num(l.markup_pct)}%${jm !== 1 ? ' + job' : ''}`}</td>
                      <td className="num">{money(l.kind === 'fee' ? linePrice(l) : linePrice(l) * jm)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          </div>
        );
      })}

      <div className="card mt mb stack">
        <div className="row between">
          <h2 style={{ margin: 0 }}>Scope of work</h2>
          <button className="small" onClick={writeScope}>Write from design</button>
        </div>
        <textarea style={{ minHeight: 140 }} key={'sc' + (estimate.scope ?? '').length} defaultValue={estimate.scope ?? ''}
          placeholder="Describe the work so the customer remembers what was agreed."
          onBlur={(e) => e.target.value !== (estimate.scope ?? '') && p.onEstimate({ scope: e.target.value })} />
      </div>

      <TextList title="Terms and warranties" list={estimate.terms} titled onChange={(l) => setText('terms', l)} />
      <TextList title="Notes" list={estimate.notes} onChange={(l) => setText('notes', l)} />
      <TextList title="Exclusions" list={estimate.exclusions} onChange={(l) => setText('exclusions', l)} />
    </div>
  );
}

function TextList({ title, list, titled, onChange }: { title: string; list: TextEntry[]; titled?: boolean; onChange: (l: TextEntry[]) => void }) {
  const set = (i: number, patch: Partial<TextEntry>) => onChange(list.map((t, j) => (j === i ? { ...t, ...patch } : t)));
  return (
    <div className="card mb">
      <div className="row between">
        <h2 style={{ margin: 0 }}>{title}</h2>
        <button className="small" onClick={() => onChange([...list, { title: titled ? 'New term' : null, body: '', enabled: true }])}>Add</button>
      </div>
      <p className="faint">Switch any off to leave it off this quote. Edits here only change this quote.</p>
      {list.map((t, i) => (
        <div className="text-entry" key={i} style={t.enabled ? undefined : { opacity: 0.55 }}>
          <input type="checkbox" checked={t.enabled} onChange={(e) => set(i, { enabled: e.target.checked })} style={{ marginTop: 12 }} />
          <div className="body stack" style={{ gap: 6 }}>
            {titled && <input defaultValue={t.title ?? ''} key={'t' + i + t.title} style={{ fontWeight: 600 }} onBlur={(e) => e.target.value !== (t.title ?? '') && set(i, { title: e.target.value })} />}
            <textarea defaultValue={t.body} key={'b' + i + t.body.length} style={{ minHeight: 64 }} onBlur={(e) => e.target.value !== t.body && set(i, { body: e.target.value })} />
          </div>
          <button className="ghost small danger" onClick={() => onChange(list.filter((_, j) => j !== i))}>Remove</button>
        </div>
      ))}
    </div>
  );
}

function LineForm({ line, catalog, groupNames, onSave, onCancel, onDelete }: {
  line: EstimateLine; catalog: Catalog; groupNames: string[];
  onSave: (l: EstimateLine) => void; onCancel: () => void; onDelete?: () => void;
}) {
  const [l, setL] = useState<EstimateLine>(line);
  const pick = (v: string) => {
    if (v.startsWith('p:')) {
      const pi = catalog.priceItems.find((x) => x.id === v.slice(2));
      if (pi) setL({ ...l, kind: 'material', price_item_id: pi.id, labor_rate_id: null, description: pi.name + (pi.container_size ? `, ${pi.container_size}` : ''), unit: pi.unit, unit_cost: pi.cost, markup_pct: pi.markup_pct ?? catalog.settings.default_material_markup_pct });
    } else if (v.startsWith('l:')) {
      const lr = catalog.laborRates.find((x) => x.id === v.slice(2));
      if (lr) setL({ ...l, kind: 'labor', price_item_id: null, labor_rate_id: lr.id, description: lr.name, unit: lr.method === 'hourly' ? 'hour' : lr.unit, unit_cost: lr.rate, markup_pct: 0 });
    } else {
      setL({ ...l, price_item_id: null, labor_rate_id: null });
    }
  };
  return (
    <form className="card stack mb" onSubmit={(e) => { e.preventDefault(); onSave({ ...l, quantity: Number(l.quantity), unit_cost: Number(l.unit_cost), markup_pct: Number(l.markup_pct) }); }}>
      <h3>{line.id ? 'Edit line' : 'Add a line'}</h3>
      <div className="grid three">
        <label className="field">From the price list
          <select value={l.price_item_id ? `p:${l.price_item_id}` : l.labor_rate_id ? `l:${l.labor_rate_id}` : ''} onChange={(e) => pick(e.target.value)}>
            <option value="">Custom line</option>
            <optgroup label="Materials and plants">{catalog.priceItems.filter((x) => x.active).map((x) => <option key={x.id} value={`p:${x.id}`}>{x.name}{x.container_size ? `, ${x.container_size}` : ''}</option>)}</optgroup>
            <optgroup label="Labor">{catalog.laborRates.filter((x) => x.active).map((x) => <option key={x.id} value={`l:${x.id}`}>{x.name}</option>)}</optgroup>
          </select>
        </label>
        <label className="field">Kind
          <select value={l.kind} onChange={(e) => setL({ ...l, kind: e.target.value as EstimateLine['kind'] })}>
            <option value="fee">Fee or extra (delivery, dump, rental)</option>
            <option value="material">Material</option>
            <option value="labor">Labor</option>
          </select>
        </label>
        <label className="field">Space on the quote
          <input list="group-names" value={l.group_name} onChange={(e) => setL({ ...l, group_name: e.target.value })} disabled={l.kind === 'fee'} />
          <datalist id="group-names">{groupNames.map((g) => <option key={g} value={g} />)}</datalist>
        </label>
        <label className="field">Description<input required value={l.description} onChange={(e) => setL({ ...l, description: e.target.value })} placeholder="Delivery" /></label>
        <label className="field">Quantity<input type="number" step="0.01" inputMode="decimal" required value={l.quantity} onChange={(e) => setL({ ...l, quantity: e.target.value as unknown as number })} /></label>
        <label className="field">Unit
          <select value={l.unit ?? 'each'} onChange={(e) => setL({ ...l, unit: e.target.value })}>
            {UNITS.map((u) => <option key={u} value={u}>{UNIT_LABEL[u]}</option>)}
          </select>
        </label>
        <label className="field">Your cost per unit<input type="number" step="0.01" inputMode="decimal" required value={l.unit_cost} onChange={(e) => setL({ ...l, unit_cost: e.target.value as unknown as number })} /></label>
        <label className="field">Markup %<input type="number" step="0.5" inputMode="decimal" value={l.markup_pct} onChange={(e) => setL({ ...l, markup_pct: e.target.value as unknown as number })} /></label>
      </div>
      <div className="row">
        <button className="primary">Save line</button>
        <button type="button" className="ghost" onClick={onCancel}>Cancel</button>
        {onDelete && <><div style={{ flex: 1 }} /><button type="button" className="danger" onClick={onDelete}>Delete</button></>}
      </div>
    </form>
  );
}
