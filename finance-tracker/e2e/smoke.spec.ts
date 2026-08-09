import { test, expect } from '@playwright/test';

test('App renders successfully and displays the Thogai AI brand', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveTitle(/Thogai/i);
  const brand = page.locator('.nav-brand');
  await expect(brand).toBeVisible();
  await expect(brand).toContainText(/Thogai/i);
});
