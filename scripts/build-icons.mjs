// Builds every app icon and the in-game logo from art/icon-source.png.
import sharp from 'sharp';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(root, 'art', 'icon-source.png');
const out = (file) => path.join(root, 'public', 'icons', file);

// The artwork is a rounded tile on black: cut the black corners to transparency.
const { width, height } = await sharp(source).metadata();
const mask = Buffer.from(`<svg width="${width}" height="${height}"><rect x="9" y="5" width="${width - 18}" height="${height - 11}" rx="292"/></svg>`);
const tile = await sharp(source).ensureAlpha().composite([{ input: mask, blend: 'dest-in' }]).png().toBuffer();

for (const [size, file] of [[64, 'favicon.png'], [192, 'icon-192.png'], [512, 'icon-512.png']]) {
  await sharp(tile).resize(size, size).png().toFile(out(file));
}
await sharp(tile).resize(600, 600).webp({ quality: 90 }).toFile(out('logo.webp'));
// iOS rounds the corners itself and wants no transparency.
await sharp(tile).resize(180, 180).flatten({ background: '#000000' }).png().toFile(out('apple-touch-icon.png'));
// Android may crop to a circle, so keep the tile inside the safe zone.
const inner = await sharp(tile).resize(420, 420).png().toBuffer();
await sharp({ create: { width: 512, height: 512, channels: 4, background: '#000000' } })
  .composite([{ input: inner, gravity: 'centre' }]).png().toFile(out('maskable-512.png'));
console.log('icons written');
