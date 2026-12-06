/** Small made-up pictures and sounds for the sample data, built here so nothing has to be downloaded. */

const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

const crc32 = (bytes: Uint8Array) => {
  let c = 0xffffffff;
  for (const b of bytes) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

function chunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
  return out;
}

/** zlib data made of uncompressed blocks: bigger than needed, but simple and always valid. */
function zlibStored(raw: Uint8Array): Uint8Array {
  const blocks = Math.max(1, Math.ceil(raw.length / 65535));
  const out = new Uint8Array(2 + raw.length + blocks * 5 + 4);
  out[0] = 0x78;
  out[1] = 0x01;
  let p = 2;
  for (let i = 0; i < Math.max(raw.length, 1); i += 65535) {
    const len = Math.min(65535, raw.length - i);
    out[p++] = i + len >= raw.length ? 1 : 0;
    out[p++] = len & 255;
    out[p++] = len >> 8;
    out[p++] = ~len & 255;
    out[p++] = (~len >> 8) & 255;
    out.set(raw.subarray(i, i + len), p);
    p += len;
  }
  let a = 1;
  let b = 0;
  for (const x of raw) { a = (a + x) % 65521; b = (b + a) % 65521; }
  new DataView(out.buffer).setUint32(p, ((b << 16) | a) >>> 0);
  return out;
}

const base64 = (bytes: Uint8Array) => {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
};

const PALETTE = ['#ffffff', '#eef0f5', '#3b5bdb', '#e03131', '#adb5bd', '#ffe3e3', '#2b8a3e', '#343a40'];
const W = 240;
const H = 150;

function png(draw: (rect: (x: number, y: number, w: number, h: number, c: number) => void, frame: (x: number, y: number, w: number, h: number, c: number) => void) => void): string {
  const pixels = new Uint8Array(W * H);
  const rect = (x: number, y: number, w: number, h: number, c: number) => {
    for (let j = Math.max(0, y); j < Math.min(H, y + h); j += 1) for (let i = Math.max(0, x); i < Math.min(W, x + w); i += 1) pixels[j * W + i] = c;
  };
  const frame = (x: number, y: number, w: number, h: number, c: number) => {
    rect(x, y, w, 2, c); rect(x, y + h - 2, w, 2, c); rect(x, y, 2, h, c); rect(x + w - 2, y, 2, h, c);
  };
  draw(rect, frame);
  const raw = new Uint8Array((W + 1) * H);
  for (let j = 0; j < H; j += 1) raw.set(pixels.subarray(j * W, (j + 1) * W), j * (W + 1) + 1);
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, W);
  view.setUint32(4, H);
  header[8] = 8;
  header[9] = 3;
  const palette = new Uint8Array(PALETTE.length * 3);
  PALETTE.forEach((hex, i) => { for (let k = 0; k < 3; k += 1) palette[i * 3 + k] = parseInt(hex.slice(1 + k * 2, 3 + k * 2), 16); });
  const parts = [new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('PLTE', palette), chunk('IDAT', zlibStored(raw)), chunk('IEND', new Uint8Array())];
  const all = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) { all.set(part, at); at += part.length; }
  return `data:image/png;base64,${base64(all)}`;
}

/** A made-up app screen, with a red box round the part that is wrong. */
export function mockScreenshot(kind: 'login' | 'cart' | 'profile'): string {
  return png((rect, frame) => {
    rect(0, 0, W, H, 0);
    rect(0, 0, W, 16, 2);
    rect(10, 4, 40, 8, 0);
    if (kind === 'login') {
      rect(50, 28, 140, 10, 7);
      rect(50, 46, 140, 14, 1); frame(50, 46, 140, 14, 4);
      rect(50, 68, 140, 14, 1); frame(50, 68, 140, 14, 4);
      rect(50, 92, 140, 16, 2);
      // The on-screen keyboard hides the button.
      rect(0, 100, W, 50, 4);
      for (let row = 0; row < 3; row += 1) for (let key = 0; key < 9; key += 1) rect(8 + key * 25, 108 + row * 13, 21, 9, 1);
      frame(44, 86, 152, 28, 3);
    } else if (kind === 'cart') {
      for (let row = 0; row < 3; row += 1) {
        rect(14, 28 + row * 28, 36, 22, 1);
        rect(60, 32 + row * 28, 90, 6, 7);
        rect(60, 44 + row * 28, 60, 5, 4);
        rect(190, 36 + row * 28, 36, 8, 7);
      }
      rect(14, 118, 212, 24, 5);
      rect(24, 126, 60, 8, 7);
      rect(176, 126, 40, 8, 3);
      frame(170, 120, 52, 20, 3);
    } else {
      rect(20, 26, 40, 40, 1); frame(20, 26, 40, 40, 4);
      rect(74, 30, 110, 8, 7);
      rect(74, 46, 80, 6, 4);
      for (let row = 0; row < 4; row += 1) { rect(20, 78 + row * 16, 200, 10, 1); }
      rect(20, 78, 200, 10, 5); frame(20, 76, 200, 14, 3);
      rect(150, 136, 70, 10, 6);
    }
  });
}

/** A short, quiet tone that stands in for a recorded meeting. */
export function mockRecording(seconds = 3): Uint8Array {
  const rate = 8000;
  const samples = rate * seconds;
  const out = new Uint8Array(44 + samples);
  const view = new DataView(out.buffer);
  const tag = (at: number, value: string) => { for (let i = 0; i < value.length; i += 1) out[at + i] = value.charCodeAt(i); };
  tag(0, 'RIFF'); view.setUint32(4, 36 + samples, true); tag(8, 'WAVE'); tag(12, 'fmt ');
  view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate, true); view.setUint16(32, 1, true); view.setUint16(34, 8, true);
  tag(36, 'data'); view.setUint32(40, samples, true);
  for (let i = 0; i < samples; i += 1) out[44 + i] = 128 + Math.round(10 * Math.sin((2 * Math.PI * 330 * i) / rate));
  return out;
}
