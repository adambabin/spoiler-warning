import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// GitHub Pages serves the site from /<repo>/.
export default defineConfig({
  base: process.env.VITE_BASE ?? '/spoiler-warning/',
  plugins: [react()],
  test: { include: ['tests/**/*.test.{ts,tsx}'] },
});
