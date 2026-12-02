import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import '@geoman-io/leaflet-geoman-free';
import type { Design, DesignItem, Geometry } from '../lib/types';
import { typeDef } from '../lib/catalog';
import { closeRing, measureLine, measurePolygon, M_PER_FT, SATELLITE_ATTRIBUTION, SATELLITE_URL } from '../lib/geo';
import { geocode } from '../lib/data';
import { num } from '../lib/calc';

export type NewItem = Pick<DesignItem, 'kind' | 'item_type' | 'geometry' | 'area_sqft' | 'perimeter_ft'>;

type Props = {
  design: Design;
  items: DesignItem[];
  fallbackCenter: { lat: number; lng: number } | null;
  tool: string | null;
  shapeMode: 'Polygon' | 'Rectangle';
  selectedId: string | null;
  editingId: string | null;
  phaseFilter: 'all' | 'existing' | 'proposed';
  canopyFt: (item: DesignItem) => number | null;
  onSelect: (id: string | null) => void;
  onCreate: (item: NewItem) => void;
  onGeometry: (id: string, geometry: Geometry, measures: { area_sqft: number | null; perimeter_ft: number | null }) => void;
  onView: (center: { lat: number; lng: number }, zoom: number) => void;
  onOpacity: (v: number) => void;
  onToolDone: () => void;
  onDelete: (id: string) => void;
};

const MERIDIAN = { lat: 43.6121, lng: -116.3915 };
const LETTER: Record<string, string> = {
  tree: 'T', shrub: 'S', flower: 'F', sprinkler: 'H', spigot: 'W', drain: 'D', valvebox: 'V', boulder: 'B', light: 'L', waterfall: 'WF',
};

