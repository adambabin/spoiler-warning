import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';

type State = { loading: boolean; session: Session | null };
const Ctx = createContext<State>({ loading: true, session: null });

export function SessionProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ loading: true, session: null });
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setState({ loading: false, session: data.session }));
    const { data } = supabase.auth.onAuthStateChange((_event, session) => setState({ loading: false, session }));
    return () => data.subscription.unsubscribe();
  }, []);
  return <Ctx.Provider value={state}>{children}</Ctx.Provider>;
}

export const useSession = () => useContext(Ctx);

/** The signed-in user's id. Only call inside the signed-in part of the app. */
export function useUserId(): string {
  const { session } = useContext(Ctx);
  if (!session) throw new Error('not signed in');
  return session.user.id;
}
