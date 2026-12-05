import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
export default defineConfig({
  plugins: [react()],
  server: { proxy: { '/v1': 'http://localhost:8787', '/openapi.json': 'http://localhost:8787', '/mcp': 'http://localhost:8787' } },
  build: { chunkSizeWarningLimit: 4000 },
});
