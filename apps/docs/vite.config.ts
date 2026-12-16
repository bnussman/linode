import react from '@vitejs/plugin-react';
import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { fumadocsMdx } from 'fumadocs-mdx/vite';

export default defineConfig({
  base: process.env.BASE_PATH,
  server: {
    port: 3000,
  },
  plugins: [
    fumadocsMdx(),
    tailwindcss(),
    tanstackStart({
      pages: [{ path: '/api/search' }],
      prerender: {
        enabled: true,
        crawlLinks: true,
        retryCount: 3,
        retryDelay: 10_000,
      },
    }),
    react(),
  ],
  resolve: {
    tsconfigPaths: true,
  },
});
