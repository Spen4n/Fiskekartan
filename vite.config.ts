import { glob } from 'node:fs/promises'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

// https://vite.dev/config/
export default defineConfig({
  define: { __FISKEKARTAN_MENU_REVIEW__: false },
  plugins: [
    react(),
    {
      name: 'keep-editorial-handoffs-private',
      async configResolved(config) {
        if (!config.publicDir) return
        // Vite copies public/ verbatim. Catch either supplied handoff or the
        // prepared review catalogue if unpacked there by mistake.
        const markers = [
          '**/delivery-lock.json', '**/art_och_bildmanifest_100.csv',
          '**/Fiskekartan-100-privat-katalog.zip', '**/Fiskekartan_Agent_Gimp_100_*.zip',
        ]
        for await (const file of glob(markers, { cwd: config.publicDir })) {
          throw new Error('Move the private Fish Compendium handoff outside the project: ' + file)
        }
      },
    },
  ],
  // Local editorial sources include unpublished material. Keep Vite's existing deny list.
  server: {
    fs: { deny: [
      '.env', '.env.*', '*.{crt,pem,key,p12,pfx,cer,der}', '.npmrc', '.yarnrc.yml', '**/.git/**',
      '**/compendium/species/**', '**/compendium/artwork/**',
    ] },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
  },
})
