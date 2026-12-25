import { chromium, type FullConfig } from '@playwright/test';

/**
 * Opens the app once before all tests. The server works out each file when somebody asks for it for
 * the first time, and with many pages that ask at once the first tests would wait for too long.
 */
export default async function warm({ projects }: FullConfig): Promise<void> {
  const browser = await chromium.launch();
  const page = await browser.newPage({ baseURL: projects[0].use.baseURL });
  await page.goto('/');
  await page.waitForFunction(() => window.playground?.board.loaded);
  await browser.close();
}
