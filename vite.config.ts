import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import path from 'path'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  build: {
    outDir: 'dist',
  },
  server: {
    host: '127.0.0.1', // Windows: без явного host Vite слушает только [::1], а браузер идёт по IPv4
    // dev-прокси: локальный фронт ходит в боевой API (VITE_API_BASE=/api);
    // на прод-сборку не влияет — там /api отдаёт nginx самого сервера
    proxy: {
      '/api': { target: 'https://airoom-app.ru', changeOrigin: true },
    },
  },
})
