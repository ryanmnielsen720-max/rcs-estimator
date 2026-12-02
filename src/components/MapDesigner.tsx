import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import '@geoman-io/leaflet-geoman-free';
import type { Design, DesignItem, Geometry, PriceItem } from '../lib/types';
import { typeDef } from '../lib/catalog';
import { closeRing, measureLine, measurePolygon, zoneLayout, type ZoneTap, M_PER_FT, SATELLITE_ATTRIBUTION, SATELLITE_URL } from '../lib/geo';
import { geocode } from '../lib/data';
import { num, stationLabel } from '../lib/calc';

export type NewItem = Pick<DesignItem, 'kind' | 'item_type' | 'geometry' | 'area_sqft' | 'perimeter_ft'> & {
  spacing_ft?: number;
  /** Sprinkler heads to create with a zone, as [lng, lat] */
  heads?: number[][];
  /** Head type chosen before drawing a zone */
  head_price_item_id?: string | null;
  /** Pipe chosen before drawing a line */
  price_item_id?: string | null;
};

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
  priceItems: PriceItem[];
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

  // Sprinkler zone drawing
  const [taps, setTaps] = useState<ZoneTap[]>([]);
  const [curveMode, setCurveMode] = useState(false);
  const [spacing, setSpacing] = useState<number>(() => {
    try { return Number(localStorage.getItem('zoneSpacing')) || 12; } catch { return 12; }
  });
  const remembered = (k: string) => { try { return localStorage.getItem(k) ?? ''; } catch { return ''; } };
  const [headId, setHeadId] = useState<string>(() => remembered('zoneHead'));
  const [pipeId, setPipeId] = useState<string>(() => remembered('linePipe'));
  const headRef = useRef(headId); headRef.current = headId;
  const pipeRef = useRef(pipeId); pipeRef.current = pipeId;
  const zoneRef = useRef({ taps, curveMode });
  zoneRef.current = { taps, curveMode };
  const zoneLayer = useRef<L.LayerGroup | null>(null);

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
    const opacity = Number(d.satellite_opacity ?? 0.6);
    const esri = L.tileLayer(SATELLITE_URL, {
      maxZoom: 23, maxNativeZoom: 19, attribution: SATELLITE_ATTRIBUTION, opacity, crossOrigin: true,
    });
    const token = import.meta.env.VITE_MAPBOX_TOKEN as string | undefined;
    let saved: string | null = null;
    try { saved = localStorage.getItem('rcs.basemap'); } catch { /* ignore */ }
    if (token) {
      const mapbox = L.tileLayer(`https://api.mapbox.com/v4/mapbox.satellite/{z}/{x}/{y}@2x.jpg90?access_token=${token}`, {
        maxZoom: 23, maxNativeZoom: 22, tileSize: 512, zoomOffset: -1, opacity, crossOrigin: true,
        attribution: '&copy; Mapbox &copy; Vexcel &copy; Maxar',
      });
      const bases: Record<string, L.TileLayer> = { 'Esri satellite': esri, 'Mapbox aerial': mapbox };
      (saved === 'Esri satellite' ? esri : mapbox).addTo(m);
      L.control.layers(bases, undefined, { position: 'topright', collapsed: false }).addTo(m);
      m.on('baselayerchange', (e: L.LayersControlEvent) => {
        tiles.current = e.layer as L.TileLayer;
        tiles.current.setOpacity(Number(props.current.design.satellite_opacity ?? 0.6));
        try { localStorage.setItem('rcs.basemap', e.name); } catch { /* ignore */ }
      });
      tiles.current = saved === 'Esri satellite' ? esri : mapbox;
    } else {
      tiles.current = esri.addTo(m);
    }
    group.current = L.layerGroup().addTo(m);
    zoneLayer.current = L.layerGroup().addTo(m);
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
      if (def.zone) {
        const z = zoneRef.current;
        setTaps([...z.taps, { ll: [e.latlng.lng, e.latlng.lat], curve: z.curveMode && z.taps.length > 0, head: !z.curveMode }]);
        return;
      }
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
          price_item_id: pipeRef.current || null,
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
    setTaps([]); setCurveMode(false);
    if (!p.tool) { m.getContainer().style.cursor = ''; return; }
    const def = typeDef(p.tool);
    if (def.kind === 'area') {
      m.pm.enableDraw(p.shapeMode, {
        pathOptions: { color: def.stroke, fillColor: def.fill === 'transparent' ? def.stroke : def.fill, fillOpacity: 0.35, weight: 2 },
        templineStyle: { color: def.stroke, weight: 2 },
        hintlineStyle: { color: def.stroke, dashArray: '5,5' },
        finishOn: null,
      } as L.PM.DrawModeOptions);
    } else if (def.zone) {
      m.getContainer().style.cursor = 'crosshair';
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

  // Preview of the zone being drawn: the path and where the heads will land
  const preview = taps.length ? zoneLayout(taps, spacing) : null;
  useEffect(() => {
    const zl = zoneLayer.current;
    if (!zl) return;
    zl.clearLayers();
    if (!p.tool || !typeDef(p.tool).zone || taps.length === 0) return;
    const lay = zoneLayout(taps, spacing);
    const color = typeDef(p.tool).stroke;
    L.polyline(lay.path.map(([lng, lat]) => L.latLng(lat, lng)), { color, weight: 3, dashArray: '6,6', interactive: false }).addTo(zl);
    taps.forEach((t, i) => {
      if (!t.head && i !== taps.length - 1) {
        L.circleMarker(L.latLng(t.ll[1], t.ll[0]), { radius: 3, color, weight: 2, fillColor: '#fff', fillOpacity: 1, interactive: false }).addTo(zl);
      }
    });
    lay.heads.forEach(([lng, lat]) => {
      L.circleMarker(L.latLng(lat, lng), { radius: 7, color: '#0C447C', weight: 2, fillColor: '#378ADD', fillOpacity: 1, interactive: false }).addTo(zl);
    });
  }, [taps, spacing, p.tool]);

  function finishZone() {
    if (taps.length < 2 || !p.tool) return;
    const lay = zoneLayout(taps, spacing);
    const coords = lay.path;
    try { localStorage.setItem('zoneSpacing', String(spacing)); localStorage.setItem('zoneHead', headId); } catch { /* ignore */ }
    props.current.onCreate({
      kind: 'line', item_type: p.tool,
      geometry: { type: 'LineString', coordinates: coords }, ...measureLine(coords),
      spacing_ft: spacing, heads: lay.heads, head_price_item_id: headId || null,
    });
    props.current.onToolDone();
  }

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

    const lineItems = drawable.filter((i) => i.kind === 'line');
    lineItems.forEach((it, idx) => {
      if (it.geometry.type !== 'LineString') return;
      const def = typeDef(it.item_type);
      const sel = it.id === p.selectedId;
      const latlngs = it.geometry.coordinates.map(([lng, lat]) => L.latLng(lat, lng));
      // A wide invisible stroke makes the line easy to tap on a tablet
      const hit = L.polyline(latlngs, { color: '#000', weight: 22, opacity: 0, interactive: !drawing, bubblingMouseEvents: false }).addTo(g);
      const line = L.polyline(latlngs, {
        color: sel ? '#c4372b' : def.stroke, weight: sel ? 5 : 4,
        dashArray: it.phase === 'existing' ? '6,6' : undefined, interactive: false,
      }).addTo(g);

      // Label: name, the zone it feeds, its station, and its length. Tapping the label selects this line,
      // which is how you reach a line hiding underneath another one.
      const zoneId = it.item_type === 'sprinkler_zone' ? it.id : it.parent_zone_id;
      const zone = zoneId ? p.items.find((z) => z.id === zoneId) : null;
      const stn = zoneId
        ? p.items.filter((b) => b.item_type === 'valvebox').flatMap((b) => (b.valves ?? []).filter((v) => v.zone_id === zoneId).map((v) => v.station))
        : [];
      const parts = [
        it.name || def.label,
        it.item_type !== 'sprinkler_zone' && zone ? (zone.name || 'Zone') : null,
        stn.length ? `Stn ${stationLabel(stn)}` : null,
        it.perimeter_ft ? `${num(it.perimeter_ft, 0)} ft` : null,
      ].filter(Boolean);

      // Stagger label positions so labels of overlapping lines don't sit on top of each other
      const frac = [0.5, 0.25, 0.75, 0.4, 0.6][idx % 5];
      let at = latlngs[0], want = 0;
      const total = latlngs.slice(1).reduce((t, ll, i) => t + latlngs[i].distanceTo(ll), 0);
      want = total * frac;
      for (let i = 1; i < latlngs.length; i++) {
        const d = latlngs[i - 1].distanceTo(latlngs[i]);
        if (want <= d || i === latlngs.length - 1) {
          const f = d > 0 ? Math.min(1, want / d) : 0;
          at = L.latLng(latlngs[i - 1].lat + (latlngs[i].lat - latlngs[i - 1].lat) * f, latlngs[i - 1].lng + (latlngs[i].lng - latlngs[i - 1].lng) * f);
          break;
        }
        want -= d;
      }
      const tip = L.tooltip({
        permanent: true, direction: 'center', interactive: !drawing,
        className: `area-label${sel ? ' sel' : ''}${drawing ? '' : ' clickable'}`,
      }).setLatLng(at).setContent(parts.join(' · ')).addTo(g);
      const tipEl = tip.getElement();
      if (tipEl) {
        L.DomEvent.disableClickPropagation(tipEl);
        L.DomEvent.on(tipEl, 'click', () => { if (!props.current.tool) props.current.onSelect(it.id); });
      }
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
    });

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
      const valves = it.item_type === 'valvebox' ? (it.valves ?? []) : [];
      const qty = valves.length
        ? `<span class="pt-qty">${valves.length}</span><span class="pt-cap">Stn ${stationLabel(valves.map((v) => v.station))}</span>`
        : it.quantity > 1 ? `<span class="pt-qty">${it.quantity}</span>` : '';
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
            : def.zone
              ? 'Tap where the first head goes. Heads fill in at your spacing. Tap each corner and the end, then Finish zone.'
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
      {def?.zone && (
        <div className="map-overlay zone-bar">
          <label className="row" style={{ gap: 6 }}>Spacing
            <input type="number" min={1} step={0.5} inputMode="decimal" style={{ width: 70 }} value={spacing}
              onChange={(e) => setSpacing(Math.max(1, Number(e.target.value) || 1))} /> ft
          </label>
          <select value={headId} onChange={(e) => setHeadId(e.target.value)} style={{ maxWidth: 200 }} aria-label="Head type">
            <option value="">Head type: pick later</option>
            {p.priceItems.filter((x) => x.active && x.category === 'irrigation' && /rotor|spray|sprinkler|head/i.test(x.name)).map((x) => (
              <option key={x.id} value={x.id}>{x.name}</option>
            ))}
          </select>
          <div className="seg">
            <button className={!curveMode ? 'on' : ''} onClick={() => setCurveMode(false)}>Straight</button>
            <button className={curveMode ? 'on' : ''} onClick={() => setCurveMode(true)}>Curve</button>
          </div>
          {curveMode && (
            <button className="small" disabled={taps.length < 1}
              title="Curve taps are bend points. Tap here to put a head at the last tap."
              onClick={() => setTaps(taps.map((t, i) => (i === taps.length - 1 ? { ...t, head: true } : t)))}>Head here</button>
          )}
          <button className="small" disabled={taps.length < 1} onClick={() => setTaps(taps.slice(0, -1))}>Undo</button>
          <button className="small primary" disabled={taps.length < 2} onClick={finishZone}>
            Finish zone{preview ? ` (${preview.heads.length} heads)` : ''}
          </button>
          <button className="small ghost" onClick={p.onToolDone}>Cancel</button>
        </div>
      )}
      {def?.kind === 'line' && !def.zone && (
        <div className="map-overlay" style={{ top: 60, left: '50%', transform: 'translateX(-50%)', display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center', maxWidth: 'calc(100% - 24px)' }}>
          <select value={pipeId} aria-label="Pipe" style={{ maxWidth: 220 }}
            onChange={(e) => { setPipeId(e.target.value); try { localStorage.setItem('linePipe', e.target.value); } catch { /* ignore */ } }}>
            <option value="">Pipe: pick later</option>
            {p.priceItems.filter((x) => x.active && x.unit === 'lf' && x.category === 'irrigation').map((x) => (
              <option key={x.id} value={x.id}>{x.name}</option>
            ))}
          </select>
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
