import { test, expect } from '@playwright/test';
import path from 'path';

const APP_URL = 'http://localhost:8080';
const GATE_PASSWORD = '1234567';
const TEST_IMAGE = '/tmp/testcard.jpg';

test.describe('Prospect Scrap smoke test', () => {
  test('gate unlocks, scanner renders, drop zone present, contacts view switches', async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => consoleErrors.push(`[pageerror] ${err.message}`));

    // 1. Gate loads
    await page.goto(APP_URL);
    await expect(page.getByRole('heading', { name: /prospect scrap/i })).toBeVisible();
    await expect(page.getByLabel(/password/i)).toBeVisible();

    // 2. Wrong password rejected
    await page.getByLabel(/password/i).fill('wrong');
    await page.getByRole('button', { name: /unlock/i }).click();
    await expect(page.getByText(/incorrect password/i)).toBeVisible();

    // 3. Correct password → unlocks
    await page.getByLabel(/password/i).fill(GATE_PASSWORD);
    await page.getByRole('button', { name: /unlock/i }).click();

    // 4. Scanner view loads — look for Lock button (replaced Sign Out) and drop zone text
    await expect(page.getByRole('button', { name: /lock/i })).toBeVisible({ timeout: 10_000 });
    await expect(page.getByText(/drop images or pdfs/i)).toBeVisible();
    await expect(page.getByText(/supports batch upload/i)).toBeVisible();

    // 5. Take Photo secondary button present
    await expect(page.getByRole('button', { name: /take photo/i })).toBeVisible();

    // 6. Switch to Contacts view and wait for load to finish
    await page.getByRole('button', { name: /contacts/i }).first().click();
    await expect(page.getByText(/loading contacts/i)).toBeHidden({ timeout: 15_000 });
    const hasEmpty = await page.getByText(/no contacts/i).isVisible().catch(() => false);
    const hasTable = await page.locator('table').isVisible().catch(() => false);
    expect(hasEmpty || hasTable).toBe(true);

    // 7. Back to scanner
    await page.getByRole('button', { name: /back to scanner/i }).click();
    await expect(page.getByText(/drop images or pdfs/i)).toBeVisible();

    // 8. Console should be clean (ignore React DevTools / sourcemap noise)
    const realErrors = consoleErrors.filter(
      (e) => !/devtools|sourcemap|download the react|vite/i.test(e)
    );
    if (realErrors.length) {
      console.log('Console errors:', realErrors);
    }
    expect(realErrors).toEqual([]);
  });

  test('upload image via file input → review screen shows image + fields', async ({ page }) => {
    test.setTimeout(90_000);

    await page.goto(APP_URL);
    await page.getByLabel(/password/i).fill(GATE_PASSWORD);
    await page.getByRole('button', { name: /unlock/i }).click();
    await expect(page.getByText(/drop images or pdfs/i)).toBeVisible({ timeout: 10_000 });

    // Trigger the hidden file input by clicking the drop zone
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.getByText(/drop images or pdfs/i).click();
    const fileChooser = await fileChooserPromise;
    await fileChooser.setFiles(TEST_IMAGE);

    // Preview + Extract Data appear after upload
    await expect(page.getByRole('button', { name: /extract data/i })).toBeVisible({
      timeout: 10_000,
    });
    await page.getByRole('button', { name: /extract data/i }).click();

    // Wait for OCR to complete and review screen to appear.
    await expect(page.getByRole('button', { name: /save contact/i })).toBeVisible({
      timeout: 75_000,
    });

    // Original image thumbnail should render
    const imgCount = await page.locator('img').count();
    expect(imgCount).toBeGreaterThan(0);

    // Full-name field should be present (even if empty, per our test image)
    await expect(page.getByLabel(/full name/i).first()).toBeVisible();
  });
});
