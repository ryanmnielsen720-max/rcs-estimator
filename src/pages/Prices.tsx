import { useMemo, useState } from 'react';
import { supabase, must } from '../lib/supabase';
import { useCatalog } from '../lib/data';
import { CATEGORIES, UNITS, UNIT_LABEL, ITEM_TYPES } from '../lib/catalog';
import { money } from '../lib/calc';
import type { LaborRate, PriceItem, Recipe, RecipeItem, Vendor } from '../lib/types';

type Tab = 'items' | 'vendors' | 'labor' | 'recipes';

export default function Prices() {
  const { catalog, error, reload } = useCatalog();
  const [tab, setTab] = useState<Tab>('items');
  const [err, setErr] = useState<string | null>(null);

  async function run(fn: () => Promise<unknown>) {
    setErr(null);
    try { await fn(); reload(); } catch (e) { setErr((e as Error).message); }
  }

  if (!catalog) return <div className="page">{error ? <div className="error">{error}</div> : 'Loading…'}</div>;

  return (
    <div className="page">
      <h1 className="mb">Prices</h1>
      <div className="tabs">
        {([['items', 'Materials and plants'], ['vendors', 'Vendors'], ['labor', 'Labor rates'], ['recipes', 'Recipes']] as const).map(([k, l]) => (
          <button key={k} className={tab === k ? 'active' : ''} onClick={() => setTab(k)}>{l}</button>
        ))}
      </div>
      {(err || error) && <div className="error mb">{err || error}</div>}
      {tab === 'items' && <ItemsTab items={catalog.priceItems} vendors={catalog.vendors} run={run} />}
      {tab === 'vendors' && <VendorsTab vendors={catalog.vendors} run={run} />}
      {tab === 'labor' && <LaborTab rates={catalog.laborRates} run={run} />}
      {tab === 'recipes' && <RecipesTab recipes={catalog.recipes} items={catalog.priceItems} rates={catalog.laborRates} run={run} />}
    </div>
  );
}

type Run = (fn: () => Promise<unknown>) => Promise<void>;

/* ---------------- materials and plants ---------------- */

const blankItem = {
  name: '', category: 'material', unit: 'each', cost: '', markup_pct: '', vendor_id: '',
  species: '', container_size: '', mature_width_ft: '', tons_per_cuyd: '', sku: '', tier_group: '', tier_min_qty: '', notes: '',
};

