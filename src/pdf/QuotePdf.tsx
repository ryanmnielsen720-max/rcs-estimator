import { Document, Page, View, Text, Image, StyleSheet } from '@react-pdf/renderer';
import type { PdfArgs } from './download';
import DesignPicture from './DesignPicture';
import { ITEM_TYPES, NON_PRICED } from '../lib/catalog';
import { money, splitGroup } from '../lib/calc';

const GREEN = '#3B6D11';
const GRASS = '#4E8F2A';
const RED = '#D7261E';
const INK = '#2b2b2b';
const MUTED = '#6b6b6b';

const s = StyleSheet.create({
  page: { paddingTop: 52, paddingBottom: 48, paddingHorizontal: 40, fontFamily: 'Helvetica', fontSize: 10, color: INK, lineHeight: 1.4 },
  stripe: { position: 'absolute', top: 0, left: 0, right: 0, height: 6, flexDirection: 'row' },
  header: { position: 'absolute', top: 16, left: 40, right: 40, flexDirection: 'row', alignItems: 'center' },
  footer: { position: 'absolute', bottom: 20, left: 40, right: 40, flexDirection: 'row', justifyContent: 'space-between', fontSize: 8, color: MUTED },
  h1: { fontSize: 18, fontFamily: 'Helvetica-Bold', marginBottom: 6 },
  h2: { fontSize: 12, fontFamily: 'Helvetica-Bold', color: GREEN, marginTop: 12, marginBottom: 4 },
  muted: { color: MUTED },
  row: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 2 },
  rule: { borderBottomWidth: 0.5, borderBottomColor: '#dddddd' },
  bullet: { flexDirection: 'row', marginBottom: 4 },
});

function Stripe() {
  return (
    <View style={s.stripe} fixed>
      <View style={{ flex: 3, backgroundColor: GRASS }} />
      <View style={{ flex: 1, backgroundColor: RED }} />
    </View>
  );
}

function Header({ a }: { a: PdfArgs }) {
  return (
    <View style={s.header} fixed>
      <Image src={a.logoUrl} style={{ width: 34, height: 23, objectFit: 'contain' }} />
      <Text style={{ marginLeft: 8, fontFamily: 'Helvetica-Bold', fontSize: 10 }}>{a.settings.company_name}</Text>
      <Text style={{ marginLeft: 'auto', color: MUTED, fontSize: 9 }}>Quote #{a.estimate.quote_number}</Text>
    </View>
  );
}

function Footer({ a }: { a: PdfArgs }) {
  return (
    <View style={s.footer} fixed>
      <Text>{[a.settings.email, a.settings.contacts.map((c) => c.phone).join(' · ')].filter(Boolean).join(' · ')}</Text>
      <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
    </View>
  );
}

