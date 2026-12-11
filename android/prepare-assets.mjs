import { copyFile, mkdir, readFile, readdir, unlink, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const website = pathToFileURL(resolve(process.argv[2] || '..') + '/');
const output = new URL('./out/', import.meta.url);
const assets = new URL('assets/', output);
const drawable = new URL('res/drawable/', output);
await mkdir(assets, { recursive: true });
await mkdir(drawable, { recursive: true });

await import(new URL('build.mjs?native', website));
const native = new URL('android/out/game-build/', website);
const sourceAssets = new URL('public/assets/', native);
const packagedAssets = new URL('assets/', assets);
await mkdir(packagedAssets, { recursive: true });
const names = new Set(await readdir(sourceAssets));
for (const name of await readdir(packagedAssets)) {
  if (!names.has(name) && /\.[a-f0-9]{20}\.[a-z0-9]+$/.test(name)) await unlink(new URL(name, packagedAssets));
}
for (const name of names) await copyFile(new URL(name, sourceAssets), new URL(name, packagedAssets));
await copyFile(new URL('public/app.webmanifest', native), new URL('app.webmanifest', assets));
await copyFile(new URL('game.html', native), new URL('game.html', assets));
await copyFile(new URL('server/index.js', native), new URL('engine.js', assets));
for (const name of ['android-client.js', 'android-host.js', 'android-host.html']) {
  await copyFile(new URL('web/' + name, import.meta.url), new URL(name, assets));
}
for (const name of ['app-icon-180.png', 'app-icon-192.png', 'app-icon-512.png']) {
  await unlink(new URL(name, assets)).catch(error => { if (error.code !== 'ENOENT') throw error; });
}
await copyFile(new URL('worker/pwa/app-icon-192.png', website), new URL('domino_icon.png', drawable));

const migrations = new URL('drizzle/', website);
const schemas = (await readdir(migrations)).filter(name => name.endsWith('.sql')).sort();
const sql = (await Promise.all(schemas.map(name => readFile(new URL(name, migrations), 'utf8'))))
  .flatMap(source => source.split('--> statement-breakpoint')).map(part => part.trim()).filter(Boolean);
await writeFile(new URL('schema.json', assets), JSON.stringify(sql));
