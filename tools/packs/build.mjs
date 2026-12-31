// Builds an art pack from packs/<id>, or a private one from private-packs/<id>:
//   npm run pack -- haunted-valley   writes packs/out/<id>-<version>.zip, its cover beside it, and packs.json
//   npm run pack -- --small          writes the tests' small pack to tests/fixtures/small-pack.zip
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';
import { createServer } from 'vite';

const root = new URL('../../', import.meta.url).pathname, ids = process.argv.slice(2), small = ids[0] === '--small';
if (!ids.length) throw new Error('Which pack? For example: npm run pack -- haunted-valley');

// The app's own code finds its art with import.meta.glob, which only Vite knows.
const vite = await createServer({ root, server: { middlewareMode: true, hmr: false, ws: false }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } });
try {
  const { buildPack } = await vite.ssrLoadModule('/tools/packs/buildPack.ts'), { picturesOf } = await vite.ssrLoadModule('/tools/packs/folder.ts');
  if (small) {
    const { SMALL_PICTURES } = await vite.ssrLoadModule('/tools/packs/smallPack.ts'), pictures = {};
    for (const [file, svg] of Object.entries(SMALL_PICTURES)) pictures[file] = new Uint8Array(await sharp(Buffer.from(svg)).webp({ lossless: true }).toBuffer());
    const { zip } = buildPack('small-pack', (file) => pictures[file] ?? null);
    writeFileSync(`${root}tests/fixtures/small-pack.zip`, zip);
    console.log('tests/fixtures/small-pack.zip', `${Math.round(zip.length / 1024)} KB`);
  } else {
    const out = `${root}packs/out/`, packs = [];
    mkdirSync(out, { recursive: true });
    for (const id of ids) {
      const dir = picturesOf(id, root), read = (file) => (existsSync(dir + file) ? new Uint8Array(readFileSync(dir + file)) : null);
      const { zip, listing } = buildPack(id, read), cover = read('cover.webp');
      writeFileSync(out + listing.file, zip);
      if (cover) writeFileSync(out + listing.picture, cover);
      packs.push(listing);
      console.log(out + listing.file, `${(zip.length / 1e6).toFixed(1)} MB`, listing.sha256);
    }
    writeFileSync(`${out}packs.json`, `${JSON.stringify({ format: 1, packs }, null, 2)}\n`);
  }
} finally {
  await vite.close();
}
