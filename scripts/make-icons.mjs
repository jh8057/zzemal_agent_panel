// Generates the PWA icons (a corner of the ten-minute planner: 순공 cells in orange, AI in blue) without extra dependencies.
// Usage: node scripts/make-icons.mjs
import { writeFileSync, mkdirSync } from 'node:fs';
import { deflateSync } from 'node:zlib';

const BG = [0x1b, 0x1a, 0x1e];
const STUDY = [0xff, 0x6b, 0x3d];
const AI = [0x8a, 0x95, 0xff];
const EMPTY = [0x3a, 0x38, 0x3f];
// 3 hours across, 4 ten-minute cells down.
const CELLS = ['.SS', 'SS.', 'SSA', 'S.A'];

function crc32(buf) {
  let c, crc = 0xffffffff;
  for (let n = 0; n < buf.length; n++) {
    c = (crc ^ buf[n]) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

function png(size) {
  const raw = Buffer.alloc((size * 3 + 1) * size);
  const pad = size * 0.2, gap = size * 0.035;
  const cols = 3, rows = 4;
  const cw = (size - 2 * pad - (cols - 1) * gap) / cols;
  const ch = (size - 2 * pad - (rows - 1) * gap) / rows;
  const r = ch * 0.28;
  for (let y = 0; y < size; y++) {
    raw[y * (size * 3 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      let color = BG;
      for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
        const x0 = pad + i * (cw + gap), y0 = pad + j * (ch + gap);
        const dx = Math.max(x0 + r - x, 0, x - (x0 + cw - r));
        const dy = Math.max(y0 + r - y, 0, y - (y0 + ch - r));
        if (x >= x0 && x < x0 + cw && y >= y0 && y < y0 + ch && dx * dx + dy * dy <= r * r) {
          color = { S: STUDY, A: AI, '.': EMPTY }[CELLS[j][i]];
        }
      }
      const o = y * (size * 3 + 1) + 1 + x * 3;
      raw[o] = color[0]; raw[o + 1] = color[1]; raw[o + 2] = color[2];
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

const out = new URL('../apps/web/public/icons/', import.meta.url);
mkdirSync(out, { recursive: true });
for (const [name, size] of [['icon-192.png', 192], ['icon-512.png', 512], ['apple-touch-icon.png', 180]]) {
  writeFileSync(new URL(name, out), png(size));
}
console.log('icons written');
