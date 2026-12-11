import { useState, type FormEvent } from 'react';
import { formatPhone, normalizePhone } from '../lib/phone';
import { supabase } from '../lib/supabase';

// Two steps: ask for a number and text it a code, then check the code.
// "signin" signs in (creating the account on first use); "attach" adds the number to the
// account that is already signed in, so the same person can use either way in later.

type Props = {
  mode: 'signin' | 'attach';
  /** Called once the code has been accepted. */
  onDone?: () => void;
  /** Told whether a code has been sent and is waiting to be typed in. */
  onWaiting?: (waiting: boolean) => void;
};

export default function PhoneCode({ mode, onDone, onWaiting }: Props) {
  const [typed, setTyped] = useState('');
  const [phone, setPhoneState] = useState<string | null>(null); // set once a code has been sent
  const setPhone = (next: string | null) => { setPhoneState(next); onWaiting?.(next !== null); };
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [resent, setResent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(to: string): Promise<boolean> {
    setBusy(true);
    setError(null);
    const { error } = mode === 'signin'
      ? await supabase.auth.signInWithOtp({ phone: to })
      : await supabase.auth.updateUser({ phone: to });
    setBusy(false);
    if (error) setError(friendly(error.message));
    return !error;
  }

  async function submitNumber(e: FormEvent) {
    e.preventDefault();
    const to = normalizePhone(typed);
    if (!to) {
      setError('That doesn’t look like a phone number. Outside the US and Canada, start with + and your country code.');
      return;
    }
    if (await send(to)) setPhone(to);
  }

  async function submitCode(e: FormEvent) {
    e.preventDefault();
    if (!phone) return;
    setBusy(true);
    setError(null);
    const { error } = await supabase.auth.verifyOtp({
      phone,
      token: code.trim(),
      type: mode === 'signin' ? 'sms' : 'phone_change',
    });
    setBusy(false);
    if (error) setError(friendly(error.message));
    else onDone?.();
  }

  async function resend() {
    if (!phone) return;
    setResent(false);
    if (await send(phone)) setResent(true);
  }

  if (!phone) {
    return (
      <form onSubmit={submitNumber} className="stack">
        <label htmlFor="phone">Phone number</label>
        <input id="phone" type="tel" required autoComplete="tel" inputMode="tel" placeholder="(555) 123-4567"
          value={typed} onChange={(e) => setTyped(e.target.value)} />
        <button className={mode === 'signin' ? 'btn primary wide' : 'btn wide'} disabled={busy}>{busy ? 'Sending…' : 'Text me a code'}</button>
        <p className="muted small">We’ll text a 6-digit code. Message and data rates may apply.</p>
        {error && <p className="error" role="alert">{error}</p>}
      </form>
    );
  }

  return (
    <form onSubmit={submitCode} className="stack">
      <label htmlFor="code">Code sent to {formatPhone(phone)}</label>
      <input id="code" required autoFocus autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}"
        maxLength={6} placeholder="123456" className="code"
        value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} />
      <button className="btn primary wide" disabled={busy || code.length !== 6}>{busy ? 'Checking…' : 'Continue'}</button>
      <div className="row spread">
        <button type="button" className="btn quiet" disabled={busy} onClick={resend}>Send a new code</button>
        <button type="button" className="btn quiet" disabled={busy}
          onClick={() => { setPhone(null); setCode(''); setError(null); setResent(false); }}>
          Change number
        </button>
      </div>
      {resent && !error && <p className="notice" role="status">New code sent.</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}

/** The sign-in service's wording is written for developers; say the common ones plainly. */
function friendly(message: string): string {
  const m = message.toLowerCase();
  if (m.includes('expired') || m.includes('invalid')) return 'That code is wrong or has expired. Check it, or send a new one.';
  if (m.includes('rate limit') || m.includes('security purposes')) return 'Too many tries. Wait a minute, then try again.';
  if (m.includes('already') && m.includes('registered')) return 'That number already belongs to another account.';
  // Anything the text-message provider says is about our setup, not something the person can fix.
  if (m.includes('provider')) return 'We couldn’t send a text to that number right now. Please try again later, or sign in another way.';
  return message;
}
