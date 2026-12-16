import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'

/**
 * Lists this build's files in /offline-files.json, so the till can keep a full
 * copy of the app for when the internet is down (public/service-worker.js).
 */
function offlineFileList(): Plugin {
  return {
    name: 'offline-file-list',
    apply: 'build',
    generateBundle(_options, bundle) {
      const entry = Object.values(bundle).find((f) => f.type === 'chunk' && f.isEntry)?.fileName
      const files = Object.keys(bundle).filter((f) => /^assets\/.+\.(js|css)$/.test(f))
      this.emitFile({ type: 'asset', fileName: 'offline-files.json', source: JSON.stringify({ entry, files }) })
    },
  }
}

export default defineConfig({
  plugins: [react(), offlineFileList()],
  server: {
    host: true,
    port: 5174,
    strictPort: true,
    allowedHosts: true,
    // Pre-transform critical entry files at server startup so browser requests load instantly
    warmup: {
      clientFiles: [
        './src/main.tsx',
        './src/App.tsx',
        './src/pages/HomePage.tsx',
        './src/components/Layout.tsx',
        './src/components/Hero.tsx',
      ],
    },
  },
  optimizeDeps: {
    // Explicitly prebundle major dependencies upfront so Vite never stalls mid-request
    include: [
      'react',
      'react-dom',
      'react-router-dom',
      'framer-motion',
    ],
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks: {
          vendor: ['react', 'react-dom', 'react-router-dom'],
          motion: ['framer-motion'],
          supabase: ['@supabase/supabase-js'],
        },
      },
    },
  },
})

