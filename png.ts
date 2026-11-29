// png.ts — read any 8-bit PNG the kit sends, and write the answer: chunks with CRCs, the five row
// filters, and a writer that takes bytes already compressed.
import { inflateSync } from 'node:zlib';

const SIGNATURE = [137, 80, 78, 71, 13, 10, 26, 10];
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

const CRC = new Int32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  CRC[n] = c;
}
const crc32 = (bytes) => {
  let c = -1;
  for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
};

/** Pixels as RGBA whatever the stored colour type, palette or filters. */
export function decodePng(file) {
  for (let i = 0; i < 8; i++) if (file[i] !== SIGNATURE[i]) throw new Error('not a PNG');
  let at = 8;
  let width = 0;
  let height = 0;
  let depth = 8;
  let type = 6;
  let interlace = 0;
  let palette = null;
  let trns = null;
  const idat = [];
  while (at + 8 <= file.length) {
    const length = (file[at] << 24) | (file[at + 1] << 16) | (file[at + 2] << 8) | file[at + 3];
    const name = String.fromCharCode(file[at + 4], file[at + 5], file[at + 6], file[at + 7]);
    const body = file.subarray(at + 8, at + 8 + length);
    if (name === 'IHDR') {
      width = (body[0] << 24) | (body[1] << 16) | (body[2] << 8) | body[3];
      height = (body[4] << 24) | (body[5] << 16) | (body[6] << 8) | body[7];
      depth = body[8];
      type = body[9];
      interlace = body[12];
    } else if (name === 'PLTE') palette = body;
    else if (name === 'tRNS') trns = body;
    else if (name === 'IDAT') idat.push(body);
    else if (name === 'IEND') break;
    at += 12 + length;
  }
  if (depth !== 8 || interlace !== 0) throw new Error('only 8-bit, non-interlaced');
  const channels = CHANNELS[type];
  if (!channels) throw new Error(`colour type ${type}`);
  const raw = new Uint8Array(inflateSync(Buffer.concat(idat.map((part) => Buffer.from(part)))));
  const stride = width * channels;
  const pixels = new Uint8Array(stride * height);
  let pos = 0;
  for (let y = 0; y < height; y++) {
    const filter = raw[pos++];
    const rowAt = y * stride;
    const upAt = rowAt - stride;
    for (let x = 0; x < stride; x++) {
      const left = x >= channels ? pixels[rowAt + x - channels] : 0;
      const up = y > 0 ? pixels[upAt + x] : 0;
      const upLeft = y > 0 && x >= channels ? pixels[upAt + x - channels] : 0;
      let value = raw[pos++];
      if (filter === 1) value += left;
      else if (filter === 2) value += up;
      else if (filter === 3) value += (left + up) >> 1;
      else if (filter === 4) {
        const guess = left + up - upLeft;
        const dl = Math.abs(guess - left);
        const du = Math.abs(guess - up);
        const dul = Math.abs(guess - upLeft);
        value += dl <= du && dl <= dul ? left : du <= dul ? up : upLeft;
      }
      pixels[rowAt + x] = value & 255;
    }
  }
  const rgba = new Uint8Array(width * height * 4);
  for (let i = 0, p = 0, d = 0; i < width * height; i++, p += channels, d += 4) {
    if (type === 6) { rgba[d] = pixels[p]; rgba[d + 1] = pixels[p + 1]; rgba[d + 2] = pixels[p + 2]; rgba[d + 3] = pixels[p + 3]; }
    else if (type === 2) { rgba[d] = pixels[p]; rgba[d + 1] = pixels[p + 1]; rgba[d + 2] = pixels[p + 2]; rgba[d + 3] = 255; }
    else if (type === 0) { rgba[d] = rgba[d + 1] = rgba[d + 2] = pixels[p]; rgba[d + 3] = 255; }
    else if (type === 4) { rgba[d] = rgba[d + 1] = rgba[d + 2] = pixels[p]; rgba[d + 3] = pixels[p + 1]; }
    else {
      const index = pixels[p];
      rgba[d] = palette[index * 3];
      rgba[d + 1] = palette[index * 3 + 1];
      rgba[d + 2] = palette[index * 3 + 2];
      rgba[d + 3] = trns && index < trns.length ? trns[index] : 255;
    }
  }
  return { width, height, rgba };
}

