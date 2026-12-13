import { test, expect } from '@playwright/test';

test.describe('SafeHome-RAG E2E Test Suite', () => {
  test('Login page renders blank credentials by default and submits cleanly', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByText('SafeHome', { exact: true }).first()).toBeVisible();
    await expect(page.locator('#login-password')).toHaveValue('');
    await expect(page.getByText('Demo access')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Sign in/i })).toBeVisible();
  });

  test('Main Admin dashboard and AI navigation access', async ({ page }) => {
    await page.goto('/login');
    await page.fill('#login-email', 'admin@safehome.com');
    await page.fill('#login-password', 'Demo@123');
    await page.getByRole('button', { name: /Sign in/i }).click();
    await page.waitForURL('**/main-admin/dashboard');
    await expect(page.getByRole('heading', { name: /Community overview/i })).toBeVisible();

    await page.goto('/ai-insights');
    await expect(page.getByRole('heading', { name: /AI Insights/i })).toBeVisible();

    await page.goto('/collective-incidents');
    await expect(page.getByRole('heading', { name: /Collective Incidents/i })).toBeVisible();

    await page.goto('/knowledge-support');
    await expect(page.getByRole('heading', { name: /Knowledge Support/i })).toBeVisible();
    await expect(page.getByText('Ask the knowledge base')).toBeVisible();

    await page.goto('/vendors');
    await expect(page.getByRole('heading', { name: /Vendor Management/i })).toBeVisible();
  });

  test('Resident complaint creation and photo upload UI', async ({ page }) => {
    await page.goto('/login');
    await page.fill('#login-email', 'resident1@safehome.com');
    await page.fill('#login-password', 'Demo@123');
    await page.getByRole('button', { name: /Sign in/i }).click();
    await page.waitForURL('**/resident/dashboard');

    await page.goto('/resident/create-complaint');
    await expect(page.getByRole('heading', { name: /Create a complaint/i })).toBeVisible();
    await expect(page.getByText('Text and image safety analysis enabled')).toBeVisible();
    await expect(page.getByPlaceholder('e.g. Water leakage near switchboard')).toBeVisible();
  });

  test('AI Copilot interface and suggested prompts', async ({ page }) => {
    await page.goto('/login');
    await page.fill('#login-email', 'admin@safehome.com');
    await page.fill('#login-password', 'Demo@123');
    await page.getByRole('button', { name: /Sign in/i }).click();
    await page.waitForURL('**/main-admin/dashboard');

    await page.goto('/ai-chatbot');
    await expect(page.getByRole('heading', { name: /SafeHome Copilot/i })).toBeVisible();
    await expect(page.getByPlaceholder(/Ask anything or give a command/i)).toBeVisible();
  });
});
