import path from 'path';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(() => {
  return {
    define: {
      // Placeholder required by @google/genai client when routing through our Vertex AI backend proxy
      'process.env.API_KEY': JSON.stringify('api-key-this-is-not-used-can-be-ignored!')
    },
    server: {
      proxy: {
        '/api-proxy': 'http://localhost:5000',
        '/api-quota': 'http://localhost:5000',
        '/api-auth': 'http://localhost:5000'
      }
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id: string) {
            if (id.includes('node_modules')) {
              if (id.includes('recharts') || id.includes('d3-')) return 'vendor-charts';
              if (id.includes('@google/genai')) return 'vendor-genai';
              if (id.includes('lucide-react')) return 'vendor-icons';
              if (id.includes('react')) return 'vendor-react';
            }
          }
        }
      }
    },
    plugins: [react()],
    resolve: {
      alias: {
        '@': path.resolve(import.meta.dirname, '.')
      }
    }
  };
});
