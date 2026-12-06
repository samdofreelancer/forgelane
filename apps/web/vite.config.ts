import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
export default defineConfig({
  plugins: [react()],
  server: {
    allowedHosts: ['desktop-3ta52l8.tail881468.ts.net'],
    proxy: { '/api': 'http://localhost:3001', '/health': 'http://localhost:3001' },
  },
  build: { outDir: 'dist', emptyOutDir: true },
});
