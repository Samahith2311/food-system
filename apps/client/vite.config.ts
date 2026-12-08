import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { defineConfig, type Plugin } from 'vite';

/**
 * Writes dist/sw.js after the build, with the list of files that really ended up in dist/assets,
 * so the service worker can save the whole app. A new build gives a new cache name, so old files are dropped.
 */
function serviceWorker(): Plugin {
  let outDir = 'dist';
  return {
    name: 'lunch-service-worker',
    apply: 'build',
    configResolved(config) {
      outDir = config.build.outDir.startsWith('/') ? config.build.outDir : join(config.root, config.build.outDir);
    },
    writeBundle() {
      const files = readdirSync(join(outDir, 'assets')).sort().map((f) => `/assets/${f}`);
      const id = createHash('sha256').update(files.join('\n')).digest('hex').slice(0, 12);
      const source = readFileSync(new URL('./sw.template.js', import.meta.url), 'utf8')
        .replace('__BUILD_FILES__', JSON.stringify(files))
        .replace('__BUILD_ID__', JSON.stringify(id));
      writeFileSync(join(outDir, 'sw.js'), source);
    },
  };
}

export default defineConfig({
  server: { proxy: { '/api': 'http://localhost:3000' } },
  build: { target: 'es2022' },
  plugins: [serviceWorker()],
});
