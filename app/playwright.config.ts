import { defineConfig, devices } from '@playwright/test'

/** The built app in WebKit: the same engine as Safari on iPhone and the Mac shell. */
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  workers: 4,
  timeout: 25_000,
  reporter: 'line',
  use: { baseURL: 'http://localhost:4173/facet/', browserName: 'webkit', locale: 'ru-RU' },
  projects: [
    { name: 'mac', use: { viewport: { width: 1180, height: 780 } }, testIgnore: /phone/ },
    { name: 'phone', use: { ...devices['iPhone 13 Pro'], viewport: { width: 390, height: 844 } }, testIgnore: /mac/ },
  ],
  webServer: { command: 'npx vite preview --port 4173 --strictPort', url: 'http://localhost:4173/facet/', reuseExistingServer: true },
})
