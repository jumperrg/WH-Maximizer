import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // the firmware default config (../data/config.json) is imported by the UI
  server: { fs: { allow: ['..'] } },
});
