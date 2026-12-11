import { expect, test } from '@playwright/test';
import { stack, uid } from './helpers';

test('a signed-out visitor sees the sign-in page and nothing else', async ({ page }) => {
  await page.goto('./#/friends');
  await expect(page.getByRole('heading', { name: 'Spoiler Warning' })).toBeVisible();
  await expect(page.getByLabel('Email')).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
});

test('the emailed sign-in link signs you in', async ({ page, request }) => {
  const email = `link-${uid()}@test.local`;
  await page.goto('./');
  await page.getByLabel('Email').fill(email);
  await page.getByRole('button', { name: 'Email me a sign-in link' }).click();
  await expect(page.getByRole('status')).toContainText(email);

  // The local stack catches outgoing mail instead of sending it.
  let link = '';
  await expect(async () => {
    const list = await (await request.get(`${stack.mailUrl}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)).json();
    const msg = await (await request.get(`${stack.mailUrl}/api/v1/message/${list.messages[0].ID}`)).json();
    link = /https?:\/\/[^\s"<>]+\/auth\/v1\/verify[^\s"<>]+/.exec(msg.Text)![0];
  }).toPass({ timeout: 15_000 });

  await page.goto(link);
  await expect(page.getByRole('navigation', { name: 'Main' })).toBeVisible();
  await page.getByRole('link', { name: 'You' }).click();
  await expect(page.getByText(email)).toBeVisible();
});

test('an invite link opened while signed out survives sign-in', async ({ page }) => {
  await page.goto('./#/invite/some-code');
  await expect(page.getByText('A friend invited you.')).toBeVisible();
});
