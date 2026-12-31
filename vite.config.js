import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
  ],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('framer-motion') || id.includes('lenis')) {
              return 'vendor-motion';
            }
            if (id.includes('react-router-dom') || id.includes('@remix-run')) {
              return 'vendor-router';
            }
            if (id.includes('react-hook-form') || id.includes('@hookform') || id.includes('zod')) {
              return 'vendor-forms';
            }
            if (id.includes('lucide-react')) {
              return 'vendor-icons';
            }
            if (id.includes('react') || id.includes('react-dom') || id.includes('scheduler')) {
              return 'vendor-react';
            }
            return 'vendor-core';
          }
        },
      },
    },
  },
  test: {
    include: ['src/**/*.test.{js,jsx}'], // server/ runs its own tests
    globals: true,
    environment: 'jsdom',
    setupFiles: './src/test/setup.js',
    env: { VITE_API_BASE_URL: '' }, // always the mock, whatever .env or the shell says
    testTimeout: 15000, // page tests can take over 5 seconds on slow computers
  },
})
