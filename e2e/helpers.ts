import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { expect, type Browser, type Page } from '@playwright/test';
import type { Stack } from './stack';

export const stack: Stack = JSON.parse(process.env.E2E_STACK!);

/** Full-access client, standing in for the sync function. Local stack only (see stack.ts). */
export const admin: SupabaseClient = createClient(stack.url, stack.serviceKey, { auth: { persistSession: false } });

/** Unique per test, so runs never collide and the local database needs no cleanup. */
export const uid = () => Math.random().toString(36).slice(2, 10);

export type User = { id: string; name: string; email: string; password: string };

export async function newUser(name: string): Promise<User> {
  const email = `${name.toLowerCase()}-${uid()}@test.local`;
  const password = `pw-${uid()}${uid()}`;
  const { data, error } = await admin.auth.admin.createUser({
    email, password, email_confirm: true, user_metadata: { full_name: name },
  });
  if (error) throw error;
  return { id: data.user.id, name, email, password };
}

/** Opens the site already signed in as the user (their own browser, separate from anyone else's). */
export async function openAs(browser: Browser, user: User): Promise<Page> {
  // Sign in here, capture what supabase-js would keep in the browser, and hand it to the page.
  const saved: Record<string, string> = {};
  const client = createClient(stack.url, stack.anonKey, {
    auth: {
      autoRefreshToken: false,
      storage: {
        getItem: (k) => saved[k] ?? null,
        setItem: (k, v) => { saved[k] = v; },
        removeItem: (k) => { delete saved[k]; },
      },
    },
  });
  const { error } = await client.auth.signInWithPassword({ email: user.email, password: user.password });
  if (error) throw error;

  const context = await browser.newContext();
  // Keep the run self-contained: nothing but the local site and local backend is fetched.
  await context.route((url) => !['127.0.0.1', 'localhost'].includes(url.hostname), (route) => route.abort());
  await context.addInitScript((items) => {
    for (const [k, v] of Object.entries(items)) if (!localStorage.getItem(k)) localStorage.setItem(k, v);
  }, saved);
  const page = await context.newPage();
  await page.goto('./');
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  return page;
}

// ---------------------------------------------------------------- games

type GameOpts = {
  state?: 'scheduled' | 'live' | 'final';
  /** Hours from now. Without it, the game is at noon today so it shows on the Games page. */
  inHours?: number;
  event?: string;
  round?: number;
  title?: string;
};

/** Teams are identified by name, so the same name in two games is the same team. */
export const team = (name: string) => ({ id: `e2e:${name}`, league_id: 'nfl', name, short_name: name });

/** Today at 12:00 UTC; the browser runs in UTC too, so this is always "today" on screen. */
const noonToday = () => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12)).toISOString();
};

/** One sanitized game, shaped the way the sync function sends it to the database. */
export function game(id: string, home: string | null, away: string | null, o: GameOpts = {}) {
  return {
    id,
    league_id: 'nfl',
    ...(home ? { home: team(home) } : {}),
    ...(away ? { away: team(away) } : {}),
    starts_at: o.inHours === undefined ? noonToday() : new Date(Date.now() + o.inHours * 3_600_000).toISOString(),
    state: o.state ?? 'scheduled',
    ...(o.title ? { title: o.title } : {}),
    ...(o.event ? { event: { id: o.event, name: `Test Cup ${o.event}`, season: 2099 } } : {}),
    ...(o.round ? { round: o.round } : {}),
  };
}

export async function ingest(...games: object[]) {
  const { error } = await admin.rpc('ingest_games', { p: { games, windows: [] } });
  if (error) throw new Error(error.message);
}

export const card = (page: Page, gameId: string) => page.locator(`[data-game="${gameId}"]`);

/** Makes two users friends through the real invite link. */
export async function befriend(inviter: Page, invitee: Page, inviterName: string) {
  await inviter.goto('./#/friends');
  const link = inviter.getByLabel('Your invite link');
  await expect(link).toHaveValue(/#\/invite\/.+/);
  await invitee.goto(await link.inputValue());
  await invitee.getByRole('button', { name: `Add ${inviterName} as a friend` }).click();
  await expect(invitee.getByRole('heading', { name: inviterName })).toBeVisible();
}

/** Every games_feed response the page receives from now on, parsed. */
export function watchFeed(page: Page) {
  const seen: any[][] = [];
  page.on('response', async (res) => {
    if (res.url().includes('/rpc/games_feed') && res.ok()) seen.push(await res.json().catch(() => []));
  });
  return { all: () => seen.flat() };
}
