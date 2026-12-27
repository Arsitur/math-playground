import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: 'tests/e2e',
  globalSetup: './tests/e2e/warm.ts',
  // some open the app three times, which takes a while when ten others do the same
  timeout: 60_000,
  fullyParallel: true,
  workers: 4,
  reporter: [['list']],
  use: { baseURL: 'http://localhost:5182', viewport: { width: 1440, height: 900 } },
  projects: [
    {
      name: 'chromium',
      testIgnore: /webkit-smoke\.spec\.ts/,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } }
    },
    {
      name: 'webkit-smoke',
      testMatch: /webkit-smoke\.spec\.ts/,
      use: { ...devices['Desktop Safari'], viewport: { width: 1280, height: 820 } }
    }
  ],
  webServer: {
    command: 'npx vite --port 5182 --strictPort',
    url: 'http://localhost:5182',
    reuseExistingServer: true
  }
});
