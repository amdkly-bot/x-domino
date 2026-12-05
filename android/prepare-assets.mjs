import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const website = pathToFileURL(resolve(process.argv[2] || '..') + '/');
const output = new URL('./out/', import.meta.url);
const assets = new URL('assets/', output);
const drawable = new URL('res/drawable/', output);
await mkdir(assets, { recursive: true });
await mkdir(drawable, { recursive: true });

await import(new URL('build.mjs?native', website));
const bundle = new URL('dist/server/index.js', website);
const worker = (await import(bundle)).default;
const page = await worker.fetch(new Request('https://appassets.androidplatform.net/'));
if (!page.ok) throw new Error('Could not export the game page.');

const html = (await page.text()).replace('<head>', '<head><script src="/android-client.js"></script>');
if (!html.includes('src="/android-client.js"')) throw new Error('The game needs a head element.');
await writeFile(new URL('game.html', assets), html);
await copyFile(bundle, new URL('engine.js', assets));
for (const name of ['android-client.js', 'android-host.js', 'android-host.html']) {
  await copyFile(new URL('web/' + name, import.meta.url), new URL(name, assets));
}
for (const name of ['app-icon-180.png', 'app-icon-192.png', 'app-icon-512.png', 'app.webmanifest']) {
  await copyFile(new URL('worker/pwa/' + name, website), new URL(name, assets));
}
await copyFile(new URL('worker/pwa/app-icon-192.png', website), new URL('domino_icon.png', drawable));

const migrations = new URL('drizzle/', website);
const schemas = (await readdir(migrations)).filter(name => name.endsWith('.sql')).sort();
const sql = (await Promise.all(schemas.map(name => readFile(new URL(name, migrations), 'utf8'))))
  .flatMap(source => source.split('--> statement-breakpoint')).map(part => part.trim()).filter(Boolean);
await writeFile(new URL('schema.json', assets), JSON.stringify(sql));