/** One filtered row under `kind` (0 none, 1 sub, 2 up, 3 average, 4 paeth). */
export function filterRow(kind, samples, rowAt, upAt, byteWidth, bpp, out, outAt) {
  out[outAt] = kind;
  for (let x = 0; x < byteWidth; x++) {
    const value = samples[rowAt + x];
    const left = x >= bpp ? samples[rowAt + x - bpp] : 0;
    const up = upAt >= 0 ? samples[upAt + x] : 0;
    const upLeft = upAt >= 0 && x >= bpp ? samples[upAt + x - bpp] : 0;
    let predicted = 0;
    if (kind === 1) predicted = left;
    else if (kind === 2) predicted = up;
    else if (kind === 3) predicted = (left + up) >> 1;
    else if (kind === 4) {
      const guess = left + up - upLeft;
      const dl = Math.abs(guess - left);
      const du = Math.abs(guess - up);
      const dul = Math.abs(guess - upLeft);
      predicted = dl <= du && dl <= dul ? left : du <= dul ? up : upLeft;
    }
    out[outAt + 1 + x] = (value - predicted) & 255;
  }
}

/** The whole image filtered by one filter (kind 5: each row by its cheapest absolute sum). */
export function filterFixed(samples, width, height, bpp, kind) {
  const byteWidth = width * bpp;
  const out = new Uint8Array((byteWidth + 1) * height);
  for (let y = 0; y < height; y++) {
    const rowAt = y * byteWidth;
    const upAt = rowAt - byteWidth;
    let mine = kind;
    if (kind === 5) {
      let bestSum = Infinity;
      mine = 0;
      for (let k = 0; k <= 4; k++) {
        let sum = 0;
        for (let x = 0; x < byteWidth && sum < bestSum; x++) {
          const value = samples[rowAt + x];
          const left = x >= bpp ? samples[rowAt + x - bpp] : 0;
          const up = upAt >= 0 ? samples[upAt + x] : 0;
          const upLeft = upAt >= 0 && x >= bpp ? samples[upAt + x - bpp] : 0;
          let predicted = 0;
          if (k === 1) predicted = left;
          else if (k === 2) predicted = up;
          else if (k === 3) predicted = (left + up) >> 1;
          else if (k === 4) {
            const guess = left + up - upLeft;
            const dl = Math.abs(guess - left);
            const du = Math.abs(guess - up);
            const dul = Math.abs(guess - upLeft);
            predicted = dl <= du && dl <= dul ? left : du <= dul ? up : upLeft;
          }
          const signed = (value - predicted) & 255;
          sum += signed < 128 ? signed : 256 - signed;
        }
        if (sum < bestSum) { bestSum = sum; mine = k; }
      }
    }
    filterRow(mine, samples, rowAt, upAt, byteWidth, bpp, out, y * (byteWidth + 1));
  }
  return out;
}

export function ihdrOf(width, height, type) {
  const head = new Uint8Array(13);
  head[0] = width >>> 24; head[1] = (width >>> 16) & 255; head[2] = (width >>> 8) & 255; head[3] = width & 255;
  head[4] = height >>> 24; head[5] = (height >>> 16) & 255; head[6] = (height >>> 8) & 255; head[7] = height & 255;
  head[8] = 8;
  head[9] = type;
  return head;
}

/** A PNG file from its chunks, each [name, body]. */
export function pngOf(chunks) {
  let size = 8;
  for (const [, body] of chunks) size += body.length + 12;
  const out = new Uint8Array(size);
  out.set(SIGNATURE);
  let at = 8;
  for (const [name, body] of chunks) {
    out[at] = body.length >>> 24;
    out[at + 1] = (body.length >>> 16) & 255;
    out[at + 2] = (body.length >>> 8) & 255;
    out[at + 3] = body.length & 255;
    at += 4;
    for (let i = 0; i < 4; i++) out[at + i] = name.charCodeAt(i);
    out.set(body, at + 4);
    const crc = crc32(out.subarray(at, at + 4 + body.length));
    out[at + 4 + body.length] = crc >>> 24;
    out[at + 5 + body.length] = (crc >>> 16) & 255;
    out[at + 6 + body.length] = (crc >>> 8) & 255;
    out[at + 7 + body.length] = crc & 255;
    at += 8 + body.length;
  }
  return out;
}
