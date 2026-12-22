import { fileURLToPath } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { VitePWA } from 'vite-plugin-pwa';
import { defineConfig } from 'vitest/config';

const stub = fileURLToPath(new URL('./src/stub.ts', import.meta.url));

export default defineConfig({
  // Relative, so that it works in any folder of any site.
  base: './',
  resolve: { alias: { html2canvas: stub, dompurify: stub, canvg: stub } },
  plugins: [
    svelte(),
    VitePWA({
      // Never reload by itself: someone may be in the middle of downloading cards.
      registerType: 'prompt',
      includeAssets: ['icon.svg'],
      manifest: {
        name: 'Open-O',
        short_name: 'Open-O',
        description: 'Run an orienteering event: download SI cards, print splits and publish results',
        theme_color: '#86198f',
        background_color: '#ffffff',
        display: 'standalone',
        start_url: '.',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
      },
    }),
  ],
  test: { include: ['tests/*.test.ts'] },
});
