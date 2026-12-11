import { useState, type FormEvent } from 'react';
import { useRename } from '../lib/api';
import { useUserId } from '../lib/session';
import { supabase } from '../lib/supabase';

/** Shown once after a first sign-in by phone, which gives us no name to show friends. */
export default function NameYourself() {
  const userId = useUserId();
  const rename = useRename(userId);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(e: FormEvent) {
    e.preventDefault();
    const next = name.trim();
    if (!next) return;
    setBusy(true);
    setError(null);
    try {
      await rename.mutateAsync(next);
      // Remembered on the account, so this screen never comes back on another device.
      const { error } = await supabase.auth.updateUser({ data: { named: true } });
      if (error) throw error;
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save. Please try again.');
      setBusy(false);
    }
  }

  return (
    <div className="center">
      <div className="card pad narrow signin">
        <h1>What should friends call you?</h1>
        <p className="muted">This is the name they’ll see next to your games. You can change it later.</p>
        <form onSubmit={save} className="stack">
          <label htmlFor="name">Your name</label>
          <input id="name" maxLength={40} required autoFocus autoComplete="name"
            value={name} onChange={(e) => setName(e.target.value)} />
          <button className="btn primary wide" disabled={busy}>{busy ? 'Saving…' : 'Continue'}</button>
        </form>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="btn quiet" onClick={() => supabase.auth.signOut()}>Sign out</button>
      </div>
    </div>
  );
}
