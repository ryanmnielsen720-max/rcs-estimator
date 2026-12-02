import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { supabase, must } from '../lib/supabase';
import { STATUS_LABEL, STATUS_TONE } from '../lib/data';
import { money0 } from '../lib/calc';

type Row = {
  id: string; title: string; status: string; updated_at: string;
  properties: { address: string; customers: { id: string; name: string } };
  estimates: { quote_number: number; totals: { cashTotal?: number } }[];
};

const FILTERS = ['active', 'draft', 'quoted', 'won', 'lost', 'completed', 'archived', 'all'] as const;

export default function Jobs() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('active');
  const [q, setQ] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    supabase.from('jobs')
      .select('id, title, status, updated_at, properties(address, customers(id, name)), estimates(quote_number, totals)')
      .order('updated_at', { ascending: false })
      .then((r) => setRows(must(r) as unknown as Row[]), (e) => setError(e.message));
  }, []);

  const shown = useMemo(() => {
    if (!rows) return [];
    const s = q.trim().toLowerCase();
    return rows.filter((r) => {
      if (filter === 'active' && !['draft', 'quoted'].includes(r.status)) return false;
      if (filter !== 'active' && filter !== 'all' && r.status !== filter) return false;
      if (!s) return true;
      return [r.title, r.properties.address, r.properties.customers.name].some((v) => v.toLowerCase().includes(s));
    });
  }, [rows, filter, q]);

  return (
    <div className="page">
      <div className="row between mb">
        <h1>Jobs</h1>
        <Link to="/customers"><button className="primary">New job</button></Link>
      </div>
      {error && <div className="error mb">{error}</div>}
      <div className="row mb">
        <input style={{ flex: 1, minWidth: 220 }} placeholder="Search jobs, customers, or addresses" value={q} onChange={(e) => setQ(e.target.value)} />
        <select style={{ width: 160 }} value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
          {FILTERS.map((f) => <option key={f} value={f}>{f === 'active' ? 'Open jobs' : f === 'all' ? 'All jobs' : STATUS_LABEL[f]}</option>)}
        </select>
      </div>
      <div className="card" style={{ padding: 0 }}>
        {rows === null && <div className="list-item muted">Loading…</div>}
        {rows && shown.length === 0 && (
          <div className="list-item muted">
            {rows.length ? 'No jobs match.' : 'No jobs yet. Pick a customer and start a job from one of their properties.'}
          </div>
        )}
        {shown.map((r) => {
          const est = r.estimates[0];
          return (
            <Link key={r.id} to={`/jobs/${r.id}`} className="list-item">
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600 }}>{r.title}</div>
                <div className="faint">{r.properties.customers.name} · {r.properties.address}</div>
              </div>
              <div className="right">
                {est?.totals?.cashTotal ? <div style={{ fontWeight: 600 }}>{money0(est.totals.cashTotal)}</div> : null}
                <span className={`pill ${STATUS_TONE[r.status]}`}>{STATUS_LABEL[r.status]}</span>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
