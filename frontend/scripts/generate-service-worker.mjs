import { readFile, writeFile, readdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const dist = process.argv[2] ?? fileURLToPath(new URL('../dist', import.meta.url));
const assets = (await readdir(path.join(dist, 'assets'))).filter(name => /^[\w.-]+\.(?:js|css|woff2|svg|png|webp)$/.test(name)).sort();
const files = ['index.html', 'favicon.svg', ...assets.map(name => `assets/${name}`)];
const hash = createHash('sha256');
const template = await readFile(new URL('./service-worker.template.js', import.meta.url), 'utf8');
hash.update(template);
for (const file of files) hash.update(file).update(await readFile(path.join(dist, file)));
const output = template.replace('__BUILD_CACHE__', JSON.stringify(`webpulse-shell-${hash.digest('hex').slice(0, 16)}`))
  .replace('__SHELL_FILES__', JSON.stringify(files.map(file => `/${file}`)));
await writeFile(path.join(dist, 'webpulse-sw.js'), output);
