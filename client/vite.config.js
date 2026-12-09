import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const backend = env.VITE_DEV_BACKEND || 'http://localhost:3001';
  return {
    plugins: [react()],
    server: {
      host: true, // reachable from other devices / tunnels
      port: 5173,
      allowedHosts: true, // allow Cloudflare tunnel hostnames (they change every run)
      proxy: {
        '/socket.io': { target: backend, ws: true, changeOrigin: true },
        '/api': { target: backend, changeOrigin: true },
      },
    },
    preview: { host: true, port: 4173, allowedHosts: true },
  };
});
