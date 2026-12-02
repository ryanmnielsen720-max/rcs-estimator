import type {
  DesignItem, EstimateLine, LaborRate, PriceItem, Recipe, RecipeItem, Basis,
} from './types';
import { NON_PRICED, typeDef } from './catalog';
import { containingArea } from './geo';

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Raw quantity for one recipe row against one drawn item, before waste and rounding. */
export function baseQuantity(
  basis: Basis, factor: number, depthIn: number | null,
  item: { area_sqft: number | null; perimeter_ft: number | null; quantity: number },
): number {
  const area = item.area_sqft ?? 0;
  const perim = item.perimeter_ft ?? 0;
  switch (basis) {
    case 'area': return area * factor;
    // square feet x depth -> cubic yards, then factor (1 = cu yd, or tons per cu yd for tonnage)
    case 'volume': return ((area * ((depthIn ?? 0) / 12)) / 27) * factor;
    case 'perimeter': return perim * factor;
    case 'count': return (item.quantity || 1) * factor;
    case 'fixed': return factor;
  }
}

/** Round up to sensible order sizes so we never come up short. */
export function roundForUnit(qty: number, unit: string | null): number {
  if (qty <= 0) return 0;
  switch (unit) {
    case 'cuyd':
    case 'ton':
      return Math.ceil(qty * 4) / 4; // quarter yard or quarter ton
    case 'hour':
      return Math.ceil(qty * 4) / 4; // quarter hour
    case 'sqft':
    case 'lf':
      return Math.ceil(qty);
    default:
      return Math.ceil(qty - 1e-9);
  }
}

export type PricingContext = {
  priceItems: Map<string, PriceItem>;
  laborRates: Map<string, LaborRate>;
  recipes: Map<string, Recipe>;
  /** Locked unit costs already on this estimate, keyed by price item or labor rate id */
  lockedCosts: Map<string, number>;
  materialMarkupPct: number;
};

/** "1–3" or "1, 2, 5" from a list of station numbers */
export function stationLabel(stations: number[]): string {
  const s = [...new Set(stations)].filter((n) => n > 0).sort((a, b) => a - b);
  if (!s.length) return '';
  const out: string[] = [];
  let i = 0;
  while (i < s.length) {
    let j = i;
    while (j + 1 < s.length && s[j + 1] === s[j] + 1) j++;
    out.push(j - i >= 2 ? `${s[i]}–${s[j]}` : s.slice(i, j + 1).join(', '));
    i = j + 1;
  }
  return out.join(', ');
}

export function areaLabel(item: DesignItem): string {
  return (item.name && item.name.trim()) || typeDef(item.item_type).label;
}

/* ---------- grouping: by type of work, then by zone or space ---------- */

export const GROUP_SEP = ' › ';
const CATEGORY_ORDER = ['Lawn & sod', 'Plants & beds', 'Hardscape', 'Irrigation', 'Lighting', 'Water features', 'Site', 'Fees and extras'];

export function categoryFor(itemType: string): string {
  if (itemType === 'lawn') return 'Lawn & sod';
  switch (typeDef(itemType).layer) {
    case 'planting': return 'Plants & beds';
    case 'hardscape': return 'Hardscape';
    case 'irrigation': return 'Irrigation';
    case 'lighting': return 'Lighting';
    case 'water': return 'Water features';
    default: return 'Site';
  }
}

export function splitGroup(name: string): { category: string; sub: string | null } {
  const i = name.indexOf(GROUP_SEP);
  return i < 0 ? { category: name, sub: null } : { category: name.slice(0, i), sub: name.slice(i + GROUP_SEP.length) };
}

/** Sort groups by type of work, then name. */
export function compareGroups(a: string, b: string): number {
  const ca = splitGroup(a).category, cb = splitGroup(b).category;
  const ia = CATEGORY_ORDER.indexOf(ca), ib = CATEGORY_ORDER.indexOf(cb);
  const ra = ia < 0 ? CATEGORY_ORDER.length - 1.5 : ia, rb = ib < 0 ? CATEGORY_ORDER.length - 1.5 : ib;
  return ra - rb || a.localeCompare(b, undefined, { numeric: true });
}

const zoneName = (z: DesignItem | undefined) => (z?.name && z.name.trim()) || 'Zone';

