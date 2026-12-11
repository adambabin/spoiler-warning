import { expect, test } from '@playwright/test';

test('the live site loads and offers sign-in', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));

  await page.goto('./');
  await expect(page.getByRole('heading', { name: 'Spoiler Warning' })).toBeVisible();
  // If the build lost its backend settings, the site shows a "not connected" notice instead.
  await expect(page.getByLabel('Email')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Email me a sign-in link' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('the privacy page is published', async ({ page }) => {
  const res = await page.goto('./privacy.html');
  expect(res?.status()).toBe(200);
  await expect(page.getByRole('heading').first()).toBeVisible();
});
