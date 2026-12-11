import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { supabase } from './supabase';
import type { Alert, EventRow, Friend, Game, Intent, League, Star, Team } from './types';

const must = <T,>(res: { data: T | null; error: { message: string } | null }): T => {
  if (res.error) throw new Error(res.error.message);
  return res.data as T;
};

// ---------------------------------------------------------------- games

type FeedArgs = { from?: string; to?: string; team?: string; event?: string; ids?: string[] };

async function fetchFeed(a: FeedArgs): Promise<Game[]> {
  return must(
    await supabase.rpc('games_feed', {
      p_from: a.from ?? null,
      p_to: a.to ?? null,
      p_team: a.team ?? null,
      p_event: a.event ?? null,
      p_ids: a.ids ?? null,
    }),
  ) as Game[];
}

export function useFeed(args: FeedArgs, enabled = true) {
  return useQuery({
    queryKey: ['feed', args],
    queryFn: () => fetchFeed(args),
    enabled,
    refetchInterval: 60_000,
  });
}

/** Applies a change to one game in every cached feed, so the UI responds instantly. */
function patchGame(qc: QueryClient, id: string, patch: (g: Game) => Game) {
  qc.setQueriesData<Game[]>({ queryKey: ['feed'] }, (old) => old?.map((g) => (g.id === id ? patch(g) : g)));
}

export function useSetStatus(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: { game: Game; intent?: Intent | null; finished?: boolean }) => {
      const intent = v.intent === undefined ? v.game.intent : v.intent;
      const finished = v.finished === undefined ? v.game.finished_at !== null : v.finished;
      if (!intent && !finished) {
        must(await supabase.from('watch_status').delete().eq('user_id', userId).eq('game_id', v.game.id));
        return;
      }
      const row: Record<string, unknown> = { user_id: userId, game_id: v.game.id, intent };
      if (v.finished !== undefined) {
        row.finished_at = finished ? new Date().toISOString() : null;
        row.auto_finished = false;
      }
      must(await supabase.from('watch_status').upsert(row, { onConflict: 'user_id,game_id' }));
    },
    onMutate: (v) => {
      patchGame(qc, v.game.id, (g) => ({
        ...g,
        intent: v.intent === undefined ? g.intent : v.intent,
        finished_at: v.finished === undefined ? g.finished_at : v.finished ? new Date().toISOString() : null,
        auto_finished: v.finished === undefined ? g.auto_finished : false,
      }));
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['feed'] }),
  });
}

// ---------------------------------------------------------------- stars

export function useStars() {
  return useQuery({
    queryKey: ['stars'],
    queryFn: async () => must(await supabase.from('stars').select('kind,target_id')) as Star[],
  });
}

export function useToggleStar(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (v: Star & { on: boolean }) => {
      const q = v.on
        ? supabase.from('stars').upsert({ user_id: userId, kind: v.kind, target_id: v.target_id })
        : supabase.from('stars').delete().eq('user_id', userId).eq('kind', v.kind).eq('target_id', v.target_id);
      must(await q);
    },
    onMutate: (v) => {
      qc.setQueryData<Star[]>(['stars'], (old = []) =>
        v.on
          ? [...old.filter((s) => !(s.kind === v.kind && s.target_id === v.target_id)), { kind: v.kind, target_id: v.target_id }]
          : old.filter((s) => !(s.kind === v.kind && s.target_id === v.target_id)),
      );
      if (v.kind === 'game') {
        patchGame(qc, v.target_id, (g) => ({ ...g, game_starred: v.on, starred: v.on || g.starred }));
      }
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: ['stars'] });
      qc.invalidateQueries({ queryKey: ['feed'] });
    },
  });
}

export const isStarred = (stars: Star[] | undefined, kind: Star['kind'], id: string) =>
  Boolean(stars?.some((s) => s.kind === kind && s.target_id === id));

// ---------------------------------------------------------------- reference data

export function useLeagues() {
  return useQuery({
    queryKey: ['leagues'],
    queryFn: async () => must(await supabase.from('leagues').select('*').order('sort')) as League[],
    staleTime: Infinity,
  });
}