/** The group a design item belongs to on the estimate: type of work, then zone or space. */
export function groupNameFor(item: DesignItem, all: DesignItem[] = [], valveZoneId?: string | null): string {
  const category = categoryFor(item.item_type);
  const find = (id: string | null | undefined) => (id ? all.find((i) => i.id === id) : undefined);
  let sub: string | null = null;

  if (category === 'Irrigation') {
    if (item.item_type === 'sprinkler') sub = item.zone_id ? zoneName(find(item.zone_id)) : 'Sprinkler heads';
    else if (item.item_type === 'sprinkler_line') sub = item.parent_zone_id ? zoneName(find(item.parent_zone_id)) : 'Pipe';
    else if (item.item_type === 'valvebox') sub = valveZoneId ? zoneName(find(valveZoneId)) : 'Valves and boxes';
    else sub = 'Other irrigation';
  } else if (item.kind === 'area') {
    sub = areaLabel(item);
  } else if (item.name && item.name.trim()) {
    sub = item.name.trim();
  } else if (item.kind === 'point' && typeDef(item.item_type).plant) {
    const host = containingArea(item, all.filter((i) => i.kind === 'area'));
    sub = host ? areaLabel(host) : 'Plants';
  } else {
    sub = typeDef(item.item_type).label;
  }
  return sub && sub !== category ? `${category}${GROUP_SEP}${sub}` : category;
}

/** Combine identical lines in the same space, so five shrubs read as one line of 5. */
export function mergeLines(lines: EstimateLine[]): EstimateLine[] {
  const out: EstimateLine[] = [];
  const index = new Map<string, number>();
  for (const l of lines) {
    const key = [l.group_name, l.kind, l.price_item_id, l.labor_rate_id, l.description, l.unit, l.unit_cost, l.markup_pct].join('|');
    const at = index.get(key);
    if (at === undefined) {
      index.set(key, out.length);
      out.push({ ...l });
    } else {
      const m = out[at];
      m.quantity = round2(Number(m.quantity) + Number(l.quantity));
      if (m.design_item_id !== l.design_item_id) m.design_item_id = null;
    }
  }
  return out.map((l, i) => ({ ...l, sort: i }));
}

function materialMarkup(pi: PriceItem, ctx: PricingContext) {
  return pi.markup_pct ?? ctx.materialMarkupPct;
}

/** Build the automatic estimate lines for every proposed item on the design. */
export function buildAutoLines(items: DesignItem[], ctx: PricingContext): EstimateLine[] {
  const lines: EstimateLine[] = [];
  let sort = 0;
  for (const item of items) {
    if (item.phase !== 'proposed' || NON_PRICED.has(item.item_type)) continue;
    const group = groupNameFor(item, items);

    // A single priced item linked directly (common for plants and point items)
    if (item.price_item_id) {
      const pi = ctx.priceItems.get(item.price_item_id);
      if (pi) {
        let qty: number;
        if (item.kind === 'point') qty = item.quantity || 1;
        else if (pi.unit === 'sqft') qty = item.area_sqft ?? 0;
        else if (pi.unit === 'lf') qty = item.perimeter_ft ?? 0;
        else if (item.kind === 'line') qty = 1;
        else qty = item.quantity || 1;
        qty = roundForUnit(qty, pi.unit);
        lines.push({
          design_item_id: item.id, group_name: group, kind: 'material', source: 'item',
          description: describeItem(pi), price_item_id: pi.id, labor_rate_id: null,
          quantity: qty, unit: pi.unit,
          unit_cost: ctx.lockedCosts.get(pi.id) ?? Number(pi.cost),
          markup_pct: materialMarkup(pi, ctx), sort: sort++,
        });
      }
    }

    // Valves in a valve box
    for (const v of item.valves ?? []) {
      const pi = v.price_item_id ? ctx.priceItems.get(v.price_item_id) : null;
      if (!pi) continue;
      lines.push({
        design_item_id: item.id, group_name: groupNameFor(item, items, v.zone_id), kind: 'material', source: 'item',
        description: describeItem(pi), price_item_id: pi.id, labor_rate_id: null,
        quantity: 1, unit: pi.unit,
        unit_cost: ctx.lockedCosts.get(pi.id) ?? Number(pi.cost),
        markup_pct: materialMarkup(pi, ctx), sort: sort++,
      });
    }

    // A recipe: several materials and labor from one outline
    if (item.recipe_id) {
      const recipe = ctx.recipes.get(item.recipe_id);
      const rows = [...(recipe?.recipe_items ?? [])].sort((a, b) => a.sort - b.sort);
      for (const r of rows) {
        const line = recipeLine(r, item, ctx, group, sort);
        if (line) { lines.push(line); sort++; }
      }
    }
  }
  return mergeLines(applyTiers(lines, ctx));
}

