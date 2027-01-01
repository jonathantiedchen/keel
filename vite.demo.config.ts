// Keel for the website: the same screens and the same code, with its database in the visitor's browser. Output: site/demo (not in git).
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const file = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  root: 'web/demo',
  base: '/demo/',
  publicDir: '../public',
  plugins: [react()],
  resolve: { alias: [
    { find: /^(node:.+|@napi-rs\/keyring)$/, replacement: file('web/demo/node.ts') },
    { find: 'better-sqlite3-multiple-ciphers', replacement: file('web/demo/sqlite.ts') },
  ] },
  build: { outDir: '../../site/demo', emptyOutDir: true, target: 'es2023' },
});