function fmtDate(iso: string | null) {
  if (!iso) return '';
  return new Date(iso + 'T12:00:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}

export default function QuotePdf({ a }: { a: PdfArgs }) {
  const { settings, estimate, totals } = a;
  const terms = estimate.terms.filter((t) => t.enabled);
  const warranties = terms.filter((t) => /warrant/i.test(t.title ?? ''));
  const otherTerms = terms.filter((t) => !/warrant/i.test(t.title ?? ''));
  const notes = estimate.notes.filter((t) => t.enabled);
  const exclusions = estimate.exclusions.filter((t) => t.enabled);
  const usedTypes = ITEM_TYPES.filter((t) => !NON_PRICED.has(t.key) && a.items.some((i) => i.item_type === t.key && i.phase === 'proposed'));

  return (
    <Document title={`${settings.company_name} quote ${estimate.quote_number}`} author={settings.company_name}>
      {/* ---------- cover ---------- */}
      <Page size="LETTER" style={{ ...s.page, paddingTop: 36 }}>
        <Stripe />
        <View style={{ alignItems: 'center', marginBottom: 14 }}>
          <Image src={a.logoUrl} style={{ width: 150, height: 101, objectFit: 'contain' }} />
          <Text style={{ fontSize: 20, fontFamily: 'Helvetica-Bold', marginTop: 4 }}>{settings.company_name}</Text>
          {settings.tagline ? <Text style={s.muted}>{settings.tagline}</Text> : null}
        </View>
        <DesignPicture items={a.items} design={a.design} width={532} height={330} canopyFt={a.canopyFt} labels={false} />
        <Text style={{ fontSize: 16, fontFamily: 'Helvetica-Bold', marginTop: 16, marginBottom: 6, lineHeight: 1.2 }}>{estimate.title}</Text>
        <Text style={s.muted}>{a.jobTitle}</Text>
        <Text style={s.muted}>Quote #{estimate.quote_number} · {fmtDate(estimate.quote_date)}</Text>
        <View style={{ marginTop: 'auto', borderTopWidth: 2, borderTopColor: RED, paddingTop: 10, flexDirection: 'row' }}>
          <View style={{ flex: 1 }}>
            <Text style={s.muted}>Prepared for</Text>
            <Text style={{ fontFamily: 'Helvetica-Bold' }}>{a.customer.name}</Text>
            <Text>{a.address}</Text>
            {a.customer.phone ? <Text>{a.customer.phone}</Text> : null}
            {a.customer.email ? <Text>{a.customer.email}</Text> : null}
          </View>
          <View style={{ flex: 1.2 }}>
            <Text style={s.muted}>Contact us</Text>
            {settings.contacts.map((c, i) => <Text key={i}>{c.name} · {c.phone}</Text>)}
            {settings.email ? <Text>{settings.email}</Text> : null}
            {settings.website ? <Text>{settings.website}</Text> : null}
            {settings.address ? <Text>{settings.address}</Text> : null}
          </View>
        </View>
      </Page>

      {/* ---------- design ---------- */}
      <Page size="LETTER" style={s.page}>
        <Stripe /><Header a={a} /><Footer a={a} />
        <Text style={s.h1}>Your design</Text>
        <DesignPicture items={a.items} design={a.design} width={532} height={500} canopyFt={a.canopyFt} />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', marginTop: 10 }}>
          {usedTypes.map((t) => (
            <View key={t.key} style={{ flexDirection: 'row', alignItems: 'center', marginRight: 14, marginBottom: 4 }}>
              <View style={{ width: 10, height: 10, backgroundColor: t.fill, borderWidth: 1, borderColor: t.stroke, borderRadius: t.kind === 'point' ? 5 : 2, marginRight: 4 }} />
              <Text style={{ fontSize: 9 }}>{t.label}</Text>
            </View>
          ))}
        </View>
        <Text style={{ ...s.muted, fontSize: 8, marginTop: 8 }}>
          For visualization only, not a construction drawing. Dashed circles show plants at mature size.
        </Text>
      </Page>

      {/* ---------- estimate ---------- */}
      <Page size="LETTER" style={s.page}>
        <Stripe /><Header a={a} /><Footer a={a} />
        <Text style={s.h1}>Estimate</Text>
        {[...new Set(totals.groups.map((g) => splitGroup(g.name).category))].map((cat) => {
          const gs = totals.groups.filter((g) => splitGroup(g.name).category === cat);
          const multi = gs.length > 1 || gs.some((g) => splitGroup(g.name).sub !== null);
          return (
            <View key={cat} wrap={false} style={{ marginBottom: 8 }}>
              <Text style={s.h2}>{cat}</Text>
              {gs.map((g) => {
                const sub = splitGroup(g.name).sub;
                return (
                  <View key={g.name} style={{ marginBottom: 4 }}>
                    {sub !== null && <Text style={{ fontFamily: 'Helvetica-Bold', marginTop: 2 }}>{sub}</Text>}
                    {g.materials > 0 && <View style={s.row}><Text style={s.muted}>Materials</Text><Text style={s.muted}>{money(g.materials)}</Text></View>}
                    {g.labor > 0 && <View style={s.row}><Text style={s.muted}>Labor</Text><Text style={s.muted}>{money(g.labor)}</Text></View>}
                    {!multi && <View style={[s.row, s.rule]}><Text>Subtotal</Text><Text>{money(g.subtotal)}</Text></View>}
                  </View>
                );
              })}
              {multi && <View style={[s.row, s.rule]}><Text style={{ fontFamily: 'Helvetica-Bold' }}>{cat} total</Text><Text style={{ fontFamily: 'Helvetica-Bold' }}>{money(gs.reduce((t, g) => t + g.subtotal, 0))}</Text></View>}
            </View>
          );
        })}
        {totals.fees.length > 0 && (
          <View wrap={false} style={{ marginBottom: 8 }}>
            <Text style={s.h2}>Fees and extras</Text>
            {totals.fees.map((f, i) => <View key={i} style={s.row}><Text style={s.muted}>{f.description}</Text><Text style={s.muted}>{money(f.amount)}</Text></View>)}
          </View>
        )}
        <View wrap={false} style={{ backgroundColor: '#EAF3DE', borderRadius: 4, padding: 12, marginTop: 12 }}>
          <View style={s.row}><Text style={{ fontFamily: 'Helvetica-Bold', fontSize: 13, color: '#27500A' }}>Total, cash or check</Text><Text style={{ fontFamily: 'Helvetica-Bold', fontSize: 13, color: '#27500A' }}>{money(totals.cashTotal)}</Text></View>
          {totals.cardTotal != null && (
            <View style={s.row}><Text style={{ color: '#27500A' }}>Total if paying by card ({estimate.card_surcharge_pct}% card fee)</Text><Text style={{ color: '#27500A' }}>{money(totals.cardTotal)}</Text></View>
          )}
          <View style={s.row}><Text style={s.muted}>Deposit due to schedule{estimate.deposit_override == null ? ' (covers materials)' : ''}</Text><Text style={s.muted}>{money(totals.deposit)}</Text></View>
        </View>
        {estimate.expires_on ? <Text style={{ ...s.muted, marginTop: 8 }}>This quote is good until {fmtDate(estimate.expires_on)}.</Text> : null}
      </Page>

      {/* ---------- scope, warranties, terms, acceptance ---------- */}
      <Page size="LETTER" style={s.page}>
        <Stripe /><Header a={a} /><Footer a={a} />
        {estimate.scope ? (
          <View>
            <Text style={{ ...s.h2, marginTop: 0 }}>Scope of work</Text>
            <Text>{estimate.scope}</Text>
          </View>
        ) : null}

        {warranties.length > 0 && (
          <View wrap={false} style={{ marginTop: 12, borderLeftWidth: 3, borderLeftColor: GRASS, paddingLeft: 10 }}>
            <Text style={{ ...s.h2, marginTop: 0 }}>Warranties</Text>
            {warranties.map((t, i) => (
              <View key={i} style={{ marginBottom: 4 }}>
                <Text style={{ fontFamily: 'Helvetica-Bold' }}>{t.title}</Text>
                <Text>{t.body}</Text>
              </View>
            ))}
          </View>
        )}

        {otherTerms.length > 0 && (
          <View>
            <Text style={s.h2}>Terms</Text>
            {otherTerms.map((t, i) => (
              <View key={i} style={s.bullet} wrap={false}>
                <Text><Text style={{ fontFamily: 'Helvetica-Bold' }}>{t.title ? `${t.title}: ` : ''}</Text>{t.body}</Text>
              </View>
            ))}
          </View>
        )}

        {notes.length > 0 && (
          <View>
            <Text style={s.h2}>Notes</Text>
            {notes.map((t, i) => <View key={i} style={s.bullet}><Text style={{ width: 10 }}>•</Text><Text style={{ flex: 1 }}>{t.body}</Text></View>)}
          </View>
        )}

        {exclusions.length > 0 && (
          <View>
            <Text style={s.h2}>Not included</Text>
            {exclusions.map((t, i) => <View key={i} style={s.bullet}><Text style={{ width: 10 }}>•</Text><Text style={{ flex: 1 }}>{t.body}</Text></View>)}
          </View>
        )}

        <View wrap={false} style={{ marginTop: 24, borderTopWidth: 2, borderTopColor: RED, paddingTop: 10 }}>
          <Text style={{ fontFamily: 'Helvetica-Bold', fontSize: 12, marginBottom: 4 }}>Acceptance</Text>
          <Text style={s.muted}>
            By signing, you accept the scope, price of {money(totals.cashTotal)}{totals.cardTotal != null ? ` (${money(totals.cardTotal)} by card)` : ''}, and terms in this quote.
          </Text>
          <View style={{ flexDirection: 'row', marginTop: 34 }}>
            <View style={{ flex: 2, marginRight: 20 }}>
              <View style={{ borderBottomWidth: 0.75, borderBottomColor: '#888' }} />
              <Text style={{ ...s.muted, fontSize: 8, marginTop: 3 }}>Customer signature</Text>
            </View>
            <View style={{ flex: 1 }}>
              <View style={{ borderBottomWidth: 0.75, borderBottomColor: '#888' }} />
              <Text style={{ ...s.muted, fontSize: 8, marginTop: 3 }}>Date</Text>
            </View>
          </View>
          <View style={{ flexDirection: 'row', marginTop: 26 }}>
            <View style={{ flex: 2, marginRight: 20 }}>
              <View style={{ borderBottomWidth: 0.75, borderBottomColor: '#888' }} />
              <Text style={{ ...s.muted, fontSize: 8, marginTop: 3 }}>{settings.company_name}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <View style={{ borderBottomWidth: 0.75, borderBottomColor: '#888' }} />
              <Text style={{ ...s.muted, fontSize: 8, marginTop: 3 }}>Date</Text>
            </View>
          </View>
        </View>
      </Page>
    </Document>
  );
}