export function useEvents() {
  return useQuery({
    queryKey: ['events'],
    queryFn: async () =>
      must(await supabase.from('events').select('*').order('season', { ascending: false }).order('name')) as EventRow[],
    staleTime: 10 * 60_000,
  });
}

export function useTeams(ids: string[]) {
  return useQuery({
    queryKey: ['teams', [...ids].sort()],
    queryFn: async () => must(await supabase.from('teams').select('*').in('id', ids)) as (Team & { league_id: string })[],
    enabled: ids.length > 0,
    staleTime: 10 * 60_000,
  });
}

export function useTeamSearch(q: string) {
  const term = q.trim();
  return useQuery({
    queryKey: ['team-search', term],
    queryFn: async () =>
      must(
        await supabase
          .from('teams')
          .select('*')
          .ilike('name', `%${term.replace(/[%_]/g, '')}%`)
          .order('name')
          .limit(25),
      ) as (Team & { league_id: string })[],
    enabled: term.length >= 2,
  });
}

// ---------------------------------------------------------------- friends

export function useFriends() {
  return useQuery({
    queryKey: ['friends'],
    queryFn: async () => {
      const rows = must(
        await supabase.from('friendships').select('friend:profiles!friendships_friend_id_fkey(id,display_name)'),
      ) as unknown as { friend: Friend }[];
      return rows.map((r) => r.friend).sort((a, b) => a.display_name.localeCompare(b.display_name));
    },
  });
}

export function useInviteCode() {
  return useQuery({
    queryKey: ['invite-code'],
    queryFn: async () => must(await supabase.rpc('my_invite_code')) as string,
    staleTime: Infinity,
  });
}

export type InviteInfo = { inviter_id: string; name: string; is_self: boolean; already_friends: boolean };

export function useInviteInfo(code: string) {
  return useQuery({
    queryKey: ['invite-info', code],
    queryFn: async () => must(await supabase.rpc('invite_info', { p_code: code })) as InviteInfo | null,
  });
}

export function useAcceptInvite() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (code: string) => must(await supabase.rpc('accept_invite', { p_code: code })),
    onSuccess: () => qc.invalidateQueries(),
  });
}

export function useRemoveFriend() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => must(await supabase.rpc('remove_friend', { p_friend: id })),
    onSuccess: () => qc.invalidateQueries(),
  });
}

// ---------------------------------------------------------------- alerts

export function useAlerts() {
  return useQuery({
    queryKey: ['alerts'],
    queryFn: async () =>
      must(
        await supabase
          .from('alerts')
          .select('id,game_id,created_at,read_at,friend:profiles!alerts_friend_id_fkey(display_name)')
          .order('created_at', { ascending: false })
          .limit(50),
      ) as unknown as Alert[],
  });
}

export function useMarkAlertsRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () =>
      must(await supabase.from('alerts').update({ read_at: new Date().toISOString() }).is('read_at', null)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['alerts'] }),
  });
}

// ---------------------------------------------------------------- brackets

export function useRevealNextRound(eventId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async () => must(await supabase.rpc('reveal_next_round', { p_event: eventId })),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['feed'] }),
  });
}

// ---------------------------------------------------------------- profile

export function useProfile(userId: string) {
  return useQuery({
    queryKey: ['profile', userId],
    queryFn: async () =>
      must(await supabase.from('profiles').select('id,display_name').eq('id', userId).single()) as Friend,
  });
}

export function useRename(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (name: string) =>
      must(await supabase.from('profiles').update({ display_name: name }).eq('id', userId)),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['profile'] }),
  });
}

// ---------------------------------------------------------------- live updates

/** Refetches when a friend's status, an alert or a friendship changes. */
export function useLiveUpdates(userId: string) {
  const qc = useQueryClient();
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const refresh = (keys: string[]) => {
      clearTimeout(timer);
      timer = setTimeout(() => keys.forEach((k) => qc.invalidateQueries({ queryKey: [k] })), 250);
    };
    const channel = supabase
      .channel(`live-${userId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'watch_status' }, () => refresh(['feed']))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'alerts' }, () => refresh(['alerts']))
      .on('postgres_changes', { event: '*', schema: 'public', table: 'friendships' }, () => refresh(['friends', 'feed']))
      .subscribe();
    return () => {
      clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [qc, userId]);
}
