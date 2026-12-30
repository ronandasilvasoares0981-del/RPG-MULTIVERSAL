import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  // versão publicada (aparece no registro de erros)
  define: { __BUILD__: JSON.stringify((process.env.VERCEL_GIT_COMMIT_SHA || 'local').slice(0, 7)) },
  // mesmos navegadores de antes (celulares antigos continuam abrindo o site)
  build: { target: ['es2020', 'edge88', 'firefox78', 'chrome87', 'safari14'] },
  plugins: [
    react(),
    VitePWA({
      // 'prompt': a versão nova espera o usuário tocar em "Atualizar" (não recarrega no meio de uma edição)
      registerType: 'prompt',
      injectRegister: false,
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
        // o index.html NÃO fica no cache fixo: com internet vem sempre o da versão publicada
        // (evita a "tela branca" de um index antigo apontando para arquivos que não existem mais)
        globPatterns: ['**/*.{js,css,png,jpg,svg,webp}'],
        cleanupOutdatedCaches: true,
        globIgnores: ['atlas/**'], // 4,7 MB de mapas: só baixam quando alguém abre o Mapa
        runtimeCaching: [
          // páginas: sempre tenta a internet primeiro; sem internet, usa a última guardada
          { urlPattern: ({ request }) => request.mode === 'navigate', handler: 'NetworkFirst', options: { cacheName: 'pages', networkTimeoutSeconds: 4, expiration: { maxEntries: 5 } } },
          // dados do mapa: sempre pega a versão nova quando há internet (sem internet, usa a guardada)
          { urlPattern: ({ url }) => url.pathname === '/atlas/atlas.json', handler: 'NetworkFirst', options: { cacheName: 'atlas-data', networkTimeoutSeconds: 5 } },
          // imagens: guardadas; o "?v=" no endereço muda quando um mapa é trocado
          { urlPattern: ({ url }) => url.pathname.startsWith('/atlas/') && url.pathname !== '/atlas/atlas.json', handler: 'CacheFirst', options: { cacheName: 'atlas-img', expiration: { maxEntries: 40 } } }
        ],
        navigateFallback: null,
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024
      }
    })
  ]
})
