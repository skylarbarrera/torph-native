// A minimal PNG reader: 8- or 16-bit grey, RGB, grey+alpha or RGBA, not interlaced.
// Enough for Chrome, Android (PixelCopy) and iOS (UIGraphicsImageRenderer) screenshots.
import { inflateSync } from "node:zlib";

export type Image = { width: number; height: number; /** RGBA, 8-bit. */ data: Uint8Array };

const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 4: 2, 6: 4 };

export function decodePng(bytes: Uint8Array): Image {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 8;
  let width = 0, height = 0, depth = 0, type = 0, interlace = 0;
  const idat: Uint8Array[] = [];
  while (at < bytes.length) {
    const length = view.getUint32(at);
    const kind = String.fromCharCode(...bytes.subarray(at + 4, at + 8));
    const body = bytes.subarray(at + 8, at + 8 + length);
    if (kind === "IHDR") {
      const h = new DataView(body.buffer, body.byteOffset, body.byteLength);
      width = h.getUint32(0);
      height = h.getUint32(4);
      depth = body[8]!;
      type = body[9]!;
      interlace = body[12]!;
    } else if (kind === "IDAT") idat.push(body);
    else if (kind === "IEND") break;
    at += 12 + length;
  }
  const channels = CHANNELS[type];
  if (!channels || (depth !== 8 && depth !== 16) || interlace) throw new Error(`unsupported PNG: type ${type}, depth ${depth}, interlace ${interlace}`);
  const raw = inflateSync(Buffer.concat(idat));
  const bpp = (channels * depth) / 8;
  const stride = width * bpp;
  const pixels = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)]!;
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const out = pixels.subarray(y * stride, (y + 1) * stride);
    const prev = y ? pixels.subarray((y - 1) * stride, y * stride) : null;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[x - bpp]! : 0;
      const b = prev ? prev[x]! : 0;
      const c = prev && x >= bpp ? prev[x - bpp]! : 0;
      let v = line[x]!;
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[x] = v & 0xff;
    }
  }
  const data = new Uint8Array(width * height * 4);
  const step = depth / 8;
  for (let i = 0; i < width * height; i++) {
    const px = (k: number) => pixels[i * bpp + k * step]!;
    if (channels === 1) data.set([px(0), px(0), px(0), 255], i * 4);
    else if (channels === 2) data.set([px(0), px(0), px(0), px(1)], i * 4);
    else if (channels === 3) data.set([px(0), px(1), px(2), 255], i * 4);
    else data.set([px(0), px(1), px(2), px(3)], i * 4);
  }
  return { width, height, data };
}
