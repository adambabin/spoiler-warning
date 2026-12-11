import { expect, test } from '@playwright/test';
import { card, game, ingest, newUser, openAs, uid, watchFeed } from './helpers';

// What the site says about a game's progress. None of these may appear for a game you still plan to watch.
const STATE_WORDS = /Game over|In progress|Not started|Not played/;

test('a finished game says nothing until you mark it seen', async ({ browser }) => {
  const id = `e2e:${uid()}`;
  await ingest(game(id, `Otters ${id}`, `Herons ${id}`, { state: 'final' }));
  const page = await openAs(browser, await newUser('Ann'));
  const feed = watchFeed(page);
  await page.reload();
  const c = card(page, id);

  await expect(c).toContainText(`Herons ${id}`);
  await expect(c).not.toContainText(STATE_WORDS);

  await c.getByRole('button', { name: 'Later' }).click();
  await expect(c.getByRole('button', { name: 'Later' })).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(c.getByRole('button', { name: 'Later' })).toHaveAttribute('aria-pressed', 'true');
  await expect(c).not.toContainText(STATE_WORDS);

  // Nothing the server sent so far may carry the game's state, shown or not.
  const before = feed.all().filter((g) => g.id === id);
  expect(before.length).toBeGreaterThan(0);
  for (const g of before) expect(g.state).toBeNull();

  await c.getByRole('button', { name: "I've seen it" }).click();
  await expect(c).toContainText('Game over');
  await expect(c).toContainText('safe to text you');

  // Undo: the state goes back into hiding.
  await c.getByRole('button', { name: 'Seen it' }).click();
  await expect(c).not.toContainText(STATE_WORDS);
});

test('"Not watching" shows where a game stands; switching back hides it again', async ({ browser }) => {
  const id = `e2e:${uid()}`;
  await ingest(game(id, `Otters ${id}`, `Herons ${id}`, { state: 'live' }));
  const page = await openAs(browser, await newUser('Ann'));
  const c = card(page, id);

  await expect(c).not.toContainText(STATE_WORDS);
  await c.getByRole('button', { name: 'Not watching' }).click();
  await expect(c).toContainText('In progress');
  await c.getByRole('button', { name: 'Live', exact: true }).click();
  await expect(c).not.toContainText(STATE_WORDS);
});

test('a game you were watching live is marked seen when it ends, and can be undone', async ({ browser }) => {
  const id = `e2e:${uid()}`;
  const g = game(id, `Otters ${id}`, `Herons ${id}`, { state: 'live' });
  await ingest(g);
  const page = await openAs(browser, await newUser('Ann'));
  const c = card(page, id);
  await c.getByRole('button', { name: 'Live', exact: true }).click();
  await expect(c.getByRole('button', { name: 'Live', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.reload();
  await expect(c.getByRole('button', { name: 'Live', exact: true })).toHaveAttribute('aria-pressed', 'true');

  await ingest({ ...g, state: 'final' });
  await page.reload();
  await expect(c).toContainText('Marked seen when the game ended');

  await c.getByRole('button', { name: 'Seen it' }).click();
  await expect(c).not.toContainText(STATE_WORDS);
});
