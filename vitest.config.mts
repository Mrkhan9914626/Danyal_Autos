import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    setupFiles: ['./vitest.setup.ts'],
    // Form tests type a character at a time through jsdom; a long form outruns
    // the 5s default once the workers are all busy.
    testTimeout: 20_000,
  },
});
