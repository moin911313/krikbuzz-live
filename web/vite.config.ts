import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

const projectRoot = fileURLToPath(new URL('..', import.meta.url));

// While developing, the website is on 5173 and the server on 4000.
// Vite forwards /api and /ws to the server, so the browser sees one address,
// the same as on the live site.
export default defineConfig(({ mode }) => {
  const { API_PORT = '4000' } = loadEnv(mode, projectRoot, 'API_PORT');
  return {
    plugins: [react()],
    server: {
      port: 5173,
      strictPort: true,
      proxy: {
        '/api': `http://127.0.0.1:${API_PORT}`,
        '/ws': { target: `ws://127.0.0.1:${API_PORT}`, ws: true },
      },
    },
  };
});
