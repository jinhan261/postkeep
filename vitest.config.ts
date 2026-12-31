import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Exports use the reader's time zone; pin one so that tests give the same result everywhere.
process.env.TZ = 'Asia/Shanghai';

export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('.', import.meta.url)) } }, // as WXT does
  test: { environment: 'node', include: ['**/*.test.ts'] },
});
