import { useEffect, useRef, useState } from 'react';
import { siteUrl, supabase } from '../lib/supabase';

// Google's own sign-in button. Signing in this way happens on this site (Google hands us
// an ID token, which Supabase verifies), so Google's prompt names this site rather than
// the Supabase project address that the redirect flow shows.
//
// If Google's script can't load (blocked, offline) or no client ID is configured, we fall
// back to the redirect flow so sign-in still works.
//
// With `link`, the Google account is added to the account that is already signed in
// instead of signing in.

const CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID as string | undefined;
const SCRIPT = 'https://accounts.google.com/gsi/client';

declare global {
  interface Window {
    google?: { accounts: { id: {
      initialize: (o: Record<string, unknown>) => void;
      renderButton: (el: HTMLElement, o: Record<string, unknown>) => void;
    } } };
  }
}

let scriptPromise: Promise<void> | null = null;
function loadScript(): Promise<void> {
  scriptPromise ??= new Promise<void>((resolve, reject) => {
    if (window.google?.accounts?.id) return resolve();
    const s = document.createElement('script');
    s.src = SCRIPT;
    s.async = true;
    s.onload = () => (window.google?.accounts?.id ? resolve() : reject(new Error('Google script did not initialise')));
    s.onerror = () => reject(new Error('Google script failed to load'));
    document.head.appendChild(s);
  }).catch((e) => {
    scriptPromise = null;
    throw e;
  });
  return scriptPromise;
}

/** Google gets the hash; Supabase gets the original and checks they match. */
async function makeNonce(): Promise<{ raw: string; hashed: string }> {
  const raw = Array.from(crypto.getRandomValues(new Uint8Array(24)), (b) => b.toString(16).padStart(2, '0')).join('');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(raw));
  const hashed = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
  return { raw, hashed };
}

type Props = { onError: (message: string) => void; link?: boolean; onDone?: () => void };

export default function GoogleButton({ onError, link = false, onDone }: Props) {
  const holder = useRef<HTMLDivElement>(null);
  const [mode, setMode] = useState<'loading' | 'google' | 'fallback'>(CLIENT_ID ? 'loading' : 'fallback');

  useEffect(() => {
    if (!CLIENT_ID) return;
    let cancelled = false;
    // Don't leave people staring at an empty space if Google is slow or blocked.
    const giveUp = setTimeout(() => !cancelled && setMode((m) => (m === 'loading' ? 'fallback' : m)), 4000);
    (async () => {
      try {
        const [nonce] = await Promise.all([makeNonce(), loadScript()]);
        if (cancelled || !holder.current) return;
        window.google!.accounts.id.initialize({
          client_id: CLIENT_ID,
          nonce: nonce.hashed,
          callback: async (res: { credential?: string }) => {
            if (!res.credential) return onError('Google did not return a sign-in. Please try again.');
            const credentials = { provider: 'google', token: res.credential, nonce: nonce.raw };
            const { error } = link
              ? await supabase.auth.linkIdentity(credentials)
              : await supabase.auth.signInWithIdToken(credentials);
            if (error) onError(error.message);
            else onDone?.();
          },
        });
        const width = Math.min(400, Math.max(200, Math.floor(holder.current.getBoundingClientRect().width)));
        window.google!.accounts.id.renderButton(holder.current, {
          type: 'standard', theme: 'filled_blue', size: 'large', shape: 'rectangular', text: 'continue_with',
          logo_alignment: 'left', width,
        });
        setMode('google');
      } catch {
        if (!cancelled) setMode('fallback');
      } finally {
        clearTimeout(giveUp);
      }
    })();
    return () => {
      cancelled = true;
      clearTimeout(giveUp);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function redirect() {
    const request = { provider: 'google' as const, options: { redirectTo: siteUrl() } };
    const { error } = link ? await supabase.auth.linkIdentity(request) : await supabase.auth.signInWithOAuth(request);
    if (error) onError(error.message);
  }

  return (
    <>
      <div ref={holder} className="google-holder" hidden={mode !== 'google'} />
      {mode === 'loading' && <div className="btn wide" aria-hidden="true">&nbsp;</div>}
      {mode === 'fallback' && <button className="btn wide" onClick={redirect}>Continue with Google</button>}
    </>
  );
}
