import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'unit',
          include: [
            'apps/**/*.test.ts',
            'apps/**/*.test.tsx',
            'packages/**/*.test.ts',
            'packages/**/*.test.tsx',
            'tests/**/*.test.ts',
          ],
          exclude: ['tests/integration/**', '**/node_modules/**'],
        },
      },
    ],
  },
});
