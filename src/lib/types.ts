export type Contact = { name: string; phone: string };

export type Settings = {
  id: number;
  company_name: string;
  contacts: Contact[];
  email: string | null;
  address: string | null;
  website: string | null;
  tagline: string | null;
  default_material_markup_pct: number;
  default_crew_rate: number | null;
  card_surcharge_pct: number | null;
  quote_valid_days: number;
  last_used_markup_pct: number | null;
};

export type Customer = {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  notes: string | null;
  created_at: string;
};

export type Property = {
  id: string;
  customer_id: string;
  label: string | null;
  address: string;
  lat: number | null;
  lng: number | null;
  notes: string | null;
};

export type JobStatus = 'draft' | 'quoted' | 'won' | 'lost' | 'completed' | 'archived';

export type Job = {
  id: string;
  property_id: string;
  title: string;
  status: JobStatus;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

export type Vendor = {
  id: string;
  name: string;
  contact_name: string | null;
  phone: string | null;
  email: string | null;
  notes: string | null;
};

export type PriceCategory =
  | 'material' | 'plant' | 'hardscape' | 'irrigation' | 'lighting' | 'water_feature' | 'equipment' | 'other';

export type Unit = 'each' | 'sqft' | 'lf' | 'cuyd' | 'ton' | 'bag' | 'pallet' | 'flat' | 'gal' | 'hour';

export type PriceItem = {
  id: string;
  vendor_id: string | null;
  name: string;
  category: PriceCategory;
  unit: Unit;
  cost: number;
  markup_pct: number | null;
  species: string | null;
  container_size: string | null;
  mature_width_ft: number | null;
  tons_per_cuyd: number | null;
  sku: string | null;
  tier_group: string | null;
  tier_min_qty: number | null;
  notes: string | null;
  active: boolean;
  updated_at: string;
};

export type LaborRate = {
  id: string;
  name: string;
  method: 'hourly' | 'per_unit';
  rate: number;
  unit: string;
  notes: string | null;
  active: boolean;
};

export type Basis = 'area' | 'volume' | 'perimeter' | 'count' | 'fixed';

export type RecipeItem = {
  id: string;
  recipe_id: string;
  kind: 'material' | 'labor';
  price_item_id: string | null;
  labor_rate_id: string | null;
  basis: Basis;
  factor: number;
  depth_in: number | null;
  waste_pct: number;
  sort: number;
};

export type Recipe = {
  id: string;
  name: string;
  applies_to: string[];
  notes: string | null;
  recipe_items?: RecipeItem[];
};

export type Design = {
  id: string;
  job_id: string;
  name: string;
  center_lat: number | null;
  center_lng: number | null;
  zoom: number | null;
  satellite_opacity: number;
  show_canopy: boolean;
  hidden_layers: string[];
};

export type Geometry =
  | { type: 'Polygon'; coordinates: number[][][] }
  | { type: 'LineString'; coordinates: number[][] }
  | { type: 'Point'; coordinates: number[] };

export type Valve = { station: number; price_item_id: string | null; zone_id: string | null };

export type DesignItem = {
  id: string;
  design_id: string;
  kind: 'area' | 'point' | 'line';
  zone_id: string | null;
  /** For a pipe line: the zone it feeds */
  parent_zone_id: string | null;
  spacing_ft: number | null;
  valves: Valve[] | null;
  item_type: string;
  name: string | null;
  phase: 'existing' | 'proposed';
  geometry: Geometry;
  area_sqft: number | null;
  perimeter_ft: number | null;
  quantity: number;
  price_item_id: string | null;
  recipe_id: string | null;
  size_ft: number | null;
  sort: number;
};

export type TextEntry = { title: string | null; body: string; enabled: boolean };

export type Estimate = {
  id: string;
  job_id: string;
  design_id: string | null;
  quote_number: number;
  title: string;
  status: 'draft' | 'sent' | 'won' | 'lost';
  scope: string | null;
  terms: TextEntry[];
  notes: TextEntry[];
  exclusions: TextEntry[];
  quote_date: string;
  expires_on: string | null;
  material_markup_pct: number | null;
  job_markup_pct: number;
  card_surcharge_pct: number | null;
  deposit_override: number | null;
  totals: Record<string, number>;
  priced_at: string | null;
};

export type LineKind = 'material' | 'labor' | 'fee';

export type EstimateLine = {
  id?: string;
  estimate_id?: string;
  design_item_id: string | null;
  group_name: string;
  kind: LineKind;
  source: 'item' | 'recipe' | 'manual';
  description: string;
  price_item_id: string | null;
  labor_rate_id: string | null;
  quantity: number;
  unit: string | null;
  unit_cost: number;
  markup_pct: number;
  sort: number;
};

export type StandardText = {
  id: string;
  kind: 'term' | 'note' | 'exclusion';
  title: string | null;
  body: string;
  enabled_default: boolean;
  sort: number;
};
