import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

// npm run build        → carpeta dist/ para publicar (GitHub Pages u otro hosting)
// npm run build:single → un único index.html con todo dentro (para abrirlo sin servidor)
export default defineConfig(({ mode }) => ({
  base: './', // rutas relativas: funciona en https://usuario.github.io/nombre-repo/ y en un dominio propio
  plugins: [react(), ...(mode === 'single' ? [viteSingleFile()] : [])],
  build: { assetsInlineLimit: mode === 'single' ? 100000000 : 4096, chunkSizeWarningLimit: 2000 },
}));
