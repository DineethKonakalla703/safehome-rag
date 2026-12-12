import { test, expect } from '@playwright/test';

test.describe('Verified Full-Stack SafeHome E2E (Isolated MongoDB + Express + React)', () => {
  test('Login screen renders SafeHome branding, demo pills, and Sign in form', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByText('SafeHome', { exact: true }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: /Sign in/i })).toBeVisible();
  });

  test('Main Admin authenticates against Express API, opens Dashboard, Tickets, Billing, and Knowledge RAG', async ({ page }) => {
    await page.goto('/login');
    await page.fill('#login-email', 'admin@safehome.com');
    await page.fill('#login-password', 'Demo@123');
    await page.getByRole('button', { name: /Sign in/i }).click();

    await page.waitForURL('**/main-admin/dashboard');
    await expect(page.locator('main')).toBeVisible();

    await page.goto('/tickets');
    await expect(page.getByText('Water leakage near main valve')).toBeVisible();

    await page.goto('/knowledge-support');
    await expect(page.getByText('Emergency Shutoff SOP')).toBeVisible();

    await page.goto('/billing');
    await expect(page.locator('main')).toBeVisible();
  });

  test('Resident authenticates, sees Resident Dashboard, and is blocked from Main Admin Audit Logs route', async ({ page }) => {
    await page.goto('/login');
    await page.fill('#login-email', 'resident1@safehome.com');
    await page.fill('#login-password', 'Demo@123');
    await page.getByRole('button', { name: /Sign in/i }).click();

    await page.waitForURL('**/resident/dashboard');
    await expect(page.locator('main')).toBeVisible();

    // Verify client route guard redirects RESIDENT away from /audit-logs
    await page.goto('/audit-logs');
    await expect(page).not.toHaveURL(/\/audit-logs$/);
  });
});
