import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    // Only the sources: `dist/` mirrors them after a build.
    include: ['src/**/*.test.ts'],
  },
})
