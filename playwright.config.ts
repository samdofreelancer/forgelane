import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './tests/e2e',
  fullyParallel: true,
  reporter: 'list',
  webServer: {
    command: '"%USERPROFILE%\\.bun\\bin\\bun.exe" run --filter @forgelane/web dev -- --port 5173',
    url: 'http://127.0.0.1:5173',
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
  },
  use: {
    baseURL: process.env.FORGE_LANE_BASE_URL ?? 'http://127.0.0.1:5173',
    trace: 'retain-on-failure',
  },
});
