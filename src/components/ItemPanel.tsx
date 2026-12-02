import type { DesignItem, EstimateLine, Valve } from '../lib/types';
import type { Catalog } from '../lib/data';
import { ITEM_TYPES, NON_PRICED, typeDef, UNIT_LABEL } from '../lib/catalog';
import { linePrice, money, num } from '../lib/calc';

type Props = {
  item: DesignItem;
  catalog: Catalog;
  items: DesignItem[];
  canopyFt: number | null;
  editing: boolean;
  lines: EstimateLine[];
  onEdit: (on: boolean) => void;
  onChange: (patch: Partial<DesignItem>) => void;
  onDelete: () => void;
  onZoneHeads: (priceItemId: string | null) => void;
  onDuplicate: () => void;
  onClose: () => void;
  onCatalogChanged: () => void;
};

export default function ItemPanel({ item, catalog, items, canopyFt, editing, lines, onEdit, onChange, onDelete, onZoneHeads, onDuplicate, onClose, onCatalogChanged }: Props) {
  const def = typeDef(item.item_type);
  const priced = !NON_PRICED.has(item.item_type);
  const sameKind = ITEM_TYPES.filter((t) => t.kind === item.kind);

  const suggested = catalog.recipes.filter((r) => r.applies_to.includes(item.item_type));
  const others = catalog.recipes.filter((r) => !r.applies_to.includes(item.item_type));

  const itemChoices = catalog.priceItems.filter((p) => p.active || p.id === item.price_item_id).filter((p) => {
    if (item.item_type === 'valvebox') return p.category === 'irrigation' && /valve box/i.test(p.name);
    if (def.plant) return p.category === 'plant';
    if (item.kind === 'area') return ['material', 'hardscape', 'other'].includes(p.category);
    return true;
  });
  const chosen = item.price_item_id ? catalog.priceItems.find((p) => p.id === item.price_item_id) : null;

  return (
    <>
      <section>
        <div className="row between">
          <span className="pill" style={{ background: def.fill === 'transparent' ? 'var(--sand)' : def.fill, color: '#1f1f1c' }}>{def.label}</span>
          <button className="ghost small" onClick={onClose}>Done</button>
        </div>
        <label className="field mt">
          {item.kind === 'area' ? 'Name of this space (shows on the quote)' : 'Label (optional)'}
          <input
            key={item.id + (item.name ?? '')}
            defaultValue={item.name ?? ''}
            placeholder={item.kind === 'area' ? `Front yard ${def.label.toLowerCase()}` : 'Grouped by the area it sits in'}
            onBlur={(e) => e.target.value !== (item.name ?? '') && onChange({ name: e.target.value || null })}
          />
        </label>
        <div className="grid two mt" style={{ gap: 8 }}>
          <label className="field">Type
            <select value={item.item_type} onChange={(e) => onChange({ item_type: e.target.value })}>
              {sameKind.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
            </select>
          </label>
          <label className="field">Status
            <select value={item.phase} onChange={(e) => onChange({ phase: e.target.value as DesignItem['phase'] })}>
              <option value="proposed">Proposed (new)</option>
              <option value="existing">Existing (already there)</option>
            </select>
          </label>
        </div>
      </section>

      {item.kind === 'area' && (
        <section>
          <div className="row between">
            <div>
              <div style={{ fontSize: 22, fontWeight: 700 }}>{num(item.area_sqft ?? 0, 0)} sq ft</div>
              <div className="faint">{num(item.perimeter_ft ?? 0, 0)} ft of edge</div>
            </div>
            <button className={editing ? 'primary' : ''} onClick={() => onEdit(!editing)}>{editing ? 'Done editing' : 'Edit shape'}</button>
          </div>
          {editing && <p className="faint mt">Drag the corners. Drag a middle handle to add a corner. Square footage updates as you go.</p>}
        </section>
      )}

      {item.kind === 'line' && (
        <section>
          <div className="row between">
            <div>
              <div style={{ fontSize: 22, fontWeight: 700 }}>{num(item.perimeter_ft ?? 0, 0)} ft</div>
              <div className="faint">Length of line</div>
            </div>
            <button className={editing ? 'primary' : ''} onClick={() => onEdit(!editing)}>{editing ? 'Done editing' : 'Edit line'}</button>
          </div>
          {editing && <p className="faint mt">Drag the points. Drag a middle handle to add a bend. Length updates as you go.</p>}
        </section>
      )}

      {item.item_type === 'valvebox' && (() => {
        const valves = item.valves ?? [];
        const valveChoices = catalog.priceItems.filter((p) => p.active && p.category === 'irrigation' && /valve/i.test(p.name) && !/box|lid/i.test(p.name));
        const zones = items.filter((z) => z.item_type === 'sprinkler_zone');
        const nextStation = Math.max(0, ...items.flatMap((b) => (b.valves ?? []).map((v) => v.station))) + 1;
        const set = (next: Valve[]) => onChange({ valves: next });
        return (
          <section>
            <div className="row between">
              <h3>Valves in this box</h3>
              <button className="small primary" onClick={() => set([...valves, {
                station: nextStation,
                price_item_id: valves[valves.length - 1]?.price_item_id ?? null,
                zone_id: null,
              }])}>Add valve</button>
            </div>
            {valves.length === 0 && <p className="faint mt">No valves yet. Add one for each station on this manifold.</p>}
            {valves.map((v, i) => (
              <div className="valve-row" key={i}>
                <label className="field">Station
                  <input type="number" min={1} inputMode="numeric" defaultValue={v.station} key={`st${i}${v.station}`}
                    onBlur={(e) => { const n = Math.max(1, Math.round(Number(e.target.value) || 1)); if (n !== v.station) set(valves.map((x, j) => (j === i ? { ...x, station: n } : x))); }} />
                </label>
                <label className="field">Valve
                  <select value={v.price_item_id ?? ''} onChange={(e) => set(valves.map((x, j) => (j === i ? { ...x, price_item_id: e.target.value || null } : x)))}>
                    <option value="">Pick a valve</option>
                    {valveChoices.map((p) => <option key={p.id} value={p.id}>{p.name} · {money(p.cost)}</option>)}
                  </select>
                </label>
                <button className="ghost small danger" aria-label="Remove valve" onClick={() => set(valves.filter((_, j) => j !== i))}>✕</button>
                {zones.length > 0 && (
                  <label className="field" style={{ gridColumn: '1 / -1' }}>Runs which zone (optional)
                    <select value={v.zone_id ?? ''} onChange={(e) => set(valves.map((x, j) => (j === i ? { ...x, zone_id: e.target.value || null } : x)))}>
                      <option value="">Not linked</option>
                      {zones.map((z) => <option key={z.id} value={z.id}>{z.name || 'Zone'}</option>)}
                    </select>
                  </label>
                )}
              </div>
            ))}
          </section>
        );
      })()}

      {item.item_type === 'sprinkler_zone' && (() => {
        const heads = items.filter((h) => h.zone_id === item.id && h.item_type === 'sprinkler');
        const common = heads.length && heads.every((h) => h.price_item_id === heads[0].price_item_id) ? heads[0].price_item_id : '';
        const headChoices = catalog.priceItems.filter((p) => p.active && p.category === 'irrigation' && /rotor|spray|sprinkler|head/i.test(p.name));
        return (
          <section>
            <div style={{ fontSize: 22, fontWeight: 700 }}>{heads.length} heads</div>
            <div className="faint">Set at {num(item.spacing_ft ?? 0, 1)} ft apart. Drag a head to move it, or select it and delete it.</div>
            <label className="field mt">Head type for the whole zone
              <select value={common ?? ''} onChange={(e) => onZoneHeads(e.target.value || null)}>
                <option value="">{heads.length && common === '' && heads.some((h) => h.price_item_id) ? 'Mixed' : 'None yet'}</option>
                {headChoices.map((p) => <option key={p.id} value={p.id}>{p.name} · {money(p.cost)}</option>)}
              </select>
            </label>
          </section>
        );
      })()}

      {item.item_type === 'sprinkler_line' && (
        <section>
          <label className="field">Feeds which zone (so it groups with that zone)
            <select value={item.parent_zone_id ?? ''} onChange={(e) => onChange({ parent_zone_id: e.target.value || null })}>
              <option value="">Not linked (shows as Pipe)</option>
              {items.filter((z) => z.item_type === 'sprinkler_zone').map((z) => <option key={z.id} value={z.id}>{z.name || 'Zone'}</option>)}
            </select>
          </label>
        </section>
      )}

      {item.kind === 'point' && item.item_type !== 'valvebox' && (
        <section>
          <label className="field">How many at this spot
            <div className="row" style={{ gap: 6 }}>
              <button className="icon" onClick={() => onChange({ quantity: Math.max(1, item.quantity - 1) })} aria-label="Fewer">−</button>
              <input type="number" min={1} inputMode="numeric" style={{ width: 80, textAlign: 'center' }} value={item.quantity}
                onChange={(e) => onChange({ quantity: Math.max(1, Math.round(Number(e.target.value) || 1)) })} />
              <button className="icon" onClick={() => onChange({ quantity: item.quantity + 1 })} aria-label="More">+</button>
            </div>
          </label>
          {def.plant && (
            <label className="field mt">Mature width on the drawing (ft)
              <input type="number" step="0.5" inputMode="decimal" placeholder={canopyFt ? String(canopyFt) : ''}
                defaultValue={item.size_ft ?? ''} key={item.id + 'sz'}
                onBlur={(e) => onChange({ size_ft: e.target.value === '' ? null : Number(e.target.value) })} />
              <span className="faint">Blank uses the plant's mature width from the price list.</span>
            </label>
          )}
        </section>
      )}

      {priced && item.phase === 'proposed' && (
        <section>
          <h3>{def.plant ? 'Plant' : 'What goes here'}</h3>
          {item.kind !== 'point' && (
            <label className="field">Recipe
              <select value={item.recipe_id ?? ''} onChange={(e) => onChange({ recipe_id: e.target.value || null })}
                style={!item.recipe_id && suggested.length ? { borderColor: 'var(--green)' } : undefined}>
                <option value="">{suggested.length ? `Pick one (${suggested.length} suggested)` : 'None'}</option>
                {suggested.length > 0 && <optgroup label="Suggested">{suggested.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</optgroup>}
                {others.length > 0 && <optgroup label="Other recipes">{others.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</optgroup>}
              </select>
            </label>
          )}
          <label className="field mt">{item.kind !== 'point' ? (item.kind === 'line' ? 'Or a single pipe (priced per foot)' : 'Or a single material') : def.plant ? 'Species and size' : item.item_type === 'valvebox' ? 'Valve box (lid included)' : 'Item'}
            <select value={item.price_item_id ?? ''} onChange={(e) => onChange({ price_item_id: e.target.value || null })}>
              <option value="">None</option>
              {itemChoices.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}{p.container_size ? `, ${p.container_size}` : ''} · {money(p.cost)}/{UNIT_LABEL[p.unit]}
                </option>
              ))}
            </select>
          </label>
          {chosen?.species && <p className="faint mt">{chosen.species}{chosen.mature_width_ft ? ` · ${chosen.mature_width_ft} ft mature width` : ''}</p>}
          {itemChoices.length === 0 && catalog.recipes.length === 0 && (
            <p className="faint mt">No prices yet. Add them on the Prices page, then <a href="#" onClick={(e) => { e.preventDefault(); onCatalogChanged(); }}>refresh</a>.</p>
          )}
          {lines.length > 0 && (
            <div className="mt">
              {lines.map((l, i) => (
                <div key={i} className="row between" style={{ padding: '3px 0', fontSize: 13 }}>
                  <span>{l.description} <span className="faint">× {num(l.quantity)} {UNIT_LABEL[l.unit ?? ''] ?? l.unit}</span></span>
                  <span style={{ fontVariantNumeric: 'tabular-nums' }}>{money(linePrice(l))}</span>
                </div>
              ))}
            </div>
          )}
          {item.kind === 'point' && lines.length === 0 && item.price_item_id && (
            <p className="faint mt">This plant is combined with matching plants in the same space on the estimate.</p>
          )}
        </section>
      )}

      <section className="row">
        <button onClick={onDuplicate}>Duplicate</button>
        <div style={{ flex: 1 }} />
        <button className="danger" onClick={() => { if (window.confirm('Remove this from the design?')) onDelete(); }}>Delete</button>
      </section>
    </>
  );
}
