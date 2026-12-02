import { View, Image, Svg, Polygon, Polyline, Circle, Rect, Text } from '@react-pdf/renderer';
import type { Design, DesignItem } from '../lib/types';
import { typeDef } from '../lib/catalog';
import { fitView, geometryWorldBounds } from '../lib/geo';

/** Top-down layout drawn to scale over the satellite photo, at the design's opacity. */
export default function DesignPicture({ items, design, width, height, canopyFt, labels = true }: {
  items: DesignItem[]; design: Design; width: number; height: number;
  canopyFt: (i: DesignItem) => number | null; labels?: boolean;
}) {
  const shown = items.filter((i) => !design.hidden_layers.includes(typeDef(i.item_type).layer));
  const bounds = geometryWorldBounds(shown.map((i) => i.geometry))
    ?? (design.center_lat != null && design.center_lng != null
      ? geometryWorldBounds([{ type: 'Point', coordinates: [design.center_lng, design.center_lat] }], 0)
      : null);

  if (!bounds) {
    return <View style={{ width, height, backgroundColor: '#f3efe6', borderRadius: 4 }} />;
  }
  // Give a single point some room around it
  const minSpan = 0.00012;
  if (bounds.maxX - bounds.minX < minSpan) { const c = (bounds.maxX + bounds.minX) / 2; bounds.minX = c - minSpan; bounds.maxX = c + minSpan; }
  if (bounds.maxY - bounds.minY < minSpan) { const c = (bounds.maxY + bounds.minY) / 2; bounds.minY = c - minSpan; bounds.maxY = c + minSpan; }

  const { project, tiles, unitsPerFoot } = fitView(bounds, width, height);
  const opacity = Number(design.satellite_opacity ?? 0.6);
  const areas = shown.filter((i) => i.kind === 'area' && i.geometry.type === 'Polygon')
    .sort((a, b) => (b.area_sqft ?? 0) - (a.area_sqft ?? 0));
  const points = shown.filter((i) => i.kind === 'point' && i.geometry.type === 'Point');
  const lines = shown.filter((i) => i.kind === 'line' && i.geometry.type === 'LineString');

  return (
    <View style={{ width, height, position: 'relative', overflow: 'hidden', backgroundColor: '#ffffff', borderRadius: 4 }}>
      {opacity > 0.01 && tiles.map((t, i) => (
        <Image key={i} src={t.url} style={{ position: 'absolute', left: t.x, top: t.y, width: t.size + 0.5, height: t.size + 0.5 }} />
      ))}
      <View style={{ position: 'absolute', left: 0, top: 0, width, height, backgroundColor: '#ffffff', opacity: 1 - opacity }} />
      <Svg width={width} height={height} style={{ position: 'absolute', left: 0, top: 0 }}>
        {areas.map((a) => {
          if (a.geometry.type !== 'Polygon') return null;
          const def = typeDef(a.item_type);
          const pts = a.geometry.coordinates[0].map(([lng, lat]) => { const p = project(lng, lat); return `${p.x.toFixed(1)},${p.y.toFixed(1)}`; }).join(' ');
          return (
            <Polygon key={a.id} points={pts}
              fill={def.fill === 'transparent' ? 'none' : def.fill}
              fillOpacity={a.phase === 'existing' ? 0.25 : 0.75}
              stroke={def.stroke} strokeWidth={a.item_type === 'property' ? 1.5 : 1}
              strokeDasharray={a.phase === 'existing' || a.item_type === 'property' ? '4,3' : undefined} />
          );
        })}
        {lines.map((ln) => {
          if (ln.geometry.type !== 'LineString') return null;
          const def = typeDef(ln.item_type);
          const pts = ln.geometry.coordinates.map(([lng, lat]) => { const q = project(lng, lat); return `${q.x.toFixed(1)},${q.y.toFixed(1)}`; }).join(' ');
          return (
            <Polyline key={ln.id} points={pts} fill="none" stroke={def.stroke} strokeWidth={1.6}
              strokeDasharray={ln.phase === 'existing' ? '4,3' : undefined} />
          );
        })}
        {points.map((pt) => {
          if (pt.geometry.type !== 'Point') return null;
          const def = typeDef(pt.item_type);
          const p = project(pt.geometry.coordinates[0], pt.geometry.coordinates[1]);
          const w = def.plant && design.show_canopy ? canopyFt(pt) : null;
          return (
            <Svg key={pt.id}>
              {w ? <Circle cx={p.x} cy={p.y} r={(w / 2) * unitsPerFoot} fill={def.fill} fillOpacity={0.25} stroke={def.stroke} strokeWidth={0.6} strokeDasharray="2,2" /> : null}
              {pt.item_type === 'valvebox'
                ? <Rect x={p.x - 4} y={p.y - 4} width={8} height={8} fill={def.fill} stroke="#ffffff" strokeWidth={1} />
                : <Circle cx={p.x} cy={p.y} r={4} fill={def.fill} stroke="#ffffff" strokeWidth={1} />}
            </Svg>
          );
        })}
      </Svg>
      {labels && areas.filter((a) => !['property'].includes(a.item_type) && a.phase === 'proposed').map((a) => {
        if (a.geometry.type !== 'Polygon') return null;
        const ring = a.geometry.coordinates[0].slice(0, -1);
        const c = ring.reduce((s, [x, y]) => [s[0] + x / ring.length, s[1] + y / ring.length], [0, 0]);
        const p = project(c[0], c[1]);
        const label = a.name || typeDef(a.item_type).label;
        return (
          <Text key={'l' + a.id} style={{
            position: 'absolute', left: p.x - 60, top: p.y - 6, width: 120, textAlign: 'center',
            fontSize: 7, fontFamily: 'Helvetica-Bold', color: '#2b2b28',
          }}>{label}</Text>
        );
      })}
    </View>
  );
}
