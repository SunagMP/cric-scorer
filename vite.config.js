import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// During `npm run dev`, serve the same /api/data function that Vercel runs in production.
const apiDev = () => ({
  name: 'crick-api-dev',
  configureServer(server) {
    server.middlewares.use('/api/data', async (req, res) => {
      try {
        const mod = await server.ssrLoadModule('/api/data.js');
        await mod.default(req, res);
      } catch (e) {
        res.statusCode = 500;
        res.end(JSON.stringify({ error: e.message }));
      }
    });
  },
});

// base './' lets the built app run from any static host or sub-folder.
export default defineConfig({
  base: './',
  plugins: [react(), apiDev()],
  server: { host: true, port: 5173 },
});
