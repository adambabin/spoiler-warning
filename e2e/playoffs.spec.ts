import { expect, test, type Page } from '@playwright/test';
import { befriend, card, game, ingest, newUser, openAs, uid, watchFeed } from './helpers';

// A small bracket: two first-round games already played, and a second-round game whose
// line-up gives away who won them. The second-round game must stay out of sight.
async function bracket() {
  const ev = `e2e-ev:${uid()}`;
  const t = (n: string) => `${n} ${ev}`;
  const ids = { w1: `${ev}:w1`, w2: `${ev}:w2`, next: `${ev}:d1` };
  await ingest(
    game(ids.w1, t('Bears'), t('Rams'), { state: 'final', inHours: -24, event: ev, round: 20, title: 'First Round' }),
    game(ids.w2, t('Bills'), t('Jags'), { state: 'final', inHours: -20, event: ev, round: 20, title: 'First Round' }),
    game(ids.next, t('Bears'), t('Bills'), { inHours: 6 * 24, event: ev, round: 30, title: 'Second Round' }),
  );
  return { ev, ids };
}

const eventPage = (page: Page, ev: string) => page.goto(`./#/event/${encodeURIComponent(ev)}`);

test('a later round stays hidden everywhere until you have seen the games that decide it', async ({ browser }) => {
  const { ev, ids } = await bracket();
  const page = await openAs(browser, await newUser('Ann'));
  const feed = watchFeed(page);

  await eventPage(page, ev);
  await expect(card(page, ids.w1)).toBeVisible();
  await expect(card(page, ids.w2)).toBeVisible();
  await expect(card(page, ids.next)).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Second Round' })).toHaveCount(0);

  // Not on a team's page either, where the next game would give the result away.
  await card(page, ids.w1).getByRole('link', { name: `Bears ${ev}` }).click();
  await expect(card(page, ids.w1)).toBeVisible();
  await expect(card(page, ids.next)).toHaveCount(0);

  // And the server never sent it.
  expect(feed.all().some((g) => g.id === ids.w1)).toBe(true);
  expect(feed.all().some((g) => g.id === ids.next)).toBe(false);

  // Seeing only one of the two deciding games is not enough.
  await eventPage(page, ev);
  await card(page, ids.w1).getByRole('button', { name: "I've seen it" }).click();
  await expect(card(page, ids.w1)).toContainText('Game over');
  await page.reload();
  await expect(card(page, ids.w1)).toBeVisible();
  await expect(card(page, ids.next)).toHaveCount(0);

  await card(page, ids.w2).getByRole('button', { name: "I've seen it" }).click();
  await expect(card(page, ids.next)).toBeVisible();
});

test('peeking ahead asks first, then shows the next round', async ({ browser }) => {
  const { ev, ids } = await bracket();
  const page = await openAs(browser, await newUser('Ann'));
  await eventPage(page, ev);
  await expect(card(page, ids.w1)).toBeVisible();
  await expect(card(page, ids.next)).toHaveCount(0);

  await page.getByRole('button', { name: 'Peek at the next round' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('This may show who advanced');
  await page.getByRole('button', { name: 'Keep it hidden' }).click();
  await expect(card(page, ids.next)).toHaveCount(0);

  await page.getByRole('button', { name: 'Peek at the next round' }).click();
  await page.getByRole('button', { name: 'Show the next round' }).click();
  await expect(card(page, ids.next)).toBeVisible();
  // Peeking shows the matchup, never how the earlier games stand.
  await expect(card(page, ids.w1)).not.toContainText('Game over');
});

test('a friend\'s status on a hidden game stays hidden too', async ({ browser }) => {
  const { ev, ids } = await bracket();
  const [ann, bob] = await Promise.all([newUser('Ann'), newUser('Bob')]);
  const [annPage, bobPage] = await Promise.all([openAs(browser, ann), openAs(browser, bob)]);
  await befriend(annPage, bobPage, 'Ann');

  // Ann has seen the first round and sets a status on the second-round game.
  await eventPage(annPage, ev);
  await card(annPage, ids.w1).getByRole('button', { name: "I've seen it" }).click();
  await card(annPage, ids.w2).getByRole('button', { name: "I've seen it" }).click();
  await card(annPage, ids.next).getByRole('button', { name: 'Later' }).click();
  await expect(card(annPage, ids.next).getByRole('button', { name: 'Later' })).toHaveAttribute('aria-pressed', 'true');

  // Bob has not: he sees Ann on the first round only.
  const feed = watchFeed(bobPage);
  await eventPage(bobPage, ev);
  await expect(card(bobPage, ids.w1)).toContainText('Seen it · safe to text');
  await expect(card(bobPage, ids.next)).toHaveCount(0);
  await bobPage.getByRole('link', { name: 'Friends' }).click();
  await expect(bobPage.locator('.friend', { hasText: 'Ann' })).toBeVisible();
  await expect(bobPage.locator('.friend', { hasText: 'Ann' })).not.toContainText(`Bills ${ev} at Bears ${ev}`);
  expect(feed.all().some((g) => g.id === ids.next)).toBe(false);
});
