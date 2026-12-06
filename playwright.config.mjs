import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './e2e',
  timeout: 30000,
  fullyParallel: false,
  reporter: [['list']],
  use: {
    baseURL: 'http://127.0.0.1:8099',
    trace: 'retain-on-failure'
  },
  webServer: {
    command: 'python3 -m http.server 8099',
    url: 'http://127.0.0.1:8099/index.html',
    reuseExistingServer: true,
    timeout: 20000
  }
});
