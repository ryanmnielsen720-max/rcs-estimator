import { useState } from 'react';
import { supabase } from '../lib/supabase';

type Mode = 'signin' | 'signup' | 'reset';

export default function Login() {
  const [mode, setMode] = useState<Mode>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg(null);
    try {
      if (mode === 'signin') {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else if (mode === 'signup') {
        if (password.length < 8) throw new Error('Use at least 8 characters for the password.');
        const { error, data } = await supabase.auth.signUp({
          email, password, options: { emailRedirectTo: window.location.origin },
        });
        if (error) throw error;
        if (!data.session) setMsg({ kind: 'ok', text: 'Check your email to confirm the account, then sign in.' });
      } else {
        const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin });
        if (error) throw error;
        setMsg({ kind: 'ok', text: 'If that email has an account, a reset link is on its way.' });
      }
    } catch (err) {
      setMsg({ kind: 'error', text: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="login">
      <form className="card stack" onSubmit={submit}>
        <img src="/logo.jpg" alt="RCS Lawn Service" />
        <h2 style={{ textAlign: 'center' }}>
          {mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create your account' : 'Reset password'}
        </h2>
        <label className="field">
          Email
          <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        {mode !== 'reset' && (
          <label className="field">
            Password
            <input
              type="password" required minLength={mode === 'signup' ? 8 : undefined}
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              value={password} onChange={(e) => setPassword(e.target.value)}
            />
          </label>
        )}
        {msg && <div className={msg.kind === 'error' ? 'error' : 'notice'}>{msg.text}</div>}
        <button className="primary" disabled={busy}>
          {busy ? 'One moment…' : mode === 'signin' ? 'Sign in' : mode === 'signup' ? 'Create account' : 'Send reset link'}
        </button>
        <div className="row between faint">
          {mode === 'signin' ? (
            <>
              <a href="#" onClick={(e) => { e.preventDefault(); setMode('signup'); setMsg(null); }}>First time? Create account</a>
              <a href="#" onClick={(e) => { e.preventDefault(); setMode('reset'); setMsg(null); }}>Forgot password</a>
            </>
          ) : (
            <a href="#" onClick={(e) => { e.preventDefault(); setMode('signin'); setMsg(null); }}>Back to sign in</a>
          )}
        </div>
        <p className="faint" style={{ textAlign: 'center' }}>Only approved RCS Lawn Service accounts can use this app.</p>
      </form>
    </div>
  );
}