/**
 * Volume pricing: price items sharing a tier group are priced as one order.
 * Add up the quantity across the whole estimate and use the tier it falls in.
 */
function applyTiers(lines: EstimateLine[], ctx: PricingContext): EstimateLine[] {
  const totals = new Map<string, number>();
  for (const l of lines) {
    const pi = l.price_item_id ? ctx.priceItems.get(l.price_item_id) : null;
    if (pi?.tier_group) totals.set(pi.tier_group, (totals.get(pi.tier_group) ?? 0) + Number(l.quantity));
  }
  if (!totals.size) return lines;
  const pick = new Map<string, PriceItem>();
  for (const [group, qty] of totals) {
    const tiers = [...ctx.priceItems.values()]
      .filter((p) => p.tier_group === group && p.active)
      .sort((a, b) => Number(a.tier_min_qty ?? 0) - Number(b.tier_min_qty ?? 0));
    let best = tiers[0];
    for (const t of tiers) if (Number(t.tier_min_qty ?? 0) <= qty) best = t;
    if (best) pick.set(group, best);
  }
  return lines.map((l) => {
    const pi = l.price_item_id ? ctx.priceItems.get(l.price_item_id) : null;
    const best = pi?.tier_group ? pick.get(pi.tier_group) : null;
    if (!best || best.id === l.price_item_id) return l;
    return {
      ...l, price_item_id: best.id, description: describeItem(best) + (l.description.endsWith('" deep)') ? l.description.slice(l.description.lastIndexOf(' (')) : ''),
      unit: best.unit, unit_cost: ctx.lockedCosts.get(best.id) ?? Number(best.cost), markup_pct: materialMarkup(best, ctx),
    };
  });
}

function recipeLine(
  r: RecipeItem, item: DesignItem, ctx: PricingContext, group: string, sort: number,
): EstimateLine | null {
  const raw = baseQuantity(r.basis, Number(r.factor), r.depth_in, item) * (1 + Number(r.waste_pct || 0) / 100);
  if (r.kind === 'material' && r.price_item_id) {
    const pi = ctx.priceItems.get(r.price_item_id);
    if (!pi) return null;
    let raw2 = raw;
    // Volume rows default to cubic yards; convert to tons when sold by the ton
    if (r.basis === 'volume' && pi.unit === 'ton' && Number(r.factor) === 1 && pi.tons_per_cuyd) {
      raw2 = raw * Number(pi.tons_per_cuyd);
    }
    const qty = roundForUnit(raw2, pi.unit);
    if (qty <= 0) return null;
    const depth = r.depth_in ? ` (${r.depth_in}" deep)` : '';
    return {
      design_item_id: item.id, group_name: group, kind: 'material', source: 'recipe',
      description: describeItem(pi) + depth, price_item_id: pi.id, labor_rate_id: null,
      quantity: qty, unit: pi.unit,
      unit_cost: ctx.lockedCosts.get(pi.id) ?? Number(pi.cost),
      markup_pct: materialMarkup(pi, ctx), sort,
    };
  }
  if (r.kind === 'labor' && r.labor_rate_id) {
    const lr = ctx.laborRates.get(r.labor_rate_id);
    if (!lr) return null;
    const unit = lr.method === 'hourly' ? 'hour' : lr.unit;
    const qty = lr.method === 'hourly' ? roundForUnit(raw, 'hour') : round2(raw);
    if (qty <= 0) return null;
    return {
      design_item_id: item.id, group_name: group, kind: 'labor', source: 'recipe',
      description: lr.name, price_item_id: null, labor_rate_id: lr.id,
      quantity: qty, unit,
      unit_cost: ctx.lockedCosts.get(lr.id) ?? Number(lr.rate),
      markup_pct: 0, sort,
    };
  }
  return null;
}

export function describeItem(pi: PriceItem): string {
  const parts = [pi.name];
  if (pi.container_size) parts.push(pi.container_size);
  return parts.join(', ');
}

