import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: 'web',
  optimizeDeps: { entries: ['index.html'] }, // not demo/index.html: it imports the server, which Vite cannot prepare for the browser
  plugins: [react()],
  optimizeDeps: { entries: ['index.html'] }, // not web/demo, which is for the website and has its own config
  build: { outDir: '../dist', emptyOutDir: true },
});
