import { useState, type FormEvent } from 'react';
import SignInMethods from '../components/SignInMethods';
import { useProfile, useRename } from '../lib/api';
import { useSession, useUserId } from '../lib/session';
import { supabase } from '../lib/supabase';

export default function You() {
  const userId = useUserId();
  const profile = useProfile(userId);
  // The form starts from the saved name, so it is only shown once that has loaded.
  if (!profile.data) return <p className="muted pad">Loading…</p>;
  return <YouForm userId={userId} initialName={profile.data.display_name} />;
}

function YouForm({ userId, initialName }: { userId: string; initialName: string }) {
  const { session } = useSession();
  const rename = useRename(userId);
  const [name, setName] = useState(initialName);
  const [saved, setSaved] = useState(false);

  function save(e: FormEvent) {
    e.preventDefault();
    const next = name.trim();
    if (!next) return;
    rename.mutate(next, { onSuccess: () => { setSaved(true); setTimeout(() => setSaved(false), 2000); } });
  }

  return (
    <>
      <h1>You</h1>
      <section className="card pad">
        <form onSubmit={save} className="stack">
          <label htmlFor="name">Name your friends see</label>
          <div className="row">
            <input id="name" maxLength={40} required value={name} onChange={(e) => setName(e.target.value)} />
            <button className="btn primary" disabled={rename.isPending}>{saved ? 'Saved' : 'Save'}</button>
          </div>
        </form>
        <button className="btn" onClick={() => supabase.auth.signOut()}>Sign out</button>
      </section>
      {session && <SignInMethods user={session.user} />}
      <section className="card pad">
        <h2>How spoilers are kept out</h2>
        <ul className="plain">
          <li>There are no scores anywhere in this app.</li>
          <li>Whether a game is in progress or over stays hidden until you mark it seen or “not watching”.</li>
          <li>Every possible game of a playoff series is listed, so you can’t tell how long it ran.</li>
          <li>Later-round matchups stay hidden until you’ve seen the games that decide them.</li>
        </ul>
      </section>
    </>
  );
}
