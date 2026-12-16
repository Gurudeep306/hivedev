import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// VITE_DEMO=1 builds the static demo (sample data, no server) with relative paths, for GitHub Pages.
const demo = process.env.VITE_DEMO === '1';
// Mermaid can load ELK (~450 KB gz) for an optional layout. Hive always draws with the default layout (dagre), so ELK
// is left out; a diagram that asks for it falls back to showing its source.
const noElk = {
  name: 'hive-no-elk', enforce: 'pre' as const,
  resolveId: (id: string, from?: string) => (/^\.\/elk-\w+\.mjs$/.test(id) && from?.includes('mermaid') ? '\0no-elk' : null),
  load: (id: string) => (id === '\0no-elk' ? 'export default {};' : null),
};
export default defineConfig({
  plugins: [react(), noElk],
  base: demo ? './' : '/',
  server: { port: 5173, proxy: { '/api': { target: 'http://localhost:4100', changeOrigin: false } } },
  // Fonts are never inlined as data: URLs, which the server's font-src 'self' policy blocks (KaTeX ships small ones).
  build: { target: 'es2022', sourcemap: !demo, outDir: demo ? 'dist-demo' : 'dist', assetsInlineLimit: (file: string) => (/\.(woff2?|ttf|otf)$/.test(file) ? false : undefined) },
});
