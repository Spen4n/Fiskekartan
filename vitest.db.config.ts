import { defineConfig } from 'vitest/config'

// Database tests against the LOCAL Supabase stack (`npm run db:start` first).
// Kept separate from the default frontend test run so `npm test` works without Docker.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['supabase/tests/property/**/*.test.ts'],
    testTimeout: 60_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
})