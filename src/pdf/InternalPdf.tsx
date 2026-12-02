import { Document, Page, View, Text, StyleSheet } from '@react-pdf/renderer';
import type { PdfArgs } from './download';
import { compareGroups, lineCost, linePrice, money, num, splitGroup } from '../lib/calc';
import { UNIT_LABEL } from '../lib/catalog';

const s = StyleSheet.create({
  page: { padding: 32, fontFamily: 'Helvetica', fontSize: 8.5, color: '#2b2b2b' },
  h1: { fontSize: 15, fontFamily: 'Helvetica-Bold' },
  h2: { fontSize: 11, fontFamily: 'Helvetica-Bold', color: '#3B6D11', marginTop: 12, marginBottom: 4 },
  tr: { flexDirection: 'row', borderBottomWidth: 0.5, borderBottomColor: '#dddddd', paddingVertical: 3 },
  th: { fontFamily: 'Helvetica-Bold', color: '#6b6b6b' },
  warn: { backgroundColor: '#FBEAE8', color: '#c4372b', padding: 6, marginTop: 6, fontFamily: 'Helvetica-Bold' },
});

const COLS = [
  { key: 'item', w: 3.2 }, { key: 'vendor', w: 1.6 }, { key: 'qty', w: 1.1, r: true }, { key: 'unit', w: 1, r: true },
  { key: 'mk', w: 0.8, r: true }, { key: 'cost', w: 1.1, r: true }, { key: 'price', w: 1.1, r: true }, { key: 'margin', w: 1, r: true },
] as const;

export default function InternalPdf({ a }: { a: PdfArgs }) {
  const { estimate, totals } = a;
  const jm = 1 + Number(estimate.job_markup_pct || 0) / 100;
  const groupMap = new Map<string, typeof a.lines>();
  for (const l of a.lines) {
    const k = l.kind === 'fee' ? 'Fees and extras' : l.group_name;
    groupMap.set(k, [...(groupMap.get(k) ?? []), l]);
  }
  const groups = new Map([...groupMap.entries()].sort(([x], [y]) => (x === 'Fees and extras' ? 1 : y === 'Fees and extras' ? -1 : compareGroups(x, y))));

  // Order list: total quantity of each priced item, grouped by vendor
  const order = new Map<string, Map<string, { name: string; qty: number; unit: string; cost: number }>>();
  for (const l of a.lines) {
    if (l.kind !== 'material' || !l.price_item_id) continue;
    const pi = a.priceItems.get(l.price_item_id);
    const vendor = (pi?.vendor_id && a.vendors.get(pi.vendor_id)?.name) || 'No vendor set';
    const vm = order.get(vendor) ?? new Map();
    const cur = vm.get(l.price_item_id) ?? { name: l.description.replace(/ \(.*\)$/, ''), qty: 0, unit: l.unit ?? '', cost: 0 };
    cur.qty += Number(l.quantity); cur.cost += lineCost(l);
    vm.set(l.price_item_id, cur);
    order.set(vendor, vm);
  }

  return (
    <Document title={`Internal sheet ${estimate.quote_number}`}>
      <Page size="LETTER" orientation="landscape" style={s.page}>
        <Text style={s.h1}>Internal cost sheet · Quote #{estimate.quote_number}</Text>
        <Text>{a.customer.name} · {a.address} · {a.jobTitle}</Text>
        <Text style={s.warn}>Internal use only. Shows costs and markup. Do not send to the customer.</Text>

        <View style={{ flexDirection: 'row', marginTop: 10 }}>
          {[
            ['Your cost', money(totals.totalCost)], ['Customer price', money(totals.cashTotal)],
            ['Margin', `${money(totals.margin)} (${totals.marginPct}%)`], ['Deposit', money(totals.deposit)],
            ['Materials markup', `${num(estimate.material_markup_pct ?? 0)}%`], ['Job markup', `${num(estimate.job_markup_pct)}%`],
          ].map(([k, v]) => (
            <View key={k} style={{ flex: 1, backgroundColor: '#f3efe6', padding: 6, marginRight: 4 }}>
              <Text style={{ color: '#6b6b6b' }}>{k}</Text>
              <Text style={{ fontFamily: 'Helvetica-Bold', fontSize: 10 }}>{v}</Text>
            </View>
          ))}
        </View>

        <View style={[s.tr, { marginTop: 10 }]}>
          {['Item', 'Vendor', 'Qty', 'Unit cost', 'Markup', 'Cost', 'Price', 'Margin'].map((h, i) => (
            <Text key={h} style={[s.th, { flex: COLS[i].w, textAlign: 'r' in COLS[i] ? 'right' : 'left' }]}>{h}</Text>
          ))}
        </View>
        {[...groups.entries()].map(([name, ls], gi, all) => {
          const sp = splitGroup(name);
          const newCategory = gi === 0 || splitGroup(all[gi - 1][0]).category !== sp.category;
          const groupPrice = ls.reduce((t, l) => t + (l.kind === 'fee' ? linePrice(l) : linePrice(l) * jm), 0);
          return (
          <View key={name}>
            {newCategory && sp.sub !== null && <Text style={{ ...s.h2, fontSize: 12, marginTop: 10 }}>{sp.category}</Text>}
            <Text style={sp.sub !== null ? { fontFamily: 'Helvetica-Bold', marginTop: 4, marginBottom: 2 } : s.h2}>{sp.sub ?? sp.category}</Text>
            {ls.map((l, i) => {
              const cost = lineCost(l);
              const price = l.kind === 'fee' ? linePrice(l) : linePrice(l) * jm;
              const pi = l.price_item_id ? a.priceItems.get(l.price_item_id) : undefined;
              const vendor = l.kind === 'labor' ? 'Labor' : (pi?.vendor_id && a.vendors.get(pi.vendor_id)?.name) || '';
              const cells = [
                `${l.description}${l.source === 'manual' ? ' (manual)' : ''}`, vendor,
                `${num(l.quantity)} ${UNIT_LABEL[l.unit ?? ''] ?? l.unit ?? ''}`, money(Number(l.unit_cost)),
                `${num(l.markup_pct)}%`, money(cost), money(price), money(price - cost),
              ];
              return (
                <View key={i} style={s.tr} wrap={false}>
                  {cells.map((c, j) => <Text key={j} style={{ flex: COLS[j].w, textAlign: 'r' in COLS[j] ? 'right' : 'left' }}>{c}</Text>)}
                </View>
              );
            })}
            <View style={[s.tr, { justifyContent: 'flex-end' }]}><Text style={{ fontFamily: 'Helvetica-Bold' }}>{sp.sub ?? sp.category} total {money(groupPrice)}</Text></View>
          </View>
          );
        })}

        <Text style={s.h2} break>Order list by vendor</Text>
        {[...order.entries()].map(([vendor, items]) => (
          <View key={vendor} wrap={false} style={{ marginBottom: 8 }}>
            <Text style={{ fontFamily: 'Helvetica-Bold', marginBottom: 2 }}>{vendor}</Text>
            {[...items.values()].map((it, i) => (
              <View key={i} style={s.tr}>
                <Text style={{ flex: 4 }}>{it.name}</Text>
                <Text style={{ flex: 1.5, textAlign: 'right' }}>{num(it.qty)} {UNIT_LABEL[it.unit] ?? it.unit}</Text>
                <Text style={{ flex: 1.5, textAlign: 'right' }}>{money(it.cost)}</Text>
              </View>
            ))}
          </View>
        ))}
        {order.size === 0 && <Text style={{ color: '#6b6b6b' }}>No priced materials yet.</Text>}
      </Page>
    </Document>
  );
}
