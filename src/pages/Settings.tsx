import { useEffect, useState } from 'react';
import { supabase, must } from '../lib/supabase';
import { useCatalog } from '../lib/data';
import type { Settings, StandardText } from '../lib/types';

export default function SettingsPage() {
  const { catalog, error, reload } = useCatalog();
  const [s, setS] = useState<Settings | null>(null);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  useEffect(() => { if (catalog) setS(catalog.settings); }, [catalog]);

  async function saveSettings(e: React.FormEvent) {
    e.preventDefault();
    if (!s) return;
    try {
      must(await supabase.from('settings').update({
        company_name: s.company_name, contacts: s.contacts.filter((c) => c.name || c.phone),
        email: s.email || null, address: s.address || null, website: s.website || null, tagline: s.tagline || null,
        default_material_markup_pct: Number(s.default_material_markup_pct),
        default_crew_rate: s.default_crew_rate === null || String(s.default_crew_rate) === '' ? null : Number(s.default_crew_rate),
        card_surcharge_pct: s.card_surcharge_pct === null || String(s.card_surcharge_pct) === '' ? null : Number(s.card_surcharge_pct),
        quote_valid_days: Number(s.quote_valid_days) || 30,
      }).eq('id', 1).select());
      setMsg({ kind: 'ok', text: 'Settings saved. New estimates will use them.' });
      reload();
    } catch (err) { setMsg({ kind: 'error', text: (err as Error).message }); }
  }

  if (!catalog || !s) return <div className="page">{error ? <div className="error">{error}</div> : 'Loading…'}</div>;

  return (
    <div className="page">
      <h1 className="mb">Settings</h1>
      <form className="card stack mb" onSubmit={saveSettings}>
        <h2>Company</h2>
        <div className="grid two">
          <label className="field">Company name<input value={s.company_name} onChange={(e) => setS({ ...s, company_name: e.target.value })} /></label>
          <label className="field">Email<input type="email" value={s.email ?? ''} onChange={(e) => setS({ ...s, email: e.target.value })} /></label>
          <label className="field">Address<input value={s.address ?? ''} onChange={(e) => setS({ ...s, address: e.target.value })} /></label>
          <label className="field">Website<input value={s.website ?? ''} placeholder="Not set" onChange={(e) => setS({ ...s, website: e.target.value })} /></label>
          <label className="field">Tagline<input value={s.tagline ?? ''} placeholder="Not set" onChange={(e) => setS({ ...s, tagline: e.target.value })} /></label>
        </div>
        <div className="field" style={{ fontSize: 13, color: 'var(--text-2)', fontWeight: 500 }}>Contacts on the quote</div>
        {s.contacts.map((c, i) => (
          <div className="row" key={i}>
            <input style={{ flex: 1, minWidth: 160 }} placeholder="Name" value={c.name} onChange={(e) => { const cs = [...s.contacts]; cs[i] = { ...c, name: e.target.value }; setS({ ...s, contacts: cs }); }} />
            <input style={{ flex: 1, minWidth: 140 }} type="tel" placeholder="Phone" value={c.phone} onChange={(e) => { const cs = [...s.contacts]; cs[i] = { ...c, phone: e.target.value }; setS({ ...s, contacts: cs }); }} />
            <button type="button" className="ghost danger" onClick={() => setS({ ...s, contacts: s.contacts.filter((_, j) => j !== i) })}>Remove</button>
          </div>
        ))}
        <div><button type="button" onClick={() => setS({ ...s, contacts: [...s.contacts, { name: '', phone: '' }] })}>Add contact</button></div>

        <h2 className="mt">Pricing defaults</h2>
        <div className="grid three">
          <label className="field">Default materials markup %
            <input type="number" step="0.1" inputMode="decimal" value={s.default_material_markup_pct} onChange={(e) => setS({ ...s, default_material_markup_pct: e.target.value as unknown as number })} />
          </label>
          <label className="field">Standard crew rate per hour
            <input type="number" step="0.01" inputMode="decimal" value={s.default_crew_rate ?? ''} onChange={(e) => setS({ ...s, default_crew_rate: e.target.value as unknown as number })} />
          </label>
          <label className="field">Credit card surcharge %
            <input type="number" step="0.01" inputMode="decimal" placeholder="Not set yet" value={s.card_surcharge_pct ?? ''} onChange={(e) => setS({ ...s, card_surcharge_pct: e.target.value as unknown as number })} />
          </label>
          <label className="field">Quotes valid for (days)
            <input type="number" step="1" inputMode="numeric" value={s.quote_valid_days} onChange={(e) => setS({ ...s, quote_valid_days: e.target.value as unknown as number })} />
          </label>
        </div>
        <p className="faint">Check current Idaho and card network rules on surcharge caps and disclosure before setting the surcharge.</p>
        {msg && <div className={msg.kind === 'error' ? 'error' : 'notice'}>{msg.text}</div>}
        <div><button className="primary">Save settings</button></div>
      </form>

      <PasswordCard />

      <StandardTextEditor kind="term" title="Standard terms" rows={catalog.standardText} onChange={reload} />
      <StandardTextEditor kind="note" title="Standard notes" rows={catalog.standardText} onChange={reload} />
      <StandardTextEditor kind="exclusion" title="Standard exclusions" rows={catalog.standardText} onChange={reload} />
    </div>
  );
}