export default function MapDesigner(p: Props) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const tiles = useRef<L.TileLayer | null>(null);
  const group = useRef<L.LayerGroup | null>(null);
  const props = useRef(p);
  props.current = p;
  const [search, setSearch] = useState('');
  const [searching, setSearching] = useState(false);
  const [vertexCount, setVertexCount] = useState(0);

  // Create the map once
  useEffect(() => {
    if (!el.current) return;
    const d = props.current.design;
    const center = d.center_lat != null && d.center_lng != null
      ? { lat: d.center_lat, lng: d.center_lng }
      : props.current.fallbackCenter ?? MERIDIAN;
    const m = L.map(el.current, {
      center, zoom: Number(d.zoom ?? (props.current.fallbackCenter ? 20 : 13)),
      maxZoom: 23, zoomSnap: 0.5, zoomDelta: 0.5, wheelPxPerZoomLevel: 90,
      zoomControl: false,
    });
    L.control.zoom({ position: 'bottomright' }).addTo(m);
    tiles.current = L.tileLayer(SATELLITE_URL, {
      maxZoom: 23, maxNativeZoom: 19, attribution: SATELLITE_ATTRIBUTION,
      opacity: Number(d.satellite_opacity ?? 0.6), crossOrigin: true,
    }).addTo(m);
    group.current = L.layerGroup().addTo(m);
    m.pm.setGlobalOptions({ snappable: true, snapDistance: 14, allowSelfIntersection: false });
    m.pm.setLang('en', {
      tooltips: {
        firstVertex: 'Tap to place the first corner',
        continueLine: 'Tap to add the next corner',
        finishPoly: 'Tap the first corner to finish',
        finishRect: 'Tap to finish the rectangle',
        placeMarker: 'Tap to place',
      },
    } as never, 'en');

    m.on('click', (e: L.LeafletMouseEvent) => {
      const cur = props.current;
      if (!cur.tool) { cur.onSelect(null); return; }
      const def = typeDef(cur.tool);
      if (def.kind !== 'point') return;
      cur.onCreate({
        kind: 'point', item_type: def.key,
        geometry: { type: 'Point', coordinates: [e.latlng.lng, e.latlng.lat] },
        area_sqft: null, perimeter_ft: null,
      });
    });

    m.on('pm:create', (e: { layer: L.Layer }) => {
      const cur = props.current;
      const gj = (e.layer as L.Polyline).toGeoJSON() as GeoJSON.Feature<GeoJSON.Geometry>;
      m.removeLayer(e.layer);
      if (cur.tool && gj.geometry.type === 'LineString') {
        const coords = gj.geometry.coordinates as number[][];
        if (coords.length < 2) return;
        cur.onCreate({
          kind: 'line', item_type: cur.tool,
          geometry: { type: 'LineString', coordinates: coords }, ...measureLine(coords),
        });
        cur.onToolDone();
        return;
      }
      if (!cur.tool || gj.geometry.type !== 'Polygon') return;
      const coords = closeRing(gj.geometry.coordinates as number[][][]);
      const meas = measurePolygon(coords);
      cur.onCreate({
        kind: 'area', item_type: cur.tool,
        geometry: { type: 'Polygon', coordinates: coords }, ...meas,
      });
      cur.onToolDone();
    });
    m.on('pm:drawstart', (e: { workingLayer: L.Layer }) => {
      setVertexCount(0);
      e.workingLayer.on('pm:vertexadded', () => setVertexCount((n) => n + 1));
    });

    let t: number | undefined;
    m.on('moveend', () => {
      window.clearTimeout(t);
      t = window.setTimeout(() => {
        const c = m.getCenter();
        props.current.onView({ lat: c.lat, lng: c.lng }, m.getZoom());
      }, 800);
    });

    // Keep the map sized right when panels open or the tablet rotates
    const ro = new ResizeObserver(() => m.invalidateSize());
    ro.observe(el.current);

    map.current = m;
    return () => { ro.disconnect(); window.clearTimeout(t); m.remove(); map.current = null; };
  }, []);

  // Satellite opacity
  useEffect(() => { tiles.current?.setOpacity(Number(p.design.satellite_opacity)); }, [p.design.satellite_opacity]);

  // Drawing mode follows the selected tool
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    m.pm.disableDraw();
    setVertexCount(0);
    if (!p.tool) { m.getContainer().style.cursor = ''; return; }
    const def = typeDef(p.tool);
    if (def.kind === 'area') {
      m.pm.enableDraw(p.shapeMode, {
        pathOptions: { color: def.stroke, fillColor: def.fill === 'transparent' ? def.stroke : def.fill, fillOpacity: 0.35, weight: 2 },
        templineStyle: { color: def.stroke, weight: 2 },
        hintlineStyle: { color: def.stroke, dashArray: '5,5' },
        finishOn: null,
      } as L.PM.DrawModeOptions);
    } else if (def.kind === 'line') {
      m.pm.enableDraw('Line', {
        templineStyle: { color: def.stroke, weight: 4 },
        hintlineStyle: { color: def.stroke, dashArray: '5,5' },
        pathOptions: { color: def.stroke, weight: 4 },
        finishOn: null,
      } as L.PM.DrawModeOptions);
    } else {
      m.getContainer().style.cursor = 'crosshair';
    }
  }, [p.tool, p.shapeMode]);

  // Draw all items
  useEffect(() => {
    const m = map.current, g = group.current;
    if (!m || !g) return;
    g.clearLayers();
    const drawing = !!p.tool;
    const hidden = new Set(p.design.hidden_layers);
    const drawable = p.items.filter((it) => {
      const def = typeDef(it.item_type);
      if (hidden.has(def.layer)) return false;
      if (p.phaseFilter !== 'all' && it.phase !== p.phaseFilter) return false;
      return true;
    });
    // Big areas first so small ones sit on top and stay tappable
    const areas = drawable.filter((i) => i.kind === 'area').sort((a, b) => (b.area_sqft ?? 0) - (a.area_sqft ?? 0));
    const points = drawable.filter((i) => i.kind === 'point');

    for (const it of areas) {
      if (it.geometry.type !== 'Polygon') continue;
      const def = typeDef(it.item_type);
      const sel = it.id === p.selectedId;
      const existing = it.phase === 'existing';
      const latlngs = it.geometry.coordinates[0].slice(0, -1).map(([lng, lat]) => L.latLng(lat, lng));
      const poly = L.polygon(latlngs, {
        color: sel ? '#c4372b' : def.stroke,
        weight: sel ? 3 : 2,
        dashArray: existing ? '6,6' : undefined,
        fillColor: def.fill === 'transparent' ? def.stroke : def.fill,
        fillOpacity: def.fill === 'transparent' ? 0 : existing ? 0.2 : 0.55,
        // Outline-only shapes (the property line) are only tappable on their edge
        fill: def.fill !== 'transparent',
        // While a tool is active, taps pass through to the map so you can draw or place inside an area
        interactive: !drawing,
        bubblingMouseEvents: false,
      }).addTo(g);
      const label = `${it.name || def.label}${it.area_sqft ? ` · ${num(it.area_sqft, 0)} sq ft` : ''}`;
      poly.bindTooltip(label, { permanent: true, direction: 'center', className: 'area-label', interactive: false });
      poly.on('click', () => { if (!props.current.tool) props.current.onSelect(it.id); });
      if (it.id === p.editingId) {
        poly.pm.enable({ allowSelfIntersection: false, snappable: true });
        const save = () => {
          const gj = poly.toGeoJSON();
          const coords = closeRing(gj.geometry.coordinates as number[][][]);
          props.current.onGeometry(it.id, { type: 'Polygon', coordinates: coords }, measurePolygon(coords));
        };
        poly.on('pm:edit', save);
      }
    }

    for (const it of drawable.filter((i) => i.kind === 'line')) {
      if (it.geometry.type !== 'LineString') continue;
      const def = typeDef(it.item_type);
      const sel = it.id === p.selectedId;
      const latlngs = it.geometry.coordinates.map(([lng, lat]) => L.latLng(lat, lng));
      // A wide invisible stroke makes the line easy to tap on a tablet
      const hit = L.polyline(latlngs, { color: '#000', weight: 22, opacity: 0, interactive: !drawing, bubblingMouseEvents: false }).addTo(g);
      const line = L.polyline(latlngs, {
        color: sel ? '#c4372b' : def.stroke, weight: sel ? 5 : 4,
        dashArray: it.phase === 'existing' ? '6,6' : undefined, interactive: false,
      }).addTo(g);
      line.bindTooltip(`${it.name || def.label}${it.perimeter_ft ? ` · ${num(it.perimeter_ft, 0)} ft` : ''}`,
        { permanent: true, direction: 'center', className: 'area-label', interactive: false });
      hit.on('click', () => { if (!props.current.tool) props.current.onSelect(it.id); });
      if (it.id === p.editingId) {
        line.options.interactive = true;
        line.pm.enable({ snappable: true });
        line.on('pm:edit', () => {
          const gj = line.toGeoJSON();
          const coords = gj.geometry.coordinates as number[][];
          props.current.onGeometry(it.id, { type: 'LineString', coordinates: coords }, measureLine(coords));
        });
      }
    }

    for (const it of points) {
      if (it.geometry.type !== 'Point') continue;
      const def = typeDef(it.item_type);
      const sel = it.id === p.selectedId;
      const [lng, lat] = it.geometry.coordinates;
      const ll = L.latLng(lat, lng);
      if (def.plant && p.design.show_canopy) {
        const w = p.canopyFt(it);
        if (w) {
          L.circle(ll, {
            radius: (w / 2) * M_PER_FT, color: def.stroke, weight: 1, dashArray: '4,4',
            fillColor: def.fill, fillOpacity: 0.12, interactive: false,
          }).addTo(g);
        }
      }
      const qty = it.quantity > 1 ? `<span class="pt-qty">${it.quantity}</span>` : '';
      const icon = L.divIcon({
        className: '',
        html: `<div class="pt${it.item_type === 'valvebox' ? ' square' : ''}${sel ? ' sel' : ''}${it.phase === 'existing' ? ' existing' : ''}" style="background:${def.fill};border-color:${def.stroke}">${LETTER[def.key] ?? ''}${qty}</div>`,
        iconSize: [26, 26], iconAnchor: [13, 13],
      });
      const mk = L.marker(ll, { icon, draggable: !drawing, interactive: !drawing, autoPan: true, bubblingMouseEvents: false }).addTo(g);
      mk.on('click', () => { if (!props.current.tool) props.current.onSelect(it.id); });
      mk.on('dragend', () => {
        const n = mk.getLatLng();
        props.current.onGeometry(it.id, { type: 'Point', coordinates: [n.lng, n.lat] }, { area_sqft: null, perimeter_ft: null });
      });
    }
  }, [p.items, p.selectedId, p.editingId, p.design.hidden_layers, p.design.show_canopy, p.phaseFilter, p.canopyFt, p.tool]);

  // Fly to a newly found property when nothing is drawn yet
  useEffect(() => {
    const m = map.current;
    if (!m || !p.fallbackCenter || p.design.center_lat != null) return;
    m.setView(p.fallbackCenter, 20);
  }, [p.fallbackCenter, p.design.center_lat]);

  async function doSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!search.trim()) return;
    setSearching(true);
    const r = await geocode(search);
    setSearching(false);
    if (r && map.current) map.current.setView([r.lat, r.lng], 20);
    else window.alert("Couldn't find that address. Try adding the city and state.");
  }

  const def = p.tool ? typeDef(p.tool) : null;
  const drawWorking = !!map.current?.pm.globalDrawModeEnabled();

  return (
    <div className="map-wrap">
      <div ref={el} className="map" />
      {def && (
        <div className="draw-hint">
          {def.kind === 'point'
            ? `Tap the map to place ${def.label.toLowerCase()}. Tap the tool again when done.`
            : def.kind === 'line'
              ? 'Tap each bend of the line, then tap Finish line'
            : p.shapeMode === 'Rectangle'
              ? `Drag or tap two corners to draw the ${def.label.toLowerCase()}`
              : `Tap each corner of the ${def.label.toLowerCase()}, then tap the first corner to finish`}
        </div>
      )}
      {def?.kind === 'area' && p.shapeMode === 'Polygon' && (
        <div className="map-overlay" style={{ top: 60, left: '50%', transform: 'translateX(-50%)', display: 'flex', gap: 8 }}>
          <button className="small" disabled={!drawWorking || vertexCount < 1} onClick={() => {
            const d = map.current?.pm.Draw as unknown as { Polygon: { _removeLastVertex: () => void } };
            d?.Polygon?._removeLastVertex();
            setVertexCount((n) => Math.max(0, n - 1));
          }}>Undo corner</button>
          <button className="small primary" disabled={vertexCount < 3} onClick={() => {
            const d = map.current?.pm.Draw as unknown as { Polygon: { _finishShape: () => void } };
            d?.Polygon?._finishShape();
          }}>Finish shape</button>
          <button className="small ghost" onClick={p.onToolDone}>Cancel</button>
        </div>
      )}
      {def?.kind === 'line' && (
        <div className="map-overlay" style={{ top: 60, left: '50%', transform: 'translateX(-50%)', display: 'flex', gap: 8 }}>
          <button className="small" disabled={!drawWorking || vertexCount < 1} onClick={() => {
            const d = map.current?.pm.Draw as unknown as { Line: { _removeLastVertex: () => void } };
            d?.Line?._removeLastVertex();
            setVertexCount((n) => Math.max(0, n - 1));
          }}>Undo point</button>
          <button className="small primary" disabled={vertexCount < 2} onClick={() => {
            const d = map.current?.pm.Draw as unknown as { Line: { _finishShape: () => void } };
            d?.Line?._finishShape();
          }}>Finish line</button>
          <button className="small ghost" onClick={p.onToolDone}>Cancel</button>
        </div>
      )}
      {!def && (
        <form className="map-overlay top-left row" onSubmit={doSearch} style={{ gap: 8, padding: 8 }}>
          <input style={{ flex: 1, minWidth: 0 }} placeholder="Go to an address" value={search} onChange={(e) => setSearch(e.target.value)} />
          <button disabled={searching}>{searching ? '…' : 'Go'}</button>
        </form>
      )}
      {!def && p.selectedId && (
        <button className="map-overlay danger map-delete" onClick={() => p.onDelete(p.selectedId as string)}>
          Delete {(() => { const s = p.items.find((i) => i.id === p.selectedId); return s ? (s.name || typeDef(s.item_type).label).toLowerCase() : 'item'; })()}
        </button>
      )}
      <div className="map-overlay bottom-left" style={{ width: 230 }}>
        <label className="field" style={{ gap: 2 }}>
          <span className="row between"><span>Satellite</span><span>{Math.round(Number(p.design.satellite_opacity) * 100)}%</span></span>
          <input type="range" min={0} max={1} step={0.05} value={p.design.satellite_opacity}
            onChange={(e) => p.onOpacity(Number(e.target.value))} />
        </label>
      </div>
    </div>
  );
}
