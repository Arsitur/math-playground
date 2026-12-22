import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 30_000,
  fullyParallel: true,
  workers: 4,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:5182', viewport: { width: 1440, height: 900 } },
  webServer: {
    command: 'npx vite --port 5182 --strictPort',
    url: 'http://localhost:5182',
    reuseExistingServer: true
  }
});
