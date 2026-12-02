export type ItemTypeDef = {
  key: string;
  label: string;
  kind: 'area' | 'point' | 'line';
  layer: 'hardscape' | 'planting' | 'irrigation' | 'lighting' | 'water' | 'site';
  fill: string;
  stroke: string;
  /** Default symbol size on the map, in feet, for point items */
  sizeFt?: number;
  /** Plants show a mature canopy circle */
  plant?: boolean;
  /** A line that places sprinkler heads along itself at a set spacing */
  zone?: boolean;
};

export const ITEM_TYPES: ItemTypeDef[] = [
  { key: 'property', label: 'Property line', kind: 'area', layer: 'site', fill: 'transparent', stroke: '#5F5E5A' },
  { key: 'house', label: 'House', kind: 'area', layer: 'site', fill: '#D3D1C7', stroke: '#5F5E5A' },
  { key: 'lawn', label: 'Lawn', kind: 'area', layer: 'planting', fill: '#9CCB6B', stroke: '#3B6D11' },
  { key: 'bed', label: 'Planting bed', kind: 'area', layer: 'planting', fill: '#C9A27A', stroke: '#7A4F25' },
  { key: 'mulch', label: 'Mulch', kind: 'area', layer: 'planting', fill: '#8B5E3C', stroke: '#5A3A22' },
  { key: 'gravel', label: 'Gravel / rock', kind: 'area', layer: 'hardscape', fill: '#BDB8AC', stroke: '#6E6A60' },
  { key: 'patio', label: 'Patio', kind: 'area', layer: 'hardscape', fill: '#D9C7A7', stroke: '#8A6D3B' },
  { key: 'walkway', label: 'Walkway', kind: 'area', layer: 'hardscape', fill: '#E3D5BA', stroke: '#8A6D3B' },
  { key: 'pond', label: 'Pond', kind: 'area', layer: 'water', fill: '#7FB7E0', stroke: '#185FA5' },
  { key: 'tree', label: 'Tree', kind: 'point', layer: 'planting', fill: '#4E8F2A', stroke: '#27500A', sizeFt: 6, plant: true },
  { key: 'shrub', label: 'Shrub', kind: 'point', layer: 'planting', fill: '#6BAF3F', stroke: '#3B6D11', sizeFt: 3, plant: true },
  { key: 'flower', label: 'Flowers', kind: 'point', layer: 'planting', fill: '#E06C9F', stroke: '#993556', sizeFt: 1.5, plant: true },
  { key: 'sprinkler', label: 'Sprinkler head', kind: 'point', layer: 'irrigation', fill: '#378ADD', stroke: '#0C447C', sizeFt: 1 },
  { key: 'spigot', label: 'Water spigot', kind: 'point', layer: 'irrigation', fill: '#1D9E75', stroke: '#085041', sizeFt: 1 },
  { key: 'valvebox', label: 'Valve box', kind: 'point', layer: 'irrigation', fill: '#2E7D6B', stroke: '#0B3D32', sizeFt: 1.5 },
  { key: 'drain', label: 'Drain', kind: 'point', layer: 'irrigation', fill: '#5F5E5A', stroke: '#2C2C2A', sizeFt: 1 },
  { key: 'boulder', label: 'Boulder', kind: 'point', layer: 'hardscape', fill: '#888780', stroke: '#444441', sizeFt: 3 },
  { key: 'light', label: 'Light', kind: 'point', layer: 'lighting', fill: '#EF9F27', stroke: '#854F0B', sizeFt: 1 },
  { key: 'waterfall', label: 'Waterfall', kind: 'point', layer: 'water', fill: '#378ADD', stroke: '#0C447C', sizeFt: 4 },
  { key: 'sprinkler_zone', label: 'Sprinkler zone', kind: 'line', layer: 'irrigation', fill: '#0C9BD9', stroke: '#0C7BB3', zone: true },
  { key: 'sprinkler_line', label: 'Sprinkler line', kind: 'line', layer: 'irrigation', fill: '#1E6FD9', stroke: '#1E6FD9' },
];

export const LAYERS: { key: ItemTypeDef['layer']; label: string }[] = [
  { key: 'site', label: 'Site' },
  { key: 'planting', label: 'Planting' },
  { key: 'hardscape', label: 'Hardscape' },
  { key: 'irrigation', label: 'Irrigation' },
  { key: 'lighting', label: 'Lighting' },
  { key: 'water', label: 'Water' },
];

export function typeDef(key: string): ItemTypeDef {
  return ITEM_TYPES.find((t) => t.key === key) ?? ITEM_TYPES[2];
}

/** Item types that never create estimate lines (reference only) */
export const NON_PRICED = new Set(['property', 'house']);

export const UNITS = ['each', 'sqft', 'lf', 'cuyd', 'ton', 'bag', 'pallet', 'flat', 'gal', 'hour'] as const;
export const UNIT_LABEL: Record<string, string> = {
  each: 'each', sqft: 'sq ft', lf: 'lin ft', cuyd: 'cu yd', ton: 'ton', bag: 'bag',
  pallet: 'pallet', flat: 'flat', gal: 'gal', hour: 'hr',
};

export const CATEGORIES = [
  ['material', 'Material'], ['plant', 'Plant'], ['hardscape', 'Hardscape'], ['irrigation', 'Irrigation'],
  ['lighting', 'Lighting'], ['water_feature', 'Water feature'], ['equipment', 'Equipment'], ['other', 'Other'],
] as const;
