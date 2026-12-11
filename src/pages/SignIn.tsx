import { useState, type FormEvent } from 'react';
import GoogleButton from '../components/GoogleButton';
import PhoneCode from '../components/PhoneCode';
import { usePhoneEnabled } from '../lib/phone';
import { siteUrl, supabase } from '../lib/supabase';

// Ways in, in order: phone (when the project can send texts), email link, Google.
export default function SignIn({ invited }: { invited: boolean }) {
  const phoneEnabled = usePhoneEnabled();
  const [codeWaiting, setCodeWaiting] = useState(false);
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
            {phoneEnabled && <PhoneCode mode="signin" onWaiting={setCodeWaiting} />}
            {/* While a texted code is being typed in, the other ways in would only distract. */}
            {!(phoneEnabled && codeWaiting) && (
              <>
                {phoneEnabled && <div className="or"><span>or</span></div>}
                <form onSubmit={sendLink} className="stack">
                  <label htmlFor="email">Email</label>
                  <input id="email" type="email" required autoComplete="email" placeholder="you@example.com"
                    value={email} onChange={(e) => setEmail(e.target.value)} />
                  <button className="btn wide" disabled={busy}>{busy ? 'Sending…' : 'Email me a sign-in link'}</button>
                </form>
                <div className="or"><span>or</span></div>
                <GoogleButton onError={setError} />
              </>
            )}
          </>
        )}
        {error && <p className="error" role="alert">{error}</p>}
      </div>
    </div>
  );
}
