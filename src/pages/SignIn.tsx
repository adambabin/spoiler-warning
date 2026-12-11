import { useState, type FormEvent } from 'react';
import { siteUrl, supabase } from '../lib/supabase';

export default function SignIn({ invited }: { invited: boolean }) {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function sendLink(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.signInWithOtp({ email, options: { emailRedirectTo: siteUrl() } });
    setBusy(false);
    if (error) setError(error.message);
    else setSent(true);
  }

  async function google() {
    setError(null);
    const { error } = await supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: siteUrl() } });
    if (error) setError(error.message);
  }

  return (
    <div className="center">
      <div className="card pad narrow signin">
        <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" width="56" height="56" />
        <h1>Spoiler Warning</h1>
        <p className="muted">
          {invited
            ? 'A friend invited you. Sign in to connect and see when it’s safe to text each other about the game.'
            : 'Tell friends how you’re watching the game, and when it’s safe to text you. No scores here, ever.'}
        </p>
        {sent ? (
          <p className="notice" role="status">Check {email} for a sign-in link. You can close this tab.</p>
        ) : (
          <>
            <button className="btn primary wide" onClick={google}>Continue with Google</button>
            <div className="or"><span>or</span></div>
            <form onSubmit={sendLink} className="stack">
              <label htmlFor="email">Email</label>
              <input id="email" type="email" required autoComplete="email" placeholder="you@example.com"
                value={email} onChange={(e) => setEmail(e.target.value)} />
              <button className="btn wide" disabled={busy}>{busy ? 'Sending…' : 'Email me a sign-in link'}</button>
            </form>
          </>
        )}
        {error && <p className="error" role="alert">{error}</p>}
      </div>
    </div>
  );
}
