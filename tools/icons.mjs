// Original minimalist icon for chat-blur: two chat bubbles with a mosaic avatar
// block and a subtle stitch seam line, styled in MUJI deep pine and warm paper.
import { deflateSync, crc32 } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';

function u32(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
}

function chunk(type, data) {
  const input = Buffer.concat([Buffer.from(type), data]);
  return Buffer.concat([u32(data.length), input, u32(crc32(input))]);
}

function inRoundRect(x, y, rx, ry, rw, rh, rad) {
  if (x < rx || x > rx + rw || y < ry || y > ry + rh) return false;
  const cx = Math.max(rx + rad, Math.min(x, rx + rw - rad));
  const cy = Math.max(ry + rad, Math.min(y, ry + rh - rad));
  const dx = x - cx;
  const dy = y - cy;
  return dx * dx + dy * dy <= rad * rad;
}

function mix(a, b, t) {
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
  const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  const r = Math.round(ar + (br - ar) * t);
  const g = Math.round(ag + (bg - ag) * t);
  const bl = Math.round(ab + (bb - ab) * t);
  return (r << 16) | (g << 8) | bl;
}

const BG = 0x2f5243;       // deep pine green
const PAPER = 0xf5f3ec;    // warm washi paper
const MOSAIC_A = 0xbec9c1; // light sage pixel
const MOSAIC_B = 0x7e9487; // mid sage pixel
const MOSAIC_C = 0x526b5d; // dark sage pixel
const SEAM = 0xd9d5c8;     // soft seam dash

function sample(u, v) {
  // Subtle rounded inner frame edge
  let color = BG;

  // Top chat row: blurred/mosaic avatar on left + clean message bubble on right
  if (inRoundRect(u, v, 0.16, 0.21, 0.18, 0.18, 0.04)) {
    const gx = Math.min(2, Math.floor(((u - 0.16) / 0.18) * 3));
    const gy = Math.min(2, Math.floor(((v - 0.21) / 0.18) * 3));
    const pattern = [
      MOSAIC_A, MOSAIC_B, MOSAIC_A,
      MOSAIC_B, MOSAIC_C, MOSAIC_B,
      MOSAIC_C, MOSAIC_A, MOSAIC_B
    ];
    return pattern[gy * 3 + gx];
  }
  if (inRoundRect(u, v, 0.39, 0.22, 0.45, 0.16, 0.06)) {
    return PAPER;
  }

  // Horizontal dashed stitch seam in the middle
  if (v >= 0.485 && v <= 0.515 && u >= 0.14 && u <= 0.86) {
    const seg = ((u - 0.14) / 0.72) * 7;
    if (seg - Math.floor(seg) < 0.62) return mix(BG, SEAM, 0.9);
  }

  // Bottom chat row: blurred/mosaic avatar on left + clean message bubble on right
  if (inRoundRect(u, v, 0.16, 0.61, 0.18, 0.18, 0.04)) {
    const gx = Math.min(2, Math.floor(((u - 0.16) / 0.18) * 3));
    const gy = Math.min(2, Math.floor(((v - 0.61) / 0.18) * 3));
    const pattern = [
      MOSAIC_B, MOSAIC_A, MOSAIC_C,
      MOSAIC_A, MOSAIC_B, MOSAIC_A,
      MOSAIC_B, MOSAIC_C, MOSAIC_B
    ];
    return pattern[gy * 3 + gx];
  }
  if (inRoundRect(u, v, 0.39, 0.62, 0.36, 0.16, 0.06)) {
    return PAPER;
  }

  return color;
}

mkdirSync('icons', { recursive: true });
for (const n of [180, 192, 512]) {
  const data = Buffer.alloc((n * 3 + 1) * n);
  for (let y = 0; y < n; y++) {
    const rowOffset = y * (n * 3 + 1);
    data[rowOffset] = 0;
    for (let x = 0; x < n; x++) {
      // 2x2 supersampling for crisp edges
      const c0 = sample((x + 0.25) / n, (y + 0.25) / n);
      const c1 = sample((x + 0.75) / n, (y + 0.25) / n);
      const c2 = sample((x + 0.25) / n, (y + 0.75) / n);
      const c3 = sample((x + 0.75) / n, (y + 0.75) / n);
      const r = (((c0 >> 16) & 255) + ((c1 >> 16) & 255) + ((c2 >> 16) & 255) + ((c3 >> 16) & 255) + 2) >> 2;
      const g = (((c0 >> 8) & 255) + ((c1 >> 8) & 255) + ((c2 >> 8) & 255) + ((c3 >> 8) & 255) + 2) >> 2;
      const b = ((c0 & 255) + (c1 & 255) + (c2 & 255) + (c3 & 255) + 2) >> 2;
      const off = rowOffset + 1 + x * 3;
      data[off] = r;
      data[off + 1] = g;
      data[off + 2] = b;
    }
  }
  const png = Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', Buffer.concat([u32(n), u32(n), Buffer.from([8, 2, 0, 0, 0])])),
    chunk('IDAT', deflateSync(data)),
    chunk('IEND', Buffer.alloc(0))
  ]);
  writeFileSync('icons/app-' + n + '.png', png);
}
console.log('Generated icons/app-180.png, app-192.png, app-512.png');