function ItemsTab({ items, vendors, run }: { items: PriceItem[]; vendors: Vendor[]; run: Run }) {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('all');
  const [edit, setEdit] = useState<(typeof blankItem & { id?: string }) | null>(null);
  const vendorName = useMemo(() => new Map(vendors.map((v) => [v.id, v.name])), [vendors]);

  const shown = items.filter((i) =>
    (cat === 'all' || i.category === cat) &&
    (!q || [i.name, i.species, i.sku, vendorName.get(i.vendor_id ?? '')].some((v) => v?.toLowerCase().includes(q.toLowerCase()))));

  function open(i?: PriceItem) {
    setEdit(i ? {
      id: i.id, name: i.name, category: i.category, unit: i.unit, cost: String(i.cost),
      markup_pct: i.markup_pct == null ? '' : String(i.markup_pct), vendor_id: i.vendor_id ?? '',
      species: i.species ?? '', container_size: i.container_size ?? '',
      mature_width_ft: i.mature_width_ft == null ? '' : String(i.mature_width_ft),
      tons_per_cuyd: i.tons_per_cuyd == null ? '' : String(i.tons_per_cuyd), sku: i.sku ?? '', tier_group: i.tier_group ?? '',
      tier_min_qty: i.tier_min_qty == null ? '' : String(i.tier_min_qty), notes: i.notes ?? '',
    } : { ...blankItem });
  }

  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!edit) return;
    const n = (v: string) => (v.trim() === '' ? null : Number(v));
    const row = {
      name: edit.name.trim(), category: edit.category, unit: edit.unit, cost: Number(edit.cost || 0),
      markup_pct: n(edit.markup_pct), vendor_id: edit.vendor_id || null,
      species: edit.species || null, container_size: edit.container_size || null,
      mature_width_ft: n(edit.mature_width_ft), tons_per_cuyd: n(edit.tons_per_cuyd),
      sku: edit.sku || null, notes: edit.notes || null,
      tier_group: edit.tier_group.trim() || null, tier_min_qty: edit.tier_group.trim() ? (n(edit.tier_min_qty) ?? 0) : null,
    };
    run(async () => {
      if (edit.id) must(await supabase.from('price_items').update(row).eq('id', edit.id).select());
      else must(await supabase.from('price_items').insert(row).select());
      setEdit(null);
    });
  }

  function remove(id: string) {
    if (!window.confirm('Delete this item? Saved estimates keep their prices.')) return;
    run(async () => {
      const r = await supabase.from('price_items').delete().eq('id', id);
      if (r.error) {
        // Used in a recipe: hide it instead of deleting
        must(await supabase.from('price_items').update({ active: false }).eq('id', id).select());
      }
      setEdit(null);
    });
  }

  const isPlant = edit?.category === 'plant';

  return (
    <>
      <div className="row mb">
        <input style={{ flex: 1, minWidth: 200 }} placeholder="Search items" value={q} onChange={(e) => setQ(e.target.value)} />
        <select style={{ width: 170 }} value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="all">All categories</option>
          {CATEGORIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select>
        <button className="primary" onClick={() => open()}>Add item</button>
      </div>

      {edit && (
        <form className="card stack mb" onSubmit={save}>
          <h2>{edit.id ? 'Edit item' : 'New item'}</h2>
          <div className="grid three">
            <label className="field">Name<input required autoFocus value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="Belgard Holland pavers" /></label>
            <label className="field">Category
              <select value={edit.category} onChange={(e) => setEdit({ ...edit, category: e.target.value })}>
                {CATEGORIES.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </label>
            <label className="field">Vendor
              <select value={edit.vendor_id} onChange={(e) => setEdit({ ...edit, vendor_id: e.target.value })}>
                <option value="">None</option>
                {vendors.map((v) => <option key={v.id} value={v.id}>{v.name}</option>)}
              </select>
            </label>
            <label className="field">Sold by
              <select value={edit.unit} onChange={(e) => setEdit({ ...edit, unit: e.target.value })}>
                {UNITS.map((u) => <option key={u} value={u}>{UNIT_LABEL[u]}</option>)}
              </select>
            </label>
            <label className="field">Your cost per {UNIT_LABEL[edit.unit]}
              <input type="number" step="0.01" min="0" inputMode="decimal" required value={edit.cost} onChange={(e) => setEdit({ ...edit, cost: e.target.value })} />
            </label>
            <label className="field">Markup % (blank uses job default)
              <input type="number" step="0.1" inputMode="decimal" value={edit.markup_pct} onChange={(e) => setEdit({ ...edit, markup_pct: e.target.value })} />
            </label>
            {isPlant && <>
              <label className="field">Species<input value={edit.species} onChange={(e) => setEdit({ ...edit, species: e.target.value })} placeholder="Acer rubrum" /></label>
              <label className="field">Container size<input value={edit.container_size} onChange={(e) => setEdit({ ...edit, container_size: e.target.value })} placeholder="5 gal" /></label>
              <label className="field">Mature width (ft)<input type="number" step="0.5" inputMode="decimal" value={edit.mature_width_ft} onChange={(e) => setEdit({ ...edit, mature_width_ft: e.target.value })} /></label>
            </>}
            {edit.unit === 'ton' && (
              <label className="field">Tons per cubic yard<input type="number" step="0.01" inputMode="decimal" value={edit.tons_per_cuyd} onChange={(e) => setEdit({ ...edit, tons_per_cuyd: e.target.value })} placeholder="1.4" /></label>
            )}
            <label className="field">SKU<input value={edit.sku} onChange={(e) => setEdit({ ...edit, sku: e.target.value })} /></label>
            <label className="field">Volume tier group (optional)<input value={edit.tier_group} onChange={(e) => setEdit({ ...edit, tier_group: e.target.value })} placeholder="Same name on every tier" /></label>
            {edit.tier_group.trim() && (
              <label className="field">Tier starts at (quantity)<input type="number" step="1" inputMode="decimal" value={edit.tier_min_qty} onChange={(e) => setEdit({ ...edit, tier_min_qty: e.target.value })} /></label>
            )}
          </div>
          <label className="field">Notes<input value={edit.notes} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} /></label>
          <div className="row">
            <button className="primary">Save</button>
            <button type="button" className="ghost" onClick={() => setEdit(null)}>Cancel</button>
            {edit.id && <><div style={{ flex: 1 }} /><button type="button" className="danger" onClick={() => remove(edit.id!)}>Delete</button></>}
          </div>
        </form>
      )}

      <div className="card table-wrap" style={{ padding: 0 }}>
        <table>
          <thead><tr><th>Item</th><th>Vendor</th><th>Unit</th><th className="num">Cost</th><th className="num">Markup</th><th>Updated</th></tr></thead>
          <tbody>
            {shown.length === 0 && <tr><td colSpan={6} className="muted">{items.length ? 'No matches.' : 'No items yet. Add your vendor prices here.'}</td></tr>}
            {shown.map((i) => (
              <tr key={i.id} className="click" onClick={() => open(i)} style={i.active ? undefined : { opacity: 0.5 }}>
                <td>
                  <div style={{ fontWeight: 500 }}>{i.name}{i.container_size ? `, ${i.container_size}` : ''}</div>
                  <div className="faint">{CATEGORIES.find((c) => c[0] === i.category)?.[1]}{i.species ? ` · ${i.species}` : ''}{!i.active ? ' · hidden' : ''}</div>
                </td>
                <td>{vendorName.get(i.vendor_id ?? '') ?? <span className="faint">None</span>}</td>
                <td>{UNIT_LABEL[i.unit]}</td>
                <td className="num">{money(i.cost)}</td>
                <td className="num">{i.markup_pct == null ? <span className="faint">default</span> : `${i.markup_pct}%`}</td>
                <td className="faint">{new Date(i.updated_at).toLocaleDateString()}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/* ---------------- vendors ---------------- */

function VendorsTab({ vendors, run }: { vendors: Vendor[]; run: Run }) {
  const [edit, setEdit] = useState<Partial<Vendor> | null>(null);
  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!edit) return;
    const row = { name: edit.name?.trim(), contact_name: edit.contact_name || null, phone: edit.phone || null, email: edit.email || null, notes: edit.notes || null };
    run(async () => {
      if (edit.id) must(await supabase.from('vendors').update(row).eq('id', edit.id).select());
      else must(await supabase.from('vendors').insert(row).select());
      setEdit(null);
    });
  }
  return (
    <>
      <div className="row between mb"><span className="muted">Local suppliers you buy from.</span><button className="primary" onClick={() => setEdit({})}>Add vendor</button></div>
      {edit && (
        <form className="card stack mb" onSubmit={save}>
          <div className="grid two">
            <label className="field">Name<input required autoFocus value={edit.name ?? ''} onChange={(e) => setEdit({ ...edit, name: e.target.value })} /></label>
            <label className="field">Contact<input value={edit.contact_name ?? ''} onChange={(e) => setEdit({ ...edit, contact_name: e.target.value })} /></label>
            <label className="field">Phone<input type="tel" value={edit.phone ?? ''} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} /></label>
            <label className="field">Email<input type="email" value={edit.email ?? ''} onChange={(e) => setEdit({ ...edit, email: e.target.value })} /></label>
          </div>
          <label className="field">Notes<input value={edit.notes ?? ''} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} /></label>
          <div className="row">
            <button className="primary">Save</button>
            <button type="button" className="ghost" onClick={() => setEdit(null)}>Cancel</button>
            {edit.id && <><div style={{ flex: 1 }} /><button type="button" className="danger" onClick={() => {
              if (window.confirm('Delete this vendor? Its items stay, with no vendor.')) run(async () => { must(await supabase.from('vendors').delete().eq('id', edit.id!).select()); setEdit(null); });
            }}>Delete</button></>}
          </div>
        </form>
      )}
      <div className="card" style={{ padding: 0 }}>
        {vendors.length === 0 && <div className="list-item muted">No vendors yet.</div>}
        {vendors.map((v) => (
          <div key={v.id} className="list-item" style={{ cursor: 'pointer' }} onClick={() => setEdit(v)}>
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 600 }}>{v.name}</div>
              <div className="faint">{[v.contact_name, v.phone, v.email].filter(Boolean).join(' · ')}</div>
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

/* ---------------- labor rates ---------------- */

function LaborTab({ rates, run }: { rates: LaborRate[]; run: Run }) {
  const [edit, setEdit] = useState<{ id?: string; name: string; method: 'hourly' | 'per_unit'; rate: string; unit: string; notes: string } | null>(null);
  function save(e: React.FormEvent) {
    e.preventDefault();
    if (!edit) return;
    const row = { name: edit.name.trim(), method: edit.method, rate: Number(edit.rate || 0), unit: edit.method === 'hourly' ? 'hour' : edit.unit, notes: edit.notes || null };
    run(async () => {
      if (edit.id) must(await supabase.from('labor_rates').update(row).eq('id', edit.id).select());
      else must(await supabase.from('labor_rates').insert(row).select());
      setEdit(null);
    });
  }
  return (
    <>
      <div className="row between mb">
        <span className="muted">Crew hourly rates and per-unit install prices. Either can be used on any estimate.</span>
        <button className="primary" onClick={() => setEdit({ name: '', method: 'hourly', rate: '', unit: 'sqft', notes: '' })}>Add labor rate</button>
      </div>
      {edit && (
        <form className="card stack mb" onSubmit={save}>
          <div className="grid three">
            <label className="field">Name<input required autoFocus value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="Sod install" /></label>
            <label className="field">Charged by
              <select value={edit.method} onChange={(e) => setEdit({ ...edit, method: e.target.value as 'hourly' | 'per_unit' })}>
                <option value="hourly">Hours × crew rate</option>
                <option value="per_unit">Flat price per unit</option>
              </select>
            </label>
            {edit.method === 'per_unit' && (
              <label className="field">Unit
                <select value={edit.unit} onChange={(e) => setEdit({ ...edit, unit: e.target.value })}>
                  {UNITS.filter((u) => u !== 'hour').map((u) => <option key={u} value={u}>{UNIT_LABEL[u]}</option>)}
                </select>
              </label>
            )}
            <label className="field">{edit.method === 'hourly' ? 'Rate per hour' : `Price per ${UNIT_LABEL[edit.unit]}`}
              <input type="number" step="0.01" min="0" inputMode="decimal" required value={edit.rate} onChange={(e) => setEdit({ ...edit, rate: e.target.value })} />
            </label>
          </div>
          <label className="field">Notes<input value={edit.notes} onChange={(e) => setEdit({ ...edit, notes: e.target.value })} /></label>
          <div className="row">
            <button className="primary">Save</button>
            <button type="button" className="ghost" onClick={() => setEdit(null)}>Cancel</button>
            {edit.id && <><div style={{ flex: 1 }} /><button type="button" className="danger" onClick={() => {
              if (window.confirm('Delete this labor rate?')) run(async () => {
                const r = await supabase.from('labor_rates').delete().eq('id', edit.id!);
                if (r.error) must(await supabase.from('labor_rates').update({ active: false }).eq('id', edit.id!).select());
                setEdit(null);
              });
            }}>Delete</button></>}
          </div>
        </form>
      )}
      <div className="card table-wrap" style={{ padding: 0 }}>
        <table>
          <thead><tr><th>Labor</th><th>Charged by</th><th className="num">Rate</th></tr></thead>
          <tbody>
            {rates.length === 0 && <tr><td colSpan={3} className="muted">No labor rates yet.</td></tr>}
            {rates.map((r) => (
              <tr key={r.id} className="click" style={r.active ? undefined : { opacity: 0.5 }} onClick={() => setEdit({ id: r.id, name: r.name, method: r.method, rate: String(r.rate), unit: r.unit, notes: r.notes ?? '' })}>
                <td style={{ fontWeight: 500 }}>{r.name}</td>
                <td>{r.method === 'hourly' ? 'Hourly' : `Per ${UNIT_LABEL[r.unit] ?? r.unit}`}</td>
                <td className="num">{money(r.rate)}{r.method === 'hourly' ? ' / hr' : ` / ${UNIT_LABEL[r.unit] ?? r.unit}`}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

/* ---------------- recipes ---------------- */

const BASIS_LABEL: Record<string, string> = {
  area: 'Square feet of the area',
  volume: 'Square feet × depth (cu yd)',
  perimeter: 'Edge length (lin ft)',
  count: 'Number of items placed',
  fixed: 'Fixed amount',
};

function RecipesTab({ recipes, items, rates, run }: { recipes: Recipe[]; items: PriceItem[]; rates: LaborRate[]; run: Run }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const activeItems = items.filter((i) => i.active);
  const activeRates = rates.filter((r) => r.active);

  function addRecipe(e: React.FormEvent) {
    e.preventDefault();
    run(async () => {
      const r = must(await supabase.from('recipes').insert({ name: newName.trim() }).select().single()) as Recipe;
      setNewName('');
      setOpenId(r.id);
    });
  }

  return (
    <>
      <p className="muted mb">
        A recipe is a reusable bundle, like a standard paver patio. Drop it on any outline and the app works out every
        material and labor line from the square footage, edge length, and depth.
      </p>
      <form className="row mb" onSubmit={addRecipe}>
        <input style={{ flex: 1, minWidth: 220 }} required placeholder="New recipe name, like Paver patio, standard" value={newName} onChange={(e) => setNewName(e.target.value)} />
        <button className="primary">Add recipe</button>
      </form>
      {(activeItems.length === 0 || activeRates.length === 0) && (
        <div className="notice mb">Add some materials and labor rates first, then build recipes from them.</div>
      )}
      <div className="stack">
        {recipes.length === 0 && <div className="card muted">No recipes yet.</div>}
        {recipes.map((r) => (
          <RecipeCard key={r.id} recipe={r} open={openId === r.id} onToggle={() => setOpenId(openId === r.id ? null : r.id)}
            items={activeItems} rates={activeRates} run={run} />
        ))}
      </div>
    </>
  );
}

function RecipeCard({ recipe, open, onToggle, items, rates, run }: {
  recipe: Recipe; open: boolean; onToggle: () => void; items: PriceItem[]; rates: LaborRate[]; run: Run;
}) {
  const rows = [...(recipe.recipe_items ?? [])].sort((a, b) => a.sort - b.sort);
  const itemName = new Map(items.map((i) => [i.id, i]));
  const rateName = new Map(rates.map((r) => [r.id, r]));
  const areaTypes = ITEM_TYPES.filter((t) => !['property', 'house'].includes(t.key));

  function updateRecipe(patch: Partial<Recipe>) {
    run(async () => { must(await supabase.from('recipes').update(patch).eq('id', recipe.id).select()); });
  }
  function updateRow(row: RecipeItem, patch: Partial<RecipeItem>) {
    run(async () => { must(await supabase.from('recipe_items').update(patch).eq('id', row.id).select()); });
  }
  function addRow(kind: 'material' | 'labor') {
    const first = kind === 'material' ? items[0] : rates[0];
    if (!first) return;
    run(async () => {
      must(await supabase.from('recipe_items').insert({
        recipe_id: recipe.id, kind,
        price_item_id: kind === 'material' ? first.id : null,
        labor_rate_id: kind === 'labor' ? first.id : null,
        basis: 'area', factor: 1, sort: rows.length,
      }).select());
    });
  }

  return (
    <div className="card">
      <div className="row between" style={{ cursor: 'pointer' }} onClick={onToggle}>
        <div>
          <div style={{ fontWeight: 600 }}>{recipe.name}</div>
          <div className="faint">{rows.length} lines{recipe.applies_to.length ? ` · for ${recipe.applies_to.join(', ')}` : ''}</div>
        </div>
        <span className="faint">{open ? 'Close' : 'Edit'}</span>
      </div>
      {open && (
        <div className="stack mt">
          <div className="grid two">
            <label className="field">Name<input defaultValue={recipe.name} onBlur={(e) => e.target.value.trim() && e.target.value !== recipe.name && updateRecipe({ name: e.target.value.trim() })} /></label>
            <label className="field">Suggest for
              <select multiple value={recipe.applies_to} style={{ minHeight: 96 }}
                onChange={(e) => updateRecipe({ applies_to: [...e.target.selectedOptions].map((o) => o.value) })}>
                {areaTypes.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
              </select>
            </label>
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Line</th><th>Calculated from</th><th>Factor</th><th>Depth (in)</th><th>Waste %</th><th /></tr></thead>
              <tbody>
                {rows.length === 0 && <tr><td colSpan={6} className="muted">Add materials and labor below.</td></tr>}
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td style={{ minWidth: 200 }}>
                      {row.kind === 'material' ? (
                        <select value={row.price_item_id ?? ''} onChange={(e) => updateRow(row, { price_item_id: e.target.value })}>
                          {items.map((i) => <option key={i.id} value={i.id}>{i.name}{i.container_size ? `, ${i.container_size}` : ''} ({UNIT_LABEL[i.unit]})</option>)}
                        </select>
                      ) : (
                        <select value={row.labor_rate_id ?? ''} onChange={(e) => updateRow(row, { labor_rate_id: e.target.value })}>
                          {rates.map((r) => <option key={r.id} value={r.id}>Labor: {r.name}</option>)}
                        </select>
                      )}
                      <div className="faint">
                        {row.kind === 'material'
                          ? `Sold by ${UNIT_LABEL[itemName.get(row.price_item_id ?? '')?.unit ?? 'each']}`
                          : rateName.get(row.labor_rate_id ?? '')?.method === 'hourly' ? 'Factor = hours per unit' : 'Factor = units charged per unit'}
                      </div>
                    </td>
                    <td style={{ minWidth: 190 }}>
                      <select value={row.basis} onChange={(e) => updateRow(row, { basis: e.target.value as RecipeItem['basis'] })}>
                        {Object.entries(BASIS_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
                      </select>
                    </td>
                    <td style={{ width: 100 }}><input type="number" step="0.0001" inputMode="decimal" defaultValue={row.factor} onBlur={(e) => Number(e.target.value) !== Number(row.factor) && updateRow(row, { factor: Number(e.target.value) })} /></td>
                    <td style={{ width: 90 }}>
                      {row.basis === 'volume'
                        ? <input type="number" step="0.25" inputMode="decimal" defaultValue={row.depth_in ?? ''} onBlur={(e) => updateRow(row, { depth_in: e.target.value === '' ? null : Number(e.target.value) })} />
                        : <span className="faint">n/a</span>}
                    </td>
                    <td style={{ width: 90 }}><input type="number" step="1" inputMode="decimal" defaultValue={row.waste_pct} onBlur={(e) => Number(e.target.value) !== Number(row.waste_pct) && updateRow(row, { waste_pct: Number(e.target.value || 0) })} /></td>
                    <td><button className="ghost small danger" onClick={() => run(async () => { must(await supabase.from('recipe_items').delete().eq('id', row.id).select()); })}>Remove</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="faint">
            Examples: pavers sold by sq ft use “Square feet” with factor 1 and 5% waste. Base gravel sold by the ton uses
            “Square feet × depth” at 4 inches; set tons per cubic yard on the item. Edging uses “Edge length.” Hourly labor
            at 0.02 means 2 hours per 100 sq ft.
          </div>
          <div className="row">
            <button onClick={() => addRow('material')} disabled={!items.length}>Add material</button>
            <button onClick={() => addRow('labor')} disabled={!rates.length}>Add labor</button>
            <div style={{ flex: 1 }} />
            <button className="danger" onClick={() => {
              if (window.confirm(`Delete the ${recipe.name} recipe?`)) run(async () => { must(await supabase.from('recipes').delete().eq('id', recipe.id).select()); });
            }}>Delete recipe</button>
          </div>
        </div>
      )}
    </div>
  );
}
