import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { ICON_BG } from './pwa-assets.config.js'

const base = process.env.VITE_BASE_PATH || '/'
// Images stay in the original IAD repo and are loaded from its Pages site.
const imageBase = (process.env.VITE_IMAGE_BASE_URL || 'https://tcouch.github.io/IAD').replace(/\/$/, '')
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [
    react(),
    VitePWA({
      // The app shows an "Update available" prompt (see src/components/DbStatus.jsx)
      // rather than swapping versions under the user.
      registerType: 'prompt',
      injectRegister: false, // registered via the useRegisterSW hook
      // Icons (pwa-*.png, maskable, apple-touch, favicon.ico) are generated
      // from public/icon.svg (see pwa-assets.config.js); their <link> tags are
      // injected into index.html and they're added to the manifest.
      pwaAssets: { config: true, overrideManifestIcons: true },
      // start_url and scope default to the Vite base, so the same build works
      // at /, /IAD/ or /<repo>/.
      manifest: {
        name: 'Italian Academies Database',
        short_name: 'IAD',
        description: 'Italian academies of the Renaissance and early modern period, their members and works. Works offline.',
        lang: 'en',
        display: 'standalone',
        theme_color: '#ffffff', // matches the white header bar
        background_color: ICON_BG, // splash screen behind the icon
      },
      workbox: {
        // App shell, the SQLite WASM binary and the database are precached,
        // so every page and search works offline after the first visit.
        globPatterns: ['**/*.{js,css,html,wasm,svg,png,ico,webmanifest}', 'db/*.{gz,json}'],
        // sqlite3-worker1 / opfs-async-proxy are emitted by the package but unused
        // here (we run our own worker and keep the DB in memory, not OPFS), so
        // don't precache them.
        globIgnores: ['images/**', 'assets/sqlite3-worker1-*.js', 'assets/sqlite3-opfs-async-proxy-*.js'],
        maximumFileSizeToCacheInBytes: 10 * 1024 * 1024,
        // Hashed filenames are already unique per version, so fetch them
        // without Workbox's cache-busting query. On a first visit the precache
        // can then reuse the copy the page just downloaded from the HTTP cache.
        dontCacheBustURLsMatching: /^(assets\/|db\/iad-[0-9a-f]{8}\.db\.gz$)/,
        // Deep links (e.g. /IAD/people/022-…) load the SPA shell offline.
        navigateFallback: 'index.html',
        cleanupOutdatedCaches: true,
        // Take control of the page on first install, so images viewed during
        // the first visit are cached too. Updates still wait for the prompt
        // (no skipWaiting until the user clicks reload).
        clientsClaim: true,
        // ~650 MB of images on the original IAD site: cache each one when it's
        // first viewed, not up front.
        runtimeCaching: [
          {
            // A RegExp, not a function: functions are serialised into sw.js,
            // where config variables don't exist. Anchored with ^ because
            // Workbox requires cross-origin regexes to match from the start.
            urlPattern: new RegExp(`^${escapeRe(imageBase)}/images/[^/]+$`),
            handler: 'CacheFirst',
            options: {
              cacheName: 'iad-images',
              expiration: { maxEntries: 1500 },
              // Only CORS (non-opaque) responses: opaque ones are padded to ~7 MB
              // each in Chrome's quota accounting.
              cacheableResponse: { statuses: [200] },
            },
          },
        ],
      },
    }),
  ],
  define: {
    __BASE_PATH__: JSON.stringify(base),
    __IMAGE_BASE_URL__: JSON.stringify(imageBase)
  },
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    rollupOptions: {
      input: {
        main: 'index.html'
      }
    }
  },
  worker: {
    format: 'es'
  },
  optimizeDeps: {
    // Ships its own .wasm next to the module; pre-bundling breaks that lookup.
    exclude: ['@sqlite.org/sqlite-wasm']
  },
  server: {
    port: 3000
  },
  // Get base path from env
  base
})
