import { defineConfig, loadEnv } from 'vite'
import vue from '@vitejs/plugin-vue'

// The app is always reached at /event/{uuid}, never at /. Dev + preview need
// the SPA fallback to serve index.html for that path (see README for nginx).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  return {
    plugins: [vue()],
    server: {
      host: true,
      port: 5180,
      // Dev only: talk to the backend through the same origin so there is no
      // CORS story to get wrong locally. Production uses VITE_API_BASE, or a
      // reverse proxy that fronts both.
      proxy: {
        '/api': { target: env.DEV_API_TARGET || 'http://localhost:8001', changeOrigin: true },
      },
    },
  }
})
