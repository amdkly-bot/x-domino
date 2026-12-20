import { readFile, writeFile, mkdir, readdir, stat, unlink } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import vm from 'node:vm';
import { roomReactions } from './worker/reactions.mjs';
const pwaAssets = {};
const native = new URL(import.meta.url).searchParams.has('native') || process.argv.includes('--native');
const hash = bytes => createHash('sha256').update(bytes).digest('hex').slice(0, 20);
let esbuild = null;
try {
  esbuild = await import('esbuild');
} catch {
  // Keep builds working without devDependencies installed.
}

async function minifyJs(source, format = 'esm') {
  if (!esbuild) return source;
  const result = await esbuild.transform(source, {
    loader: 'js',
    format,
    target: 'es2022',
    charset: 'utf8',
    minifyWhitespace: true,
    minifySyntax: true,
    minifyIdentifiers: false
  });
  return result.code;
}

async function minifyCss(source) {
  if (!esbuild) return source;
  const result = await esbuild.transform(source, {
    loader: 'css',
    charset: 'utf8',
    minify: true
  });
  return result.code.replace(/url\((\/assets\/[^)"'\s]+)\)/g, 'url("$1")');
}

function hashedAsset(name, type, source) {
  const bytes = Buffer.from(source);
  const dot = name.lastIndexOf('.');
  const path = '/assets/' + name.slice(0, dot) + '.' + hash(bytes) + name.slice(dot);
  pwaAssets[path] = { type, bytes, immutable: true };
  return path;
}

const readWorkerText = file => readFile(new URL('./worker/' + file, import.meta.url), 'utf8');

const template = await readWorkerText('game.html');
const utilities = await readWorkerText('utilities.css');
const client = await readWorkerText('club-ui.js');
const clubHome = await readWorkerText('club-home.js');
const siteI18n = await readWorkerText('i18n.js');
const clubStyles = await readWorkerText('club-home.css');
const install = await readWorkerText('pwa/install-ui.js');
const momentClips = Object.fromEntries(await Promise.all(Object.entries(roomReactions.clip).map(async ([name, entry]) => {
  const filename = entry.file ?? name + '.mp4';
  const clip = await readFile(new URL('./worker/media/' + filename, import.meta.url));
  return [name, hashedAsset(filename, 'video/mp4', clip)];
})));
const faceNames = [...new Set(Object.values(roomReactions.meme).map(item => item.face))];
const memeArtwork = Object.fromEntries(await Promise.all(faceNames.map(async name => {
  const image = await readFile(new URL('./worker/media/memes/' + name + '.jpg', import.meta.url));
  return [name, hashedAsset(name + '.jpg', 'image/jpeg', image)];
})));
const cafeArt = {};
for (const name of ['cafe', 'navy', 'captain', 'beats', 'afandi', 'uncle', 'layla', 'sailor', 'saidi', 'bald', 'pasha', 'moallema', 'khawaga', 'king']) {
  const bytes = await readFile(new URL('./worker/media/cafe/' + name + '.jpg', import.meta.url));
  cafeArt[name] = hashedAsset(name + '.jpg', 'image/jpeg', bytes);
}
cafeArt.interior = hashedAsset('cafe-interior.svg', 'image/svg+xml', await readWorkerText('media/cafe/cafe.svg'));
const cafeCatalog = await readWorkerText('cafe-catalog.js');
const cafeView = await readWorkerText('table-view.js');
const audio = await readWorkerText('audio-manager.js');
const economy = await readWorkerText('economy.mjs');
const tableStyles = await readWorkerText('table-view.css');
// The native build omits the installer so the APK never contains a copy of itself.
let androidLink = '';
let androidRelease = null;
function parseApkVersion(name) {
  const match = name.match(/(\d+(?:\.\d+)*)/);
  return match ? match[1].split('.').map(Number) : [0];
}
function compareApkVersions(a, b) {
  const va = parseApkVersion(a.name);
  const vb = parseApkVersion(b.name);
  const len = Math.max(va.length, vb.length);
  for (let i = 0; i < len; i++) {
    const diff = (vb[i] || 0) - (va[i] || 0);
    if (diff !== 0) return diff;
  }
  return b.mtimeMs - a.mtimeMs;
}
if (!native) {
  try {
    const releaseUrl = new URL('./release/', import.meta.url);
    const entries = await readdir(releaseUrl);
    const apks = [];
    for (const name of entries) {
      if (!name.toLowerCase().endsWith('.apk')) continue;
      const info = await stat(new URL(name, releaseUrl));
      if (info.isFile()) apks.push({ name, mtimeMs: info.mtimeMs });
    }
    apks.sort(compareApkVersions);
    if (apks.length) {
      const latest = apks[0];
      const apk = await readFile(new URL(latest.name, releaseUrl));
      const path = hashedAsset(latest.name, 'application/vnd.android.package-archive', apk);
      for (const previous of apks.slice(1).filter((entry, index) => index === 0 || entry.name === 'X-Domino-0.15.apk')) {
        hashedAsset(previous.name, 'application/vnd.android.package-archive', await readFile(new URL(previous.name, releaseUrl)));
      }
      const versionMatch = latest.name.match(/(\d+(?:\.\d+)*)/);
      const versionLabel = versionMatch ? versionMatch[1] : '';
      let versionCode = null;
      try {
        const manifestXml = await readFile(new URL('./android/AndroidManifest.xml', import.meta.url), 'utf8');
        const codeMatch = manifestXml.match(/android:versionCode="(\d+)"/);
        const nameMatch = manifestXml.match(/android:versionName="([^"]+)"/);
        if (codeMatch && (!nameMatch || nameMatch[1] === versionLabel)) versionCode = Number(codeMatch[1]);
      } catch {}
      androidRelease = { versionCode, versionName: versionLabel, fileName: latest.name, url: path };
      androidLink = `<a id="install-apk-link" class="install-apk-btn" data-apk-version="${versionLabel}" href="${path}" download="${latest.name}">تحميل تطبيق أندرويد ${versionLabel} (APK)</a>`;
    }
  } catch (err) {
    if (err?.code !== 'ENOENT') throw err;
  }
}
const xDominoEngine = await readWorkerText('x-domino-engine.js');
const notifications = await readWorkerText('notifications.js');
const variants = await readWorkerText('standard-domino.js');
const chessLibrary = await readWorkerText('vendor/chess.cjs');
const boardRules = await readWorkerText('board-games.js');
const boardBundle = `const BoardGames = (() => {
  const exports = {};
  ${chessLibrary}
  ${boardRules}
  return createBoardGames(exports.Chess);
})();`;
const boardRooms = await readWorkerText('board-rooms.mjs');
const hall = await readWorkerText('board-view.js') + '\n' + await readWorkerText('game-hall.js');
const covers = hashedAsset('games.jpg','image/jpeg',await readFile(new URL('./worker/media/games.jpg',import.meta.url)));
const hallStyles = (await readWorkerText('game-hall.css')).replace('games.jpg',covers);
const minifiedInstall = await minifyJs(install, 'iife');
const assembled = template
  .replace('    // X_DOMINO_ENGINE', () => xDominoEngine)
  .replace('// BOARD_GAMES', () => boardBundle)
  .replace('// GAME_HALL', () => hall)
  .replace('    // STANDARD_DOMINO', () => variants)
  .replace('<!-- ANDROID_PACKAGE_LINK -->', androidLink)
  .replace('// CAFE_AUDIO', () => audio + '\n' + notifications)
  .replace('    // SITE_I18N', () => siteI18n)
  .replace('// CAFE_VIEW', () => cafeCatalog + '\nconst cafeArt = ' + JSON.stringify(cafeArt) + ';\n' + cafeView)
  .replace('    // CLUB_UI', () => client)
  .replace('    // CLUB_HOME', () => clubHome)
  .replace('/* GAME_MOMENT_CLIPS */ {}', () => JSON.stringify(momentClips))
  .replace('/* GAME_REACTIONS */ {}', () => JSON.stringify(roomReactions))
  .replace('/* GAME_MEME_ARTWORK */ {}', () => JSON.stringify(memeArtwork))
  .replace('<!-- PWA_INSTALL_SCRIPT -->', () => `<script>${minifiedInstall}</script>`);
const moduleScript = /<script type="module">([\s\S]+)<\/script>/;
const code = assembled.match(moduleScript)[1];
const rules = xDominoEngine + '\n' + variants;
if (!rules.includes('const XDominoAI')) throw new Error('Missing domino rules');
new vm.Script(code);
new vm.Script(minifiedInstall);

const accounts = await readWorkerText('accounts.mjs');
const social = await readWorkerText('social.mjs');
const lobby = await readWorkerText('lobby.mjs');
const server = await readWorkerText('rooms.mjs');
const roomSync = await readWorkerText('room-sync.mjs');
const roomHub = await readWorkerText('room-hub.mjs');
const assetTypes = {
  'app.webmanifest': 'application/manifest+json; charset=utf-8',
  'sw.js': 'text/javascript; charset=utf-8',
  'app-offline.html': 'text/html; charset=utf-8',
  'app-icon-180.png': 'image/png',
  'app-icon-192.png': 'image/png',
  'app-icon-512.png': 'image/png',
};
const icons = {};
for (const [name, type] of Object.entries(assetTypes)) {
  let bytes = await readFile(new URL('./worker/pwa/' + name, import.meta.url));
  if (name === 'sw.js') {
    bytes = Buffer.from(bytes.toString('utf8').replace('/* REACTION_CLIP */ null', JSON.stringify(momentClips.laugh)));
  }
  pwaAssets['/' + name] = { type, bytes };
  if (type === 'image/png') icons['/' + name] = hashedAsset(name, type, bytes);
}
const manifest = JSON.parse(pwaAssets['/app.webmanifest'].bytes);
for (const icon of manifest.icons) icon.src = icons[icon.src] ?? icon.src;
pwaAssets['/app.webmanifest'].bytes = Buffer.from(JSON.stringify(manifest));

const minifiedCode = await minifyJs(code, 'esm');
const minifiedStyles = await minifyCss([utilities, clubStyles, tableStyles, hallStyles].join('\n'));
const script = hashedAsset('game.js', 'text/javascript; charset=utf-8', minifiedCode);
const styles = hashedAsset('game.css', 'text/css; charset=utf-8', minifiedStyles);
let html = assembled.replace(moduleScript, `<script type="module" src="${script}"></script>`)
  .replace('<!-- GAME_UTILITIES -->', `<link rel="stylesheet" href="${styles}">`)
  .replace('<!-- CLUB_STYLES -->', '');
for (const [original, versioned] of Object.entries(icons)) html = html.replaceAll(`"${original}"`, `"${versioned}"`);
const swSource = pwaAssets['/sw.js'].bytes.toString('utf8');
const buildInputs = [html, swSource, pwaAssets['/app-offline.html'].bytes, pwaAssets['/app.webmanifest'].bytes];
const buildVersion = hash(Buffer.concat(buildInputs.map(input => Buffer.from(input)))).slice(0, 12);
html = html.replace('<!-- GAME_BUILD -->', '<meta name="x-domino-build" content="' + buildVersion + '">');
pwaAssets['/sw.js'].bytes = Buffer.from(swSource.replace('/* BUILD_VERSION */ null', JSON.stringify(buildVersion)));

const output = new URL(native ? './android/out/game-build/' : './dist/', import.meta.url);
const publicDir = new URL('public/', output);
const binaries = new URL('assets/', publicDir);
await mkdir(binaries, { recursive: true });
// Remove only stale files produced by this build in the hashed asset directory.
for (const entry of await readdir(binaries, { withFileTypes: true })) {
  if (entry.isFile() && /\.[a-f0-9]{20}\.[a-z0-9]+$/.test(entry.name) && !pwaAssets['/assets/' + entry.name]) {
    await unlink(new URL(entry.name, binaries));
  }
}
for (const [path, {bytes}] of Object.entries(pwaAssets)) {
  if (native && path !== '/app.webmanifest' && !path.startsWith('/assets/')) continue;
  await writeFile(new URL(path.slice(1), publicDir), bytes);
}
const assetMetadata = native ? {} : Object.fromEntries(Object.entries(pwaAssets).map(([path, {type, immutable}]) => [path, {type, immutable}]));
if (native) {
  html = html.replace('<head>', '<head><script src="/android-client.js"></script>');
  await writeFile(new URL('game.html', output), html);
}
await mkdir(new URL('server/', output), { recursive: true });
const releaseInfo = { android: androidRelease };
const serverSource = `const gameHTML = ${JSON.stringify(native ? '' : html)};\nconst buildVersion = ${JSON.stringify(buildVersion)};\nconst gameEtag = ${JSON.stringify('"' + hash(html) + '"')};\nconst pwaAssets = ${JSON.stringify(assetMetadata)};\nconst releaseInfo = ${JSON.stringify(releaseInfo)};\nconst roomReactions = ${JSON.stringify(roomReactions)};\n${rules}\n${accounts}\n${social}\n${lobby}\n${roomSync}\n${roomHub}\n${cafeCatalog}\n${economy}\n${boardBundle}\n${boardRooms}\n${server}`;
const minifiedServer = await minifyJs(serverSource, 'esm');
await writeFile(new URL('server/index.js', output), minifiedServer);
