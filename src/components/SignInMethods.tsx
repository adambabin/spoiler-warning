import { useEffect, useState, type FormEvent } from 'react';
import type { User } from '@supabase/supabase-js';
import GoogleButton from './GoogleButton';
import PhoneCode from './PhoneCode';
import { formatPhone, usePhoneEnabled } from '../lib/phone';
import { siteUrl, supabase } from '../lib/supabase';

// The You screen's list of ways into this account: phone, email and Google. Any that are
// missing can be added, so one person has one account however they sign in.

export default function SignInMethods({ user }: { user: User }) {
  const phoneEnabled = usePhoneEnabled();
  const [adding, setAdding] = useState<'phone' | 'email' | 'google' | null>(null);
  const [error, setError] = useState<string | null>(null);

  const google = user.identities?.find((i) => i.provider === 'google');
  const googleEmail = google?.identity_data?.email as string | undefined;
  const pendingEmail = user.new_email;

  // The emailed link is usually opened in another tab or app; pick up the result on return.
  useEffect(() => {
    if (!pendingEmail) return;
    const check = () => { if (document.visibilityState === 'visible') void supabase.auth.refreshSession(); };
    document.addEventListener('visibilitychange', check);
    return () => document.removeEventListener('visibilitychange', check);
  }, [pendingEmail]);

  const open = (which: typeof adding) => { setError(null); setAdding(which); };

  return (
    <section className="card pad">
      <h2>Ways to sign in</h2>
      <p className="muted small">Each of these gets you into this same account. Friends never see them.</p>
      <ul className="methods">
        {(phoneEnabled || user.phone) && (
          <li>
            <Row label="Phone" value={user.phone ? formatPhone(user.phone) : null}
              action="Add" active={adding === 'phone'} onAdd={() => open('phone')} onCancel={() => open(null)} />
            {adding === 'phone' && !user.phone && <PhoneCode mode="attach" onDone={() => setAdding(null)} />}
          </li>
        )}
        <li>
          <Row label="Email" value={user.email || null}
            action="Add" active={adding === 'email'} onAdd={() => open('email')} onCancel={() => open(null)} />
          {!user.email && pendingEmail && adding !== 'email' && (
            <p className="notice" role="status">Check {pendingEmail} for a link to confirm it.</p>
          )}
          {adding === 'email' && !user.email && <AddEmail onSent={() => setAdding(null)} />}
        </li>
        <li>
          <Row label="Google" value={google ? googleEmail ?? 'Connected' : null}
            action="Connect" active={adding === 'google'} onAdd={() => open('google')} onCancel={() => open(null)} />
          {adding === 'google' && !google && (
            <GoogleButton link onError={(m) => setError(friendly(m))} onDone={() => setAdding(null)} />
          )}
        </li>
      </ul>
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}

function Row(p: { label: string; value: string | null; action: string; active: boolean; onAdd: () => void; onCancel: () => void }) {
  return (
    <div className="row spread">
      <div className="grow">
        <div className="method-label">{p.label}</div>
        <div className={p.value ? 'method-value' : 'method-value muted'}>{p.value ?? 'Not added'}</div>
      </div>
      {!p.value && (p.active
        ? <button type="button" className="btn quiet" onClick={p.onCancel}>Cancel</button>
        : <button type="button" className="btn" aria-label={`${p.action} ${p.label}`} onClick={p.onAdd}>{p.action}</button>)}
    </div>
  );
}

function AddEmail({ onSent }: { onSent: () => void }) {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.updateUser({ email: email.trim() }, { emailRedirectTo: siteUrl() });
    setBusy(false);
    if (error) setError(friendly(error.message));
    else onSent();
  }

  return (
    <form onSubmit={submit} className="stack">
      <label htmlFor="add-email">Email address</label>
      <input id="add-email" type="email" required autoFocus autoComplete="email" placeholder="you@example.com"
        value={email} onChange={(e) => setEmail(e.target.value)} />
      <button className="btn wide" disabled={busy}>{busy ? 'Sending…' : 'Email me a link to confirm'}</button>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}

function friendly(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('already')) return 'That one already belongs to another account. Sign in with it to use that account instead.';
  if (m.includes('rate limit') || m.includes('security purposes')) return 'Too many tries. Wait a minute, then try again.';
  return message;
}
