import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { gzipSync } from 'node:zlib';
import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { viteSingleFile } from 'vite-plugin-singlefile';

/** the build is embedded in the firmware (board_build.embed_files in platformio.ini), served by src/web_ui.cpp */
const OUT_FILE = resolve(__dirname, '../data/index.html.gz');

/** writes the single-file index.html gzipped to OUT_FILE (less flash, faster over Wi-Fi: the board sends it as-is)
 *  and drops it from the bundle, so nothing else is written */
function gzipToFirmware(): Plugin {
  return {
    name: 'gzip-to-firmware',
    apply: 'build',
    enforce: 'post', // after vite-plugin-singlefile has inlined the JS / CSS
    generateBundle(_, bundle) {
      const files = Object.keys(bundle);
      if (files.length !== 1 || files[0] !== 'index.html')
        this.error(`expected only index.html after inlining, got: ${files.join(', ')}`);
      const asset = bundle['index.html'];
      if (asset.type !== 'asset') this.error('index.html is not an asset');
      const html = Buffer.from(asset.source);
      const gz = gzipSync(html, { level: 9 });
      writeFileSync(OUT_FILE, gz);
      delete bundle['index.html'];
      console.log(`gzip: ${(html.length / 1024).toFixed(1)} kB -> ${(gz.length / 1024).toFixed(1)} kB in ${OUT_FILE}`);
    },
  };
}

export default defineConfig({
  plugins: [react(), viteSingleFile(), gzipToFirmware()],
  // the firmware default config (../data/config.json) is imported by the UI
  server: { fs: { allow: ['..'] } },
});
