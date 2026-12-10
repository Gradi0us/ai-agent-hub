import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';

// VS Code webview: strip `crossorigin` (webview resource origin) — keeps <script src> tags only, no inline scripts.
const stripCrossorigin = (): Plugin => ({
  name: 'strip-crossorigin',
  transformIndexHtml: { order: 'post', handler: (html) => html.replace(/ crossorigin/g, '') },
});

export default defineConfig({
  base: './',
  plugins: [react(), stripCrossorigin()],
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    emptyOutDir: true,
    cssCodeSplit: false,
    modulePreload: { polyfill: false },
    assetsInlineLimit: 0,
    rollupOptions: { output: { inlineDynamicImports: true, entryFileNames: 'assets/index.js', assetFileNames: 'assets/[name][extname]' } },
  },
});
