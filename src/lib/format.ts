import type { Game, Intent } from './types';

export const dayKey = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

export const parseDay = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, m - 1, d);
};

export const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);

export function dayLabel(d: Date, today = new Date()): string {
  const diff = Math.round((addDays(d, 0).getTime() - addDays(today, 0).getTime()) / 86_400_000);
  if (diff === 0) return 'Today';
  if (diff === -1) return 'Yesterday';
  if (diff === 1) return 'Tomorrow';
  return d.toLocaleDateString(undefined, { weekday: 'long' });
}

export const shortDate = (d: Date) => d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

export function gameTime(g: Game, withDate = false): string {
  if (g.schedule_note === 'postponed') return 'Postponed';
  if (g.schedule_note === 'canceled') return 'Canceled';
  if (!g.starts_at) return 'Date to be announced';
  const d = new Date(g.starts_at);
  const date = d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
  if (g.time_tbd) return withDate ? `${date} · time TBD` : 'Time TBD';
  const time = d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return withDate ? `${date} · ${time}` : time;
}

export function matchup(g: Game): string {
  const a = g.away?.short_name ?? g.away?.name ?? 'TBD';
  const h = g.home?.short_name ?? g.home?.name ?? 'TBD';
  return `${a} at ${h}`;
}

/** "East 1st Round · Game 5" -- every game of a series is labelled the same way. */
export function roundLabel(g: Game): string | null {
  const parts = [g.title, g.game_number ? `Game ${g.game_number}` : null].filter(Boolean);
  return parts.length ? parts.join(' · ') : null;
}

export const INTENT_LABEL: Record<Intent, string> = {
  live: 'Watching live',
  later: 'Watching later',
  skip: 'Not watching',
};

/** How a person's status reads to their friends. */
export function statusText(intent: Intent | null, finished: boolean): { text: string; tone: 'safe' | 'warn' | 'live' | 'muted' } {
  if (finished) return { text: 'Seen it · safe to text', tone: 'safe' };
  if (intent === 'skip') return { text: "Not watching · doesn't mind spoilers", tone: 'safe' };
  if (intent === 'live') return { text: 'Watching live', tone: 'live' };
  if (intent === 'later') return { text: "Watching later · don't spoil", tone: 'warn' };
  return { text: 'No status', tone: 'muted' };
}
