import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// VITE_DEMO=1 builds the static demo (sample data, no server) with relative paths, for GitHub Pages.
const demo = process.env.VITE_DEMO === '1';
export default defineConfig({
  plugins: [react()],
  base: demo ? './' : '/',
  server: { port: 5173, proxy: { '/api': { target: 'http://localhost:4100', changeOrigin: false } } },
  build: { target: 'es2022', sourcemap: !demo, outDir: demo ? 'dist-demo' : 'dist' },
});
