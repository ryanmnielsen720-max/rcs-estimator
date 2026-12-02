import { useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes, Link } from 'react-router-dom';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './lib/supabase';
import Login from './pages/Login';
import Customers from './pages/Customers';
import CustomerDetail from './pages/CustomerDetail';
import JobWorkspace from './pages/JobWorkspace';
import Prices from './pages/Prices';
import SettingsPage from './pages/Settings';
import Jobs from './pages/Jobs';

export default function App() {
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [allowed, setAllowed] = useState<boolean | null>(null);

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);

  // Confirm this login is on the approved list (the database enforces it too)
  useEffect(() => {
    if (!session) { setAllowed(null); return; }
    supabase.from('settings').select('id').limit(1).then(({ data, error }) => {
      setAllowed(!error && !!data && data.length > 0);
    });
  }, [session]);

  if (session === undefined) return null;
  if (!session) return <Login />;
  if (allowed === null) return null;
  if (!allowed) {
    return (
      <div className="login">
        <div className="card stack">
          <img src="/logo.jpg" alt="" />
          <h2>Account not approved</h2>
          <p className="muted">
            {session.user.email} is signed in, but it isn't on the approved list for this app.
            Ask Ryan or Chuck to add it.
          </p>
          <button onClick={() => supabase.auth.signOut()}>Sign out</button>
        </div>
      </div>
    );
  }

  return (
    <div className="app">
      <header className="topbar">
        <Link to="/" className="brand">
          <img src="/logo.jpg" alt="RCS Lawn Service" />
          <span>RCS Estimator</span>
        </Link>
        <nav className="nav">
          <NavLink to="/jobs">Jobs</NavLink>
          <NavLink to="/customers">Customers</NavLink>
          <NavLink to="/prices">Prices</NavLink>
          <NavLink to="/settings">Settings</NavLink>
        </nav>
        <div className="spacer" />
        <button className="ghost small" onClick={() => supabase.auth.signOut()} title={session.user.email ?? ''}>
          Sign out
        </button>
      </header>
      <main className="main">
        <Routes>
          <Route path="/" element={<Navigate to="/jobs" replace />} />
          <Route path="/jobs" element={<Jobs />} />
          <Route path="/customers" element={<Customers />} />
          <Route path="/customers/:id" element={<CustomerDetail />} />
          <Route path="/jobs/:id" element={<JobWorkspace />} />
          <Route path="/prices" element={<Prices />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="*" element={<Navigate to="/jobs" replace />} />
        </Routes>
      </main>
    </div>
  );
}