/** Cost (what we pay) and price (what the customer pays, before the job markup). */
export function lineCost(l: EstimateLine) {
  return Number(l.quantity) * Number(l.unit_cost);
}
export function linePrice(l: EstimateLine) {
  return lineCost(l) * (1 + Number(l.markup_pct || 0) / 100);
}

export type GroupTotal = {
  name: string;
  materials: number;
  labor: number;
  subtotal: number;
  cost: number;
};

export type Totals = {
  groups: GroupTotal[];
  fees: { description: string; amount: number }[];
  feesTotal: number;
  cashTotal: number;
  cardTotal: number | null;
  deposit: number;
  materialsPrice: number;
  laborPrice: number;
  totalCost: number;
  margin: number;
  marginPct: number;
};

/**
 * Customer-facing totals. Material and job markups are folded into the
 * materials and labor numbers, so no markup line ever shows on the quote.
 */
export function computeTotals(
  lines: EstimateLine[],
  opts: { jobMarkupPct: number; cardSurchargePct: number | null; depositOverride: number | null },
): Totals {
  const jm = 1 + (Number(opts.jobMarkupPct) || 0) / 100;
  const groups = new Map<string, GroupTotal>();
  const fees: { description: string; amount: number }[] = [];
  let totalCost = 0;

  for (const l of lines) {
    const cost = lineCost(l);
    totalCost += cost;
    if (l.kind === 'fee') {
      fees.push({ description: l.description, amount: round2(linePrice(l)) });
      continue;
    }
    const g = groups.get(l.group_name) ?? { name: l.group_name, materials: 0, labor: 0, subtotal: 0, cost: 0 };
    const price = linePrice(l) * jm;
    if (l.kind === 'material') g.materials += price;
    else g.labor += price;
    g.cost += cost;
    groups.set(l.group_name, g);
  }

  const groupList = [...groups.values()].sort((a, b) => compareGroups(a.name, b.name)).map((g) => ({
    ...g,
    materials: round2(g.materials),
    labor: round2(g.labor),
    subtotal: round2(g.materials) + round2(g.labor),
    cost: round2(g.cost),
  }));
  const feesTotal = round2(fees.reduce((s, f) => s + f.amount, 0));
  const materialsPrice = round2(groupList.reduce((s, g) => s + g.materials, 0));
  const laborPrice = round2(groupList.reduce((s, g) => s + g.labor, 0));
  const cashTotal = round2(materialsPrice + laborPrice + feesTotal);
  const sur = opts.cardSurchargePct;
  const cardTotal = sur != null && sur > 0 ? round2(cashTotal * (1 + sur / 100)) : null;
  const deposit = opts.depositOverride != null ? round2(opts.depositOverride) : materialsPrice;
  const margin = round2(cashTotal - totalCost);

  return {
    groups: groupList, fees, feesTotal, cashTotal, cardTotal, deposit,
    materialsPrice, laborPrice, totalCost: round2(totalCost), margin,
    marginPct: cashTotal > 0 ? round2((margin / cashTotal) * 100) : 0,
  };
}

/** Lines whose locked cost no longer matches the current price list. */
export function priceChanges(
  lines: EstimateLine[], priceItems: Map<string, PriceItem>, laborRates: Map<string, LaborRate>,
) {
  const changes: { description: string; oldCost: number; newCost: number; diff: number }[] = [];
  for (const l of lines) {
    let current: number | null = null;
    if (l.price_item_id) current = priceItems.get(l.price_item_id)?.cost ?? null;
    else if (l.labor_rate_id) current = laborRates.get(l.labor_rate_id)?.rate ?? null;
    if (current == null) continue;
    if (Math.abs(Number(current) - Number(l.unit_cost)) > 0.004) {
      changes.push({
        description: l.description,
        oldCost: Number(l.unit_cost),
        newCost: Number(current),
        diff: round2((Number(current) - Number(l.unit_cost)) * Number(l.quantity) * (1 + Number(l.markup_pct) / 100)),
      });
    }
  }
  return changes;
}

export const money = (n: number) =>
  n.toLocaleString('en-US', { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const money0 = (n: number) =>
  n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
export const num = (n: number, d = 2) => Number(n).toLocaleString('en-US', { maximumFractionDigits: d });
