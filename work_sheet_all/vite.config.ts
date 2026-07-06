import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // Do not modifyâfile watching is disabled to prevent flickering during agent edits.
      hmr: process.env.DISABLE_HMR !== 'true',
      // Disable file watching when DISABLE_HMR is true to save CPU during agent edits.
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
    build: {
      rollupOptions: {
        input: {
          main: path.resolve(__dirname, 'index.html'),
          select: path.resolve(__dirname, 'select.html'),
          infographics: path.resolve(__dirname, 'infographics.html'),
          productcard: path.resolve(__dirname, 'productcard.html'),
          modelphoto: path.resolve(__dirname, 'modelphoto.html'),
          'gpt-description': path.resolve(__dirname, 'gpt-description.html'),
          'video-animation': path.resolve(__dirname, 'video-animation.html'),
          'white-bg': path.resolve(__dirname, 'white-bg.html'),
          generation: path.resolve(__dirname, 'generation.html'),
          'photo-effects': path.resolve(__dirname, 'photo-effects.html'),
          'trends-analysis': path.resolve(__dirname, 'trends-analysis.html'),
          'logo-creation': path.resolve(__dirname, 'logo-creation.html'),
        },
      },
    },
  };
});
