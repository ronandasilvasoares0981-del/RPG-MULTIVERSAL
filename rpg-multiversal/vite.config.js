import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['bg.jpg'],
      manifest: {
        name: 'RPG Multiversal',
        short_name: 'Multiversal',
        description: 'Fichas de RPG medieval com painel do mestre',
        theme_color: '#130d14',
        background_color: '#130d14',
        display: 'standalone',
        start_url: '/',
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }
        ]
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,png,jpg,svg,webp}'],
        globIgnores: ['atlas/**'], // 4,7 MB de mapas: só baixam quando alguém abre o Mapa
        runtimeCaching: [{ urlPattern: ({ url }) => url.pathname.startsWith('/atlas/'), handler: 'CacheFirst', options: { cacheName: 'atlas', expiration: { maxEntries: 30 } } }],
        navigateFallback: 'index.html',
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024
      }
    })
  ]
})
