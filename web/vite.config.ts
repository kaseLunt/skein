/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  // Scenario and tile files are served straight from the repository's scenarios/ directory.
  publicDir: '../scenarios',
  worker: { format: 'es' },
  server: { port: 5190, strictPort: true },
  test: { include: ['src/**/*.test.ts'] },
});
