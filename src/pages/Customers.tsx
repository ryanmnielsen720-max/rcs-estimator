import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { supabase, must } from '../lib/supabase';
import type { Customer } from '../lib/types';

type Row = Customer & { properties: { id: string; address: string }[] };

export default function Customers() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [q, setQ] = useState('');
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState({ name: '', phone: '', email: '', notes: '' });
  const [error, setError] = useState<string | null>(null);
  const nav = useNavigate();

  useEffect(() => {
    supabase.from('customers').select('*, properties(id, address)').order('name')
      .then((r) => setRows(must(r) as Row[]), (e) => setError(e.message));
  }, []);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    if (!rows) return [];
    if (!s) return rows;
    return rows.filter((r) =>
      [r.name, r.phone, r.email, ...r.properties.map((p) => p.address)].some((v) => v?.toLowerCase().includes(s)));
  }, [rows, q]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    try {
      const c = must(await supabase.from('customers').insert({
        name: form.name.trim(), phone: form.phone || null, email: form.email || null, notes: form.notes || null,
      }).select().single()) as Customer;
      nav(`/customers/${c.id}`);
    } catch (err) { setError((err as Error).message); }
  }

  return (
    <div className="page">
      <div className="row between mb">
        <h1>Customers</h1>
        <button className="primary" onClick={() => setAdding(true)}>New customer</button>
      </div>
      {error && <div className="error mb">{error}</div>}

      {adding && (
        <form className="card stack mb" onSubmit={save}>
          <h2>New customer</h2>
          <div className="grid two">
            <label className="field">Name<input required autoFocus value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
            <label className="field">Phone<input type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>
            <label className="field">Email<input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
          </div>
          <label className="field">Notes<textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} /></label>
          <div className="row">
            <button className="primary">Save and add a property</button>
            <button type="button" className="ghost" onClick={() => setAdding(false)}>Cancel</button>
          </div>
        </form>
      )}

      <input placeholder="Search by name, phone, email, or address" value={q} onChange={(e) => setQ(e.target.value)} className="mb" />

      <div className="card" style={{ padding: 0 }}>
        {rows === null && <div className="list-item muted">Loading…</div>}
        {rows && filtered.length === 0 && (
          <div className="list-item muted">{rows.length ? 'No matches.' : 'Add your first customer to get started.'}</div>
        )}
        {filtered.map((c) => (
          <Link key={c.id} to={`/customers/${c.id}`} className="list-item">
            <div style={{ flex: 1 }}>
              <div style={{ fontWeight: 600 }}>{c.name}</div>
              <div className="faint">{[c.phone, c.email].filter(Boolean).join(' · ') || 'No contact info'}</div>
            </div>
            <div className="faint right">
              {c.properties.length} {c.properties.length === 1 ? 'property' : 'properties'}
            </div>
          </Link>
        ))}
      </div>
    </div>
  );
}
