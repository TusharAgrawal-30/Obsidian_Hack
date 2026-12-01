import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: 'web',
  plugins: [react()],
  server: { host: true, proxy: { '/api': 'http://localhost:8790' } },
  // No data: URLs: the CSP only allows fonts and scripts from this site.
  build: { outDir: 'dist', emptyOutDir: true, assetsInlineLimit: 0 },
});
