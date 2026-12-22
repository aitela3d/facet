import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  base: '/facet/',
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      injectRegister: null,
      includeAssets: ['icon.svg', 'apple-touch-icon.png', 'boot.js'],
      manifest: {
        name: 'Facet', short_name: 'Facet', description: 'Speedcubing timer and trainer', lang: 'ru',
        display: 'standalone', orientation: 'portrait', start_url: '/facet/', scope: '/facet/',
        background_color: '#161618', theme_color: '#161618',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: { globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'], maximumFileSizeToCacheInBytes: 3_000_000, navigateFallback: '/facet/index.html', cleanupOutdatedCaches: true },
    }),
  ],
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['cubing'] },
  build: {
    target: 'safari17', modulePreload: false, chunkSizeWarningLimit: 1500,
    // The scramble worker shares files with the page. Those files must hold nothing that needs a page (React, styles),
    // so the library and the small loading helper get files of their own.
    rolldownOptions: { output: { codeSplitting: { groups: [
      { name: 'loader', test: /preload-helper/, priority: 3 },
      { name: 'cubing', test: /cubing[\\/]dist[\\/]lib[\\/]cubing[\\/]chunks[\\/]chunk-/, priority: 2 },
    ] } } },
  },
  server: { port: 5173, fs: { allow: ['..'] } },
  test: { include: ['tests/**/*.test.{ts,tsx}'] },
} as Parameters<typeof defineConfig>[0])
