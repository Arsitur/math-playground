import { expect, test, type Page } from '@playwright/test';

const CSP_ERROR_PATTERN =
  /content[\s-]+security[\s-]+policy|violates the following.*directive|refused to (?:execute|load|eval|connect)/i;

const HOSTILE_SVG =
  '<svg onload="window.__xss=1"><foreignObject><script>window.__xss=2</script></foreignObject><rect width="20" height="20"/></svg>';

function trackErrors(page: Page): { pageErrors: string[]; cspErrors: string[] } {
  const pageErrors: string[] = [];
  const cspErrors: string[] = [];

  page.on('pageerror', (error) => {
    pageErrors.push(error.message);
  });
  page.on('console', (message) => {
    if (message.type() !== 'error' && message.type() !== 'warning') return;
    const text = message.text();
    if (CSP_ERROR_PATTERN.test(text)) cspErrors.push(text);
  });

  return { pageErrors, cspErrors };
}

async function openBoard(page: Page): Promise<void> {
  await page.goto('/');
  await page.waitForFunction(() => window.playground?.board.loaded);
}

test('boots cleanly without page errors or CSP violations', async ({ page }) => {
  const { pageErrors, cspErrors } = trackErrors(page);

  await openBoard(page);
  await expect(page.getByRole('application', { name: 'Board' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Tools' })).toBeVisible();

  expect(pageErrors).toEqual([]);
  expect(cspErrors).toEqual([]);
});

test('creates a math note and evaluates 2+3 to 5', async ({ page }) => {
  const { pageErrors, cspErrors } = trackErrors(page);

  await openBoard(page);
  await page.keyboard.press('m');
  await page.mouse.click(400, 300);
  await page.keyboard.type('2+3');
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');

  const note = page.locator('[data-type="note"]').first();
  await expect(note).toBeVisible();
  await expect(note).toContainText('5');

  expect(pageErrors).toEqual([]);
  expect(cspErrors).toEqual([]);
});

test('sanitizes a hostile SVG paste without executing scripts', async ({ page }) => {
  const { pageErrors, cspErrors } = trackErrors(page);

  await openBoard(page);
  await page.mouse.move(500, 350);
  await page.evaluate((svg) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', svg);
    const event = new ClipboardEvent('paste', {
      clipboardData,
      bubbles: true,
      cancelable: true
    });
    document.body.dispatchEvent(event);
  }, HOSTILE_SVG);

  const image = page.locator('[data-type="image"]').first();
  await expect(image).toBeVisible();

  // Give any deferred SVG onload/script payload a chance to fire before asserting.
  await page.waitForTimeout(100);
  const xssValue = await page.evaluate(() => (window as { __xss?: unknown }).__xss);
  expect(xssValue).toBeUndefined();

  expect(pageErrors).toEqual([]);
  expect(cspErrors).toEqual([]);
});
