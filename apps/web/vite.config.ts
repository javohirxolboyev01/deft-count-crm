import react from '@vitejs/plugin-react';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';

// Har build'ning o'z ID'si: JS ichiga (__BUILD_ID__) va dist/version.json'ga yoziladi.
// Ochiq turgan tab deploy'dan keyin eski kodda qolmasligi uchun brauzer version.json'ni solishtiradi (lib/version.ts).
const BUILD_ID = process.env.RAILWAY_GIT_COMMIT_SHA || `${Date.now()}`;

const versionFile = (): Plugin => ({
  name: 'version-file',
  apply: 'build',
  generateBundle() {
    this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ id: BUILD_ID }) });
  },
});

// Dev: /api so'rovlari backendga proksi qilinadi (bir xil origin: refresh cookie va SSE muammosiz)
export default defineConfig({
  plugins: [react(), versionFile()],
  define: { __BUILD_ID__: JSON.stringify(BUILD_ID) },
  resolve: { alias: { '@': path.resolve(__dirname, 'src') } },
  server: {
    port: 5173,
    proxy: {
      '/api': { target: process.env.API_URL ?? 'http://localhost:8080', changeOrigin: false },
    },
  },
});
