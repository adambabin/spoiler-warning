import { describe, expect, it } from 'vitest';
import { addDays, dayKey, dayLabel, gameTime, matchup, parseDay, roundLabel, statusText } from '../src/lib/format';
import type { Game } from '../src/lib/types';

const base: Game = {
  id: 'g', league_id: 'nfl', event_id: null, event_name: null, title: null, starts_at: '2026-01-10T18:00:00Z',
  time_tbd: false, venue: null, broadcast: null, schedule_note: null, round: null, game_number: null,
  series_length: null, featured: false, home: null, away: null, intent: null, finished_at: null,
  auto_finished: false, state: null, starred: false, game_starred: false, friends: [],
};
const team = (name: string, short_name: string | null = null) => ({ id: name, name, short_name, abbrev: null, logo_url: null, color: null });

describe('days', () => {
  it('round-trips a day through the address bar', () => {
    const d = new Date(2026, 0, 5);
    expect(dayKey(d)).toBe('2026-01-05');
    expect(dayKey(parseDay('2026-01-05'))).toBe('2026-01-05');
  });

  it('steps across month and year ends', () => {
    expect(dayKey(addDays(new Date(2025, 11, 31), 1))).toBe('2026-01-01');
    expect(dayKey(addDays(new Date(2026, 2, 1), -1))).toBe('2026-02-28');
  });

  it('names the days around today', () => {
    const today = new Date(2026, 0, 10, 23, 30);
    expect(dayLabel(new Date(2026, 0, 10), today)).toBe('Today');
    expect(dayLabel(new Date(2026, 0, 9), today)).toBe('Yesterday');
    expect(dayLabel(new Date(2026, 0, 11), today)).toBe('Tomorrow');
    expect(dayLabel(new Date(2026, 0, 13), today)).not.toMatch(/Today|Yesterday|Tomorrow/);
  });
});

describe('game text', () => {
  it('says when a game is off or has no time yet', () => {
    expect(gameTime({ ...base, schedule_note: 'postponed' })).toBe('Postponed');
    expect(gameTime({ ...base, schedule_note: 'canceled' })).toBe('Canceled');
    expect(gameTime({ ...base, starts_at: null })).toBe('Date to be announced');
    expect(gameTime({ ...base, time_tbd: true })).toBe('Time TBD');
    expect(gameTime({ ...base, time_tbd: true }, true)).toMatch(/· time TBD$/);
  });

  it('names the matchup, and unknown teams as TBD', () => {
    expect(matchup({ ...base, home: team('Chicago Bears', 'Bears'), away: team('Detroit Lions') })).toBe('Detroit Lions at Bears');
    expect(matchup(base)).toBe('TBD at TBD');
  });

  it('labels every game of a series the same way', () => {
    expect(roundLabel({ ...base, title: 'East 1st Round', game_number: 5 })).toBe('East 1st Round · Game 5');
    expect(roundLabel({ ...base, title: 'Wild Card' })).toBe('Wild Card');
    expect(roundLabel(base)).toBeNull();
  });
});

describe("how a friend's status reads", () => {
  it('is only "safe" once they have seen the game or do not care', () => {
    expect(statusText('later', true).tone).toBe('safe');
    expect(statusText('skip', false).tone).toBe('safe');
    expect(statusText('later', false)).toEqual({ text: "Watching later · don't spoil", tone: 'warn' });
    expect(statusText('live', false).tone).toBe('live');
    expect(statusText(null, false).tone).toBe('muted');
  });
});
