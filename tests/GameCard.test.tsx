// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { Game } from '../src/lib/types';

const setStatus = vi.fn();
const toggleStar = vi.fn();
vi.mock('../src/lib/api', () => ({
  useSetStatus: () => ({ mutate: setStatus }),
  useToggleStar: () => ({ mutate: toggleStar }),
}));
vi.mock('../src/lib/session', () => ({ useUserId: () => 'me' }));

const { default: GameCard } = await import('../src/components/GameCard');

const team = (name: string) => ({ id: name, name, short_name: name, abbrev: null, logo_url: null, color: null });
const base: Game = {
  id: 'g1', league_id: 'nfl', event_id: null, event_name: null, title: null, starts_at: '2026-01-10T18:00:00Z',
  time_tbd: false, venue: null, broadcast: null, schedule_note: null, round: null, game_number: null,
  series_length: null, featured: false, home: team('Bears'), away: team('Lions'), intent: null, finished_at: null,
  auto_finished: false, state: null, starred: false, game_starred: false, friends: [],
};
const show = (g: Partial<Game>) => render(<MemoryRouter><GameCard game={{ ...base, ...g }} /></MemoryRouter>);
const STATE_WORDS = /Game over|In progress|Not started|Not played/;

afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('GameCard', () => {
  it('says nothing about how a game stands unless the feed says so', () => {
    const { container } = show({ intent: 'later' });
    expect(container.textContent).not.toMatch(STATE_WORDS);
  });

  it('shows the state the feed provides, in words only', () => {
    expect(show({ finished_at: '2026-01-10T22:00:00Z', state: 'final' }).container.textContent).toContain('Game over');
    cleanup();
    expect(show({ intent: 'skip', state: 'live' }).container.textContent).toContain('In progress');
  });

  it('shows an undecided slot as "To be decided"', () => {
    show({ home: null });
    expect(screen.getByText('To be decided')).toBeTruthy();
  });

  it('picking a status sends it; picking it again clears it', () => {
    const { rerender } = show({});
    fireEvent.click(screen.getByRole('button', { name: 'Later' }));
    expect(setStatus).toHaveBeenLastCalledWith(expect.objectContaining({ intent: 'later' }));
    rerender(<MemoryRouter><GameCard game={{ ...base, intent: 'later' }} /></MemoryRouter>);
    fireEvent.click(screen.getByRole('button', { name: 'Later' }));
    expect(setStatus).toHaveBeenLastCalledWith(expect.objectContaining({ intent: null }));
  });

  it('"I\'ve seen it" marks the game finished, and "Seen it" undoes that', () => {
    show({});
    fireEvent.click(screen.getByRole('button', { name: "I've seen it" }));
    expect(setStatus).toHaveBeenLastCalledWith(expect.objectContaining({ finished: true }));
    cleanup();
    show({ finished_at: '2026-01-10T22:00:00Z' });
    fireEvent.click(screen.getByRole('button', { name: 'Seen it' }));
    expect(setStatus).toHaveBeenLastCalledWith(expect.objectContaining({ finished: false }));
  });

  it("lists friends' statuses", () => {
    show({ friends: [{ user_id: 'b', name: 'Bob', intent: 'later', finished: false }] });
    expect(screen.getByText('Bob')).toBeTruthy();
    expect(screen.getByText("Watching later · don't spoil")).toBeTruthy();
  });
});
