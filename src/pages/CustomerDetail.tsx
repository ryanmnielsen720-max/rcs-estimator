import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { supabase, must } from '../lib/supabase';
import type { Customer, Job, Property } from '../lib/types';
import { createJob, geocode, STATUS_LABEL, STATUS_TONE } from '../lib/data';

type PropRow = Property & { jobs: Job[] };

export default function CustomerDetail() {
  const { id } = useParams();
  const nav = useNavigate();
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [props, setProps] = useState<PropRow[]>([]);
  const [editing, setEditing] = useState(false);
  const [addingProp, setAddingProp] = useState(false);
  const [propForm, setPropForm] = useState({ label: '', address: '' });
  const [jobFor, setJobFor] = useState<string | null>(null);
  const [jobTitle, setJobTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const c = must(await supabase.from('customers').select('*').eq('id', id!).single()) as Customer;
      const p = must(await supabase.from('properties').select('*, jobs(*)').eq('customer_id', id!).order('created_at')) as PropRow[];
      setCustomer(c);
      setProps(p.map((x) => ({ ...x, jobs: [...x.jobs].sort((a, b) => b.created_at.localeCompare(a.created_at)) })));
    } catch (e) { setError((e as Error).message); }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  async function saveCustomer(e: React.FormEvent) {
    e.preventDefault();
    if (!customer) return;
    try {
      must(await supabase.from('customers').update({
        name: customer.name, phone: customer.phone || null, email: customer.email || null, notes: customer.notes || null,
      }).eq('id', customer.id).select());
      setEditing(false);
    } catch (err) { setError((err as Error).message); }
  }

  async function addProperty(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const geo = await geocode(propForm.address);
      must(await supabase.from('properties').insert({
        customer_id: id, label: propForm.label || null, address: propForm.address.trim(),
        lat: geo?.lat ?? null, lng: geo?.lng ?? null,
      }).select());
      setPropForm({ label: '', address: '' });
      setAddingProp(false);
      if (!geo) setError("Saved, but the address couldn't be found on the map. You can still pan to it when designing.");
      await load();
    } catch (err) { setError((err as Error).message); }
    setBusy(false);
  }

  async function startJob(p: PropRow) {
    setBusy(true);
    try {
      const jobId = await createJob(p.id, jobTitle.trim() || 'Landscape project', p.lat, p.lng);
      nav(`/jobs/${jobId}`);
    } catch (err) { setError((err as Error).message); setBusy(false); }
  }

  async function deleteCustomer() {
    if (!customer) return;
    if (!window.confirm(`Delete ${customer.name} and all of their properties, jobs, and estimates? This can't be undone.`)) return;
    try {
      must(await supabase.from('customers').delete().eq('id', customer.id).select());
      nav('/customers');
    } catch (err) { setError((err as Error).message); }
  }

  if (!customer) return <div className="page">{error ? <div className="error">{error}</div> : 'Loading…'}</div>;

  return (
    <div className="page">
      <div className="faint mb"><Link to="/customers">Customers</Link> / {customer.name}</div>
      {error && <div className="error mb">{error}</div>}

      {editing ? (
        <form className="card stack mb" onSubmit={saveCustomer}>
          <div className="grid two">
            <label className="field">Name<input required value={customer.name} onChange={(e) => setCustomer({ ...customer, name: e.target.value })} /></label>
            <label className="field">Phone<input type="tel" value={customer.phone ?? ''} onChange={(e) => setCustomer({ ...customer, phone: e.target.value })} /></label>
            <label className="field">Email<input type="email" value={customer.email ?? ''} onChange={(e) => setCustomer({ ...customer, email: e.target.value })} /></label>
          </div>
          <label className="field">Notes<textarea value={customer.notes ?? ''} onChange={(e) => setCustomer({ ...customer, notes: e.target.value })} /></label>
          <div className="row">
            <button className="primary">Save</button>
            <button type="button" className="ghost" onClick={() => { setEditing(false); load(); }}>Cancel</button>
            <div className="spacer" style={{ flex: 1 }} />
            <button type="button" className="danger" onClick={deleteCustomer}>Delete customer</button>
          </div>
        </form>
      ) : (
        <div className="card mb">
          <div className="row between">
            <div>
              <h1>{customer.name}</h1>
              <div className="muted">
                {customer.phone && <a href={`tel:${customer.phone}`}>{customer.phone}</a>}
                {customer.phone && customer.email && ' · '}
                {customer.email && <a href={`mailto:${customer.email}`}>{customer.email}</a>}
              </div>
              {customer.notes && <p className="mt" style={{ whiteSpace: 'pre-wrap' }}>{customer.notes}</p>}
            </div>
            <button onClick={() => setEditing(true)}>Edit</button>
          </div>
        </div>
      )}

      <div className="row between mb">
        <h2>Properties</h2>
        <button onClick={() => setAddingProp(true)}>Add property</button>
      </div>

      {addingProp && (
        <form className="card stack mb" onSubmit={addProperty}>
          <div className="grid two">
            <label className="field">Address<input required autoFocus placeholder="123 Main St, Meridian, ID" value={propForm.address} onChange={(e) => setPropForm({ ...propForm, address: e.target.value })} /></label>
            <label className="field">Label (optional)<input placeholder="Home, Rental" value={propForm.label} onChange={(e) => setPropForm({ ...propForm, label: e.target.value })} /></label>
          </div>
          <div className="row">
            <button className="primary" disabled={busy}>{busy ? 'Finding on map…' : 'Save property'}</button>
            <button type="button" className="ghost" onClick={() => setAddingProp(false)}>Cancel</button>
          </div>
        </form>
      )}

      {props.length === 0 && !addingProp && <div className="card muted">Add a property to start a job.</div>}

      <div className="stack">
        {props.map((p) => (
          <div className="card" key={p.id}>
            <div className="row between">
              <div>
                <div style={{ fontWeight: 600 }}>{p.label ? `${p.label}: ` : ''}{p.address}</div>
                {p.lat == null && <div className="faint">Not found on the map yet</div>}
              </div>
              <button className="primary" onClick={() => { setJobFor(p.id); setJobTitle(''); }}>New job</button>
            </div>
            {jobFor === p.id && (
              <div className="row mt">
                <input style={{ flex: 1, minWidth: 200 }} autoFocus placeholder="Job name, like Backyard patio and beds" value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} />
                <button className="primary" disabled={busy} onClick={() => startJob(p)}>{busy ? 'Creating…' : 'Start designing'}</button>
                <button className="ghost" onClick={() => setJobFor(null)}>Cancel</button>
              </div>
            )}
            {p.jobs.length > 0 && (
              <div className="mt" style={{ borderTop: '1px solid var(--line)' }}>
                {p.jobs.map((j) => (
                  <Link key={j.id} to={`/jobs/${j.id}`} className="list-item" style={{ paddingLeft: 0, paddingRight: 0 }}>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 500 }}>{j.title}</div>
                      <div className="faint">Started {new Date(j.created_at).toLocaleDateString()}</div>
                    </div>
                    <span className={`pill ${STATUS_TONE[j.status]}`}>{STATUS_LABEL[j.status]}</span>
                  </Link>
                ))}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