function PasswordCard() {
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (pw.length < 8) { setMsg({ kind: 'error', text: 'Use at least 8 characters.' }); return; }
    if (pw !== pw2) { setMsg({ kind: 'error', text: "The two passwords don't match." }); return; }
    setBusy(true);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) setMsg({ kind: 'error', text: error.message });
    else { setMsg({ kind: 'ok', text: 'Password changed.' }); setPw(''); setPw2(''); }
  }
  return (
    <form className="card stack mb" onSubmit={save}>
      <h2>Your password</h2>
      <div className="grid two">
        <label className="field">New password<input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></label>
        <label className="field">Type it again<input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></label>
      </div>
      {msg && <div className={msg.kind === 'error' ? 'error' : 'notice'}>{msg.text}</div>}
      <div><button className="primary" disabled={busy}>{busy ? 'Saving…' : 'Change password'}</button></div>
    </form>
  );
}

function StandardTextEditor({ kind, title, rows, onChange }: {
  kind: StandardText['kind']; title: string; rows: StandardText[]; onChange: () => void;
}) {
  const mine = rows.filter((r) => r.kind === kind);
  const [err, setErr] = useState<string | null>(null);

  async function update(id: string, patch: Partial<StandardText>) {
    try { must(await supabase.from('standard_text').update(patch).eq('id', id).select()); onChange(); }
    catch (e) { setErr((e as Error).message); }
  }
  async function add() {
    try {
      must(await supabase.from('standard_text').insert({
        kind, title: kind === 'term' ? 'New term' : null, body: 'Edit this text.', sort: (mine[mine.length - 1]?.sort ?? 0) + 10,
      }).select());
      onChange();
    } catch (e) { setErr((e as Error).message); }
  }
  async function remove(id: string) {
    if (!window.confirm('Delete this from the defaults? Existing quotes keep their copy.')) return;
    try { must(await supabase.from('standard_text').delete().eq('id', id).select()); onChange(); }
    catch (e) { setErr((e as Error).message); }
  }

  return (
    <div className="card mb">
      <div className="row between">
        <h2>{title}</h2>
        <button onClick={add}>Add</button>
      </div>
      <p className="faint">These fill in on every new quote. The switch sets whether each one starts on or off; you can still change it on any single quote.</p>
      {err && <div className="error">{err}</div>}
      {mine.map((r) => (
        <div key={r.id} className="text-entry">
          <input type="checkbox" title="On by default" checked={r.enabled_default} onChange={(e) => update(r.id, { enabled_default: e.target.checked })} style={{ marginTop: 12 }} />
          <div className="body stack" style={{ gap: 6 }}>
            {kind === 'term' && (
              <input defaultValue={r.title ?? ''} style={{ fontWeight: 600 }} onBlur={(e) => e.target.value !== (r.title ?? '') && update(r.id, { title: e.target.value })} />
            )}
            <textarea defaultValue={r.body} onBlur={(e) => e.target.value !== r.body && update(r.id, { body: e.target.value })} />
          </div>
          <button className="ghost small danger" onClick={() => remove(r.id)}>Delete</button>
        </div>
      ))}
    </div>
  );
}
