import { expect, test } from '@playwright/test';
import { befriend, card, game, ingest, newUser, openAs, uid } from './helpers';

test('friends connect by invite link and see each other\'s status change live', async ({ browser }) => {
  const id = `e2e:${uid()}`;
  await ingest(game(id, `Otters ${id}`, `Herons ${id}`, { state: 'final' }));
  const [ann, bob, cat] = await Promise.all([newUser('Ann'), newUser('Bob'), newUser('Cat')]);
  const [annPage, bobPage, catPage] = await Promise.all([openAs(browser, ann), openAs(browser, bob), openAs(browser, cat)]);

  await befriend(annPage, bobPage, 'Ann');
  await annPage.goto('./');
  await bobPage.goto('./');
  await catPage.goto('./');

  await card(annPage, id).getByRole('button', { name: 'Later' }).click();
  // No reload on Bob's side: this arrives through the live connection.
  await expect(card(bobPage, id)).toContainText("Watching later · don't spoil", { timeout: 20_000 });
  await expect(card(bobPage, id)).toContainText('Ann');

  await card(annPage, id).getByRole('button', { name: "I've seen it" }).click();
  await expect(card(bobPage, id)).toContainText('Seen it · safe to text', { timeout: 20_000 });
  // Ann finishing tells Bob nothing about the game itself.
  await expect(card(bobPage, id)).not.toContainText('Game over');

  // Someone who is not Ann's friend sees none of it.
  await catPage.reload();
  await expect(card(catPage, id)).toContainText(`Herons ${id}`);
  await expect(card(catPage, id)).not.toContainText('Ann');

  // The Friends page lists the same status.
  await bobPage.getByRole('link', { name: 'Friends' }).click();
  await expect(bobPage.locator('.friend', { hasText: 'Ann' })).toContainText('Seen it · safe to text');
});

test('starring a game alerts you when a friend has seen it', async ({ browser }) => {
  const id = `e2e:${uid()}`;
  await ingest(game(id, `Otters ${id}`, `Herons ${id}`, { state: 'final' }));
  const [ann, bob] = await Promise.all([newUser('Ann'), newUser('Bob')]);
  const [annPage, bobPage] = await Promise.all([openAs(browser, ann), openAs(browser, bob)]);
  await befriend(annPage, bobPage, 'Ann');
  await annPage.goto('./');
  await bobPage.goto('./');

  await card(bobPage, id).getByRole('button', { name: 'Star this game' }).click();
  await expect(card(bobPage, id).getByRole('button', { name: 'Unstar this game' })).toBeVisible();
  await bobPage.reload();
  await expect(card(bobPage, id).getByRole('button', { name: 'Unstar this game' })).toBeVisible();

  await card(annPage, id).getByRole('button', { name: "I've seen it" }).click();
  await expect(bobPage.getByRole('link', { name: 'Alerts, 1 new' })).toBeVisible({ timeout: 20_000 });
  await bobPage.getByRole('link', { name: 'Alerts, 1 new' }).click();
  await expect(bobPage.getByRole('listitem').filter({ hasText: 'Ann' })).toContainText(`Herons ${id} at Otters ${id}`);
});

test('removing a friend hides your statuses from them', async ({ browser }) => {
  const id = `e2e:${uid()}`;
  await ingest(game(id, `Otters ${id}`, `Herons ${id}`));
  const [ann, bob] = await Promise.all([newUser('Ann'), newUser('Bob')]);
  const [annPage, bobPage] = await Promise.all([openAs(browser, ann), openAs(browser, bob)]);
  await befriend(annPage, bobPage, 'Ann');
  await annPage.goto('./');
  await card(annPage, id).getByRole('button', { name: 'Later' }).click();
  await bobPage.goto('./');
  await expect(card(bobPage, id)).toContainText('Ann');

  await annPage.getByRole('link', { name: 'Friends' }).click();
  await annPage.getByRole('button', { name: 'Remove' }).click();
  await annPage.getByRole('button', { name: 'Remove' }).click();
  await expect(annPage.getByText('No friends yet.')).toBeVisible();

  await bobPage.reload();
  await expect(card(bobPage, id)).toContainText(`Herons ${id}`);
  await expect(card(bobPage, id)).not.toContainText('Ann');
});
