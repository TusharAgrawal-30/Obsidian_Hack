import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const api = 'http://localhost:8787';

export default defineConfig({
  root: 'web',
  plugins: [react()],
  server: { proxy: { '/api': api, '/media': api } },
  build: { outDir: 'dist', emptyOutDir: true },
});
