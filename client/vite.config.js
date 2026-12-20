import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// În dezvoltare, cererile către /api merg la serverul Express (portul din server/.env, implicit 3000).
// Browserul vede o singură origine, deci nu e nevoie de CORS la dezvoltare.
const API_TARGET = process.env.API_TARGET ?? 'http://localhost:3000';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: { '/api': { target: API_TARGET, changeOrigin: true } },
  },
});
