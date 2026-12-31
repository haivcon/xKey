import { defineConfig } from 'vite';
import tailwind from '@tailwindcss/vite';
export default defineConfig({
  root: 'companion',
  publicDir: false,
  base: '/companion/',
  plugins: [tailwind()],
  build: { outDir: 'dist', emptyOutDir: true },
});
