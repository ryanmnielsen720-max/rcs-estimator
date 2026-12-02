import { useCallback, useEffect, useState } from 'react';
import { supabase, must } from './supabase';
import type {
  LaborRate, PriceItem, Recipe, Settings, StandardText, Vendor, Estimate, TextEntry,
} from './types';

export type Catalog = {
  settings: Settings;
  vendors: Vendor[];
  priceItems: PriceItem[];
  laborRates: LaborRate[];
  recipes: Recipe[];
  standardText: StandardText[];
};

export async function loadCatalog(): Promise<Catalog> {
  const [settings, vendors, priceItems, laborRates, recipes, standardText] = await Promise.all([
    supabase.from('settings').select('*').eq('id', 1).single(),
    supabase.from('vendors').select('*').order('name'),
    supabase.from('price_items').select('*').order('category').order('name'),
    supabase.from('labor_rates').select('*').order('name'),
    supabase.from('recipes').select('*, recipe_items(*)').order('name'),
    supabase.from('standard_text').select('*').order('kind').order('sort'),
  ]);
  return {
    settings: must(settings) as Settings,
    vendors: must(vendors) as Vendor[],
    priceItems: (must(priceItems) as PriceItem[]).map((p) => ({ ...p, cost: Number(p.cost) })),
    laborRates: (must(laborRates) as LaborRate[]).map((l) => ({ ...l, rate: Number(l.rate) })),
    recipes: must(recipes) as Recipe[],
    standardText: must(standardText) as StandardText[],
  };
}

export function useCatalog() {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(() => {
    loadCatalog().then(setCatalog).catch((e) => setError(e.message));
  }, []);
  useEffect(reload, [reload]);
  return { catalog, error, reload };
}

function addDays(dateIso: string, days: number) {
  const d = new Date(dateIso + 'T12:00:00');
  d.setDate(d.getDate() + days);
  return d.toISOString().slice(0, 10);
}

export function todayIso() {
  const d = new Date();
  const off = d.getTimezoneOffset();
  return new Date(d.getTime() - off * 60000).toISOString().slice(0, 10);
}

/** Creates a job with its first design and a draft estimate filled from the saved defaults. */
export async function createJob(propertyId: string, title: string, lat: number | null, lng: number | null) {
  const catalog = await loadCatalog();
  const s = catalog.settings;
  const job = must(await supabase.from('jobs').insert({ property_id: propertyId, title }).select().single()) as { id: string };
  const design = must(await supabase.from('designs').insert({
    job_id: job.id, name: 'Design 1', center_lat: lat, center_lng: lng, zoom: lat ? 20 : null,
  }).select().single()) as { id: string };
  const pick = (kind: StandardText['kind']): TextEntry[] =>
    catalog.standardText.filter((t) => t.kind === kind)
      .map((t) => ({ title: t.title, body: t.body, enabled: t.enabled_default }));
  const today = todayIso();
  must(await supabase.from('estimates').insert({
    job_id: job.id,
    design_id: design.id,
    terms: pick('term'),
    notes: pick('note'),
    exclusions: pick('exclusion'),
    quote_date: today,
    expires_on: addDays(today, s.quote_valid_days || 30),
    material_markup_pct: s.last_used_markup_pct ?? s.default_material_markup_pct,
    card_surcharge_pct: s.card_surcharge_pct,
  }));
  return job.id;
}

export async function loadEstimateForJob(jobId: string): Promise<Estimate | null> {
  const res = await supabase.from('estimates').select('*').eq('job_id', jobId)
    .order('created_at', { ascending: false }).limit(1);
  const rows = must(res) as Estimate[];
  return rows[0] ?? null;
}

/** Look up an address on OpenStreetMap so the map can open on the property. */
export async function geocode(address: string): Promise<{ lat: number; lng: number; label: string } | null> {
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=us&q=${encodeURIComponent(address)}`;
  try {
    const r = await fetch(url, { headers: { Accept: 'application/json' } });
    const j = (await r.json()) as { lat: string; lon: string; display_name: string }[];
    if (!j.length) return null;
    return { lat: Number(j[0].lat), lng: Number(j[0].lon), label: j[0].display_name };
  } catch {
    return null;
  }
}

export const STATUS_LABEL: Record<string, string> = {
  draft: 'Draft', quoted: 'Quoted', won: 'Won', lost: 'Lost', completed: 'Completed', archived: 'Archived',
};
export const STATUS_TONE: Record<string, string> = {
  draft: '', quoted: 'amber', won: 'green', lost: 'red', completed: 'green', archived: '',
};
