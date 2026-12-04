/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';
import mainSrc from '../src/main.ts?raw';
import {
  MAX_BYTES,
  MAX_EDGE,
  MAX_PIXELS,
  downloadFilename,
  fit,
  inspect,
  sanitizeFilenameStem,
  search,
  targetBytes,
  validateDimensions,
  type Format,
} from '../src/logic';

const text = new TextEncoder();

function png(width: number, height: number, animated = false) {
  const data = new Uint8Array(animated ? 65 : 45);
  const view = new DataView(data.buffer);
  data.set([137, 80, 78, 71, 13, 10, 26, 10]);
  view.setUint32(8, 13);
  data.set(text.encode('IHDR'), 12);
  view.setUint32(16, width);
  view.setUint32(20, height);
  if (animated) {
    view.setUint32(33, 8);
    data.set(text.encode('acTL'), 37);
  }
  data.set(text.encode('IEND'), animated ? 57 : 37);
  return data;
}

function jpeg(width: number, height: number, marker = 0xc0) {
  const data = new Uint8Array(14);
  const view = new DataView(data.buffer);
  data[0] = 0xff;
  data[1] = 0xd8;
  data[2] = 0xff;
  data[3] = marker;
  view.setUint16(4, 8);
  data[6] = 8;
  view.setUint16(7, height);
  view.setUint16(9, width);
  data[11] = 1;
  data[12] = 0xff;
  data[13] = 0xd9;
  return data;
}

function jpegWithDecoy(width: number, height: number) {
  const payload = Uint8Array.from([0xff, 0xc0, 0x00, 0x08, 0x08, 0x00, 0x01, 0x00, 0x01, 0x01]);
  const data = new Uint8Array(2 + 4 + payload.length + 10 + 2);
  const view = new DataView(data.buffer);
  data[0] = 0xff;
  data[1] = 0xd8;
  data[2] = 0xff;
  data[3] = 0xe1;
  view.setUint16(4, 2 + payload.length);
  data.set(payload, 6);
  const sof = 6 + payload.length;
  data[sof] = 0xff;
  data[sof + 1] = 0xc0;
  view.setUint16(sof + 2, 8);
  data[sof + 4] = 8;
  view.setUint16(sof + 5, height);
  view.setUint16(sof + 7, width);
  data[sof + 9] = 1;
  data[sof + 10] = 0xff;
  data[sof + 11] = 0xd9;
  return data;
}

function webpVp8x(width: number, height: number, flags = 0) {
  const data = new Uint8Array(30);
  const view = new DataView(data.buffer);
  data.set(text.encode('RIFF'));
  view.setUint32(4, 22, true);
  data.set(text.encode('WEBPVP8X'), 8);
  view.setUint32(16, 10, true);
  data[20] = flags;
  const w = width - 1;
  const h = height - 1;
  data[24] = w & 255;
  data[25] = (w >> 8) & 255;
  data[26] = (w >> 16) & 255;
  data[27] = h & 255;
  data[28] = (h >> 8) & 255;
  data[29] = (h >> 16) & 255;
  return data;
}

function webpVp8(width: number, height: number) {
  const data = new Uint8Array(30);
  const view = new DataView(data.buffer);
  data.set(text.encode('RIFF'));
  view.setUint32(4, 22, true);
  data.set(text.encode('WEBPVP8 '), 8);
  view.setUint32(16, 10, true);
  data[23] = 0x9d;
  data[24] = 0x01;
  data[25] = 0x2a;
  view.setUint16(26, width, true);
  view.setUint16(28, height, true);
  return data;
}

function webpVp8l(width: number, height: number, alpha = false) {
  const data = new Uint8Array(30);
  const view = new DataView(data.buffer);
  data.set(text.encode('RIFF'));
  view.setUint32(4, 22, true);
  data.set(text.encode('WEBPVP8L'), 8);
  view.setUint32(16, 5, true);
  data[20] = 0x2f;
  let bits = (width - 1) | ((height - 1) << 14);
  if (alpha) bits |= 1 << 28;
  view.setUint32(21, bits, true);
  return data;
}

function webpChunk(type: string) {
  const data = webpVp8x(2, 3);
  const extended = new Uint8Array(38);
  extended.set(data);
  const view = new DataView(extended.buffer);
  view.setUint32(4, 30, true);
  extended.set(text.encode(type), 30);
  view.setUint32(34, 0, true);
  return extended;
}

describe('image dimension bounds', () => {
  it('keeps the published byte, edge, and pixel caps', () => {
    expect(MAX_BYTES).toBe(20_000_000);
    expect(MAX_EDGE).toBe(16_384);
    expect(MAX_PIXELS).toBe(24_000_000);
    expect(targetBytes(1)).toBe(1_000);
    expect(targetBytes(20_000)).toBe(20_000_000);
  });

  it('accepts exact edge and pixel limits and rejects the next value', () => {
    const accepted: Array<[number, number]> = [
      [1, 1],
      [16_384, 1],
      [1, 16_384],
      [16_384, 1_464],
      [6_000, 4_000],
      [4_800, 5_000],
      [10_000, 2_400],
    ];
    for (const [width, height] of accepted) {
      expect(() => validateDimensions(width, height)).not.toThrow();
      expect(width * height).toBeLessThanOrEqual(MAX_PIXELS);
      expect(Math.max(width, height)).toBeLessThanOrEqual(MAX_EDGE);
    }
    const rejected: Array<[number, number, RegExp]> = [
      [0, 1, /invalid dimensions/],
      [1, 0, /invalid dimensions/],
      [-1, 1, /invalid dimensions/],
      [1, -5, /invalid dimensions/],
      [-0, 8, /invalid dimensions/],
      [1.5, 2, /invalid dimensions/],
      [2, 2.0001, /invalid dimensions/],
      [Number.NaN, 1, /invalid dimensions/],
      [1, Number.POSITIVE_INFINITY, /invalid dimensions/],
      [Number.MAX_SAFE_INTEGER, 1, /too large/],
      [16_385, 1, /too large/],
      [1, 16_385, /too large/],
      [16_384, 1_465, /too large/],
      [6_000, 4_001, /too large/],
      [4_800, 5_001, /too large/],
      [10_000, 2_401, /too large/],
      [24_000_000, 1, /too large/],
    ];
    for (const [width, height, message] of rejected) {
      expect(() => validateDimensions(width, height)).toThrow(message);
    }
  });
});

describe('zero, negative, and extreme scale', () => {
  it('rejects dimensions that would invert or become NaN', () => {
    const bad: Array<[number, number, number]> = [
      [0, 10, 10],
      [10, 0, 10],
      [0, 0, 1],
      [-100, -50, 10],
      [-10, 100, 50],
      [100, -1, 10],
      [Number.POSITIVE_INFINITY, 100, 10],
      [100, Number.NEGATIVE_INFINITY, 5],
      [Number.NaN, 100, 10],
      [100, Number.NaN, 10],
      [Number.NaN, Number.NaN, Number.NaN],
    ];
    for (const [width, height, cap] of bad) expect(() => fit(width, height, cap)).toThrow(/invalid dimensions/);
  });

  it('never upscales and keeps a positive finite scale at least 1px', () => {
    expect(fit(4_000, 3_000, 1_920)).toEqual([1_920, 1_440]);
    expect(fit(300, 400, 1_920)).toEqual([300, 400]);
    expect(fit(100, 50, 0)).toEqual([100, 50]);
    expect(fit(100, 50, -80)).toEqual([100, 50]);
    expect(fit(40, 20, Number.POSITIVE_INFINITY)).toEqual([40, 20]);
    expect(fit(1, 1_000_000, 1)).toEqual([1, 1]);
    expect(fit(8, 4, 0.1)).toEqual([1, 1]);
    expect(fit(1.5, 100, 10)).toEqual([1, 10]);
    const huge = fit(Number.MAX_SAFE_INTEGER, 4, 10);
    expect(huge[0]).toBeGreaterThanOrEqual(1);
    expect(huge[0]).toBeLessThanOrEqual(10);
    expect(huge[1]).toBeGreaterThanOrEqual(1);
    expect(huge[1]).toBeLessThanOrEqual(10);
    for (const [width, height, cap] of [[4_000, 3_000, 1_920], [7, 9, 0], [16_384, 1_464, 8_000], [2, 2, 2]] as const) {
      const once = fit(width, height, cap);
      expect(fit(once[0], once[1], cap)).toEqual(once);
      expect(once[0]).toBeGreaterThanOrEqual(1);
      expect(once[1]).toBeGreaterThanOrEqual(1);
      expect(once[0]).toBeLessThanOrEqual(width);
      expect(once[1]).toBeLessThanOrEqual(height);
      if (cap > 0) expect(Math.max(...once)).toBeLessThanOrEqual(cap);
    }
  });

  it('refuses to encode NaN dimensions for a bad target or a bad source size', async () => {
    await expect(search(async () => new Blob([new Uint8Array(1)]), Number.NaN, 10, 1_000, 'image/jpeg', 0)).rejects.toThrow(/invalid dimensions/);
    await expect(search(async () => new Blob([new Uint8Array(1)]), 0, 10, 1_000, 'image/jpeg', 0)).rejects.toThrow(/invalid dimensions/);
    await expect(search(async () => new Blob([new Uint8Array(1)]), -5, 10, 1_000, 'image/jpeg', 0)).rejects.toThrow(/invalid dimensions/);
    for (const target of [Number.NaN, Number.POSITIVE_INFINITY, -1, -0, 0, 1]) {
      const seen: Array<[number, number]> = [];
      const result = await search(async (width, height) => {
        seen.push([width, height]);
        return new Blob([new Uint8Array(80)]);
      }, 16, 12, target, 'image/jpeg', 0);
      expect(seen.length).toBeGreaterThan(0);
      expect(seen.length).toBeLessThanOrEqual(16);
      for (const [width, height] of seen) {
        expect(Number.isInteger(width)).toBe(true);
        expect(Number.isInteger(height)).toBe(true);
        expect(width).toBeGreaterThanOrEqual(1);
        expect(height).toBeGreaterThanOrEqual(1);
      }
      expect(result.width).toBeGreaterThanOrEqual(1);
      expect(result.height).toBeGreaterThanOrEqual(1);
    }
  });

  it('stays inside an integer cap and does not grow when the cap is zero, negative, or NaN', async () => {
    const capped: Array<[number, number]> = [];
    const result = await search(async (width, height) => {
      capped.push([width, height]);
      return new Blob([new Uint8Array(width * height)]);
    }, 800, 600, 2_000, 'image/png', 320);
    expect(capped[0]).toEqual(fit(800, 600, 320));
    for (const [width, height] of capped) {
      expect(Math.max(width, height)).toBeLessThanOrEqual(320);
      expect(width).toBeLessThanOrEqual(800);
      expect(height).toBeLessThanOrEqual(600);
      expect(inspect(png(width, height))).toEqual({ format: 'image/png', width, height });
    }
    expect(Math.max(result.width, result.height)).toBeLessThanOrEqual(320);

    for (const cap of [0, -1, Number.NaN]) {
      const seen: Array<[number, number]> = [];
      await search(async (width, height) => {
        seen.push([width, height]);
        return new Blob([new Uint8Array(10)]);
      }, 30, 20, 1_000, 'image/jpeg', cap);
      expect(seen).toEqual([[30, 20]]);
    }
  });
});

describe('MIME and magic-byte validation', () => {
  it('trusts the signature when the claimed MIME disagrees', () => {
    const accepted: Array<{ bytes: Uint8Array; claimed: string; format: Format; width: number; height: number }> = [
      { bytes: jpeg(4, 5), claimed: 'image/png', format: 'image/jpeg', width: 4, height: 5 },
      { bytes: png(4, 5), claimed: 'image/jpeg', format: 'image/png', width: 4, height: 5 },
      { bytes: webpVp8x(4, 5), claimed: 'image/gif', format: 'image/webp', width: 4, height: 5 },
      { bytes: webpVp8(6, 7), claimed: 'image/png', format: 'image/webp', width: 6, height: 7 },
      { bytes: webpVp8l(8, 9, true), claimed: 'image/jpeg', format: 'image/webp', width: 8, height: 9 },
    ];
    for (const row of accepted) {
      expect(row.claimed).not.toBe(row.format);
      expect(inspect(row.bytes)).toEqual({ format: row.format, width: row.width, height: row.height });
    }
  });

  it('round-trips boundary dimensions through PNG, JPEG, and WebP headers', () => {
    const samples: Array<[number, number]> = [
      [1, 1],
      [2, 3],
      [640, 480],
      [16_384, 1],
      [16_384, 1_464],
      [6_000, 4_000],
    ];
    for (const [width, height] of samples) {
      expect(inspect(png(width, height))).toEqual({ format: 'image/png', width, height });
      expect(inspect(jpeg(width, height))).toEqual({ format: 'image/jpeg', width, height });
      expect(inspect(jpeg(width, height, 0xc2))).toEqual({ format: 'image/jpeg', width, height });
      expect(inspect(webpVp8x(width, height))).toEqual({ format: 'image/webp', width, height });
      expect(inspect(webpVp8l(width, height))).toEqual({ format: 'image/webp', width, height });
      if (width <= 16_383 && height <= 16_383) {
        expect(inspect(webpVp8(width, height))).toEqual({ format: 'image/webp', width, height });
      }
      const [fittedWidth, fittedHeight] = fit(width, height, 800);
      expect(inspect(png(fittedWidth, fittedHeight))).toEqual({ format: 'image/png', width: fittedWidth, height: fittedHeight });
    }
  });

  it('reads a JPEG subarray at a non-zero byte offset and ignores decoy markers', () => {
    const image = jpeg(12, 8);
    const padded = new Uint8Array(10 + image.length);
    padded.set(image, 10);
    expect(inspect(padded.subarray(10))).toEqual({ format: 'image/jpeg', width: 12, height: 8 });
    expect(() => inspect(padded)).toThrow(/Unsupported/);
    expect(inspect(jpegWithDecoy(40, 30))).toEqual({ format: 'image/jpeg', width: 40, height: 30 });
    const extra = text.encode('<script>alert(1)</script>');
    const trailed = new Uint8Array(image.length + extra.length);
    trailed.set(image);
    trailed.set(extra, image.length);
    expect(inspect(trailed)).toEqual({ format: 'image/jpeg', width: 12, height: 8 });
  });

  it('masks VP8 scale bits and still reads a padded odd chunk before VP8X', () => {
    const scaled = webpVp8(1, 1);
    const view = new DataView(scaled.buffer);
    view.setUint16(26, 0x4001, true);
    expect(inspect(scaled)).toEqual({ format: 'image/webp', width: 1, height: 1 });

    const data = new Uint8Array(40);
    const webp = new DataView(data.buffer);
    data.set(text.encode('RIFF'));
    webp.setUint32(4, 32, true);
    data.set(text.encode('WEBPICCP'), 8);
    webp.setUint32(16, 1, true);
    data[20] = 0x61;
    data.set(text.encode('VP8X'), 22);
    webp.setUint32(26, 10, true);
    data[34] = 9;
    data[37] = 19;
    expect(inspect(data)).toEqual({ format: 'image/webp', width: 10, height: 20 });
  });

  it('rejects animation, truncation, wrong case, and foreign signatures', () => {
    expect(() => inspect(png(2, 3, true))).toThrow(/Animated/);
    expect(() => inspect(webpVp8x(2, 3, 2))).toThrow(/Animated/);
    expect(() => inspect(webpChunk('ANMF'))).toThrow(/Animated/);
    expect(() => inspect(webpChunk('ANIM'))).toThrow(/Animated/);
    expect(() => inspect(png(0, 1))).toThrow(/invalid dimensions/);
    expect(() => inspect(png(24_000, 100))).toThrow(/too large/);
    expect(() => inspect(jpeg(1, 0))).toThrow(/invalid dimensions/);
    expect(() => inspect(jpeg(65_535, 1))).toThrow(/too large/);
    expect(() => inspect(webpVp8x(16_385, 1))).toThrow(/too large/);
    expect(() => inspect(png(2, 2).subarray(0, 36))).toThrow(/Unsupported/);
    expect(() => inspect(webpVp8x(2, 2).subarray(0, 29))).toThrow(/Unsupported/);

    const lowered = png(2, 2);
    lowered[12] = 'i'.charCodeAt(0);
    expect(() => inspect(lowered)).toThrow(/Unsupported/);
    const lowerWebp = webpVp8x(2, 2);
    lowerWebp[8] = 'w'.charCodeAt(0);
    expect(() => inspect(lowerWebp)).toThrow(/Unsupported/);

    const brokenStart = webpVp8(4, 4);
    brokenStart[23] = 0;
    expect(() => inspect(brokenStart)).toThrow(/invalid dimensions/);

    const foreign: Uint8Array[] = [
      new Uint8Array(),
      Uint8Array.from([0xff]),
      Uint8Array.from([0xff, 0xd8]),
      Uint8Array.from([0xff, 0xd8, 0xff, 0xd9]),
      Uint8Array.from([0xff, 0xd8, 0xff, 0xd8, 0xff, 0xc0, 0x00, 0x08, 0x08, 0x00, 0x0a, 0x00, 0x14, 0x01, 0xff, 0xd9]),
      Uint8Array.from([0xef, 0xbb, 0xbf, ...png(1, 1)]),
      Uint8Array.from([0xff, 0xfe, 0x50, 0x00, 0x4e, 0x00]),
      text.encode('GIF89a'),
      text.encode('BM'),
      Uint8Array.from([0x49, 0x49, 0x2a, 0x00]),
      text.encode('%PDF-1.7'),
      Uint8Array.from([0x50, 0x4b, 0x03, 0x04]),
      Uint8Array.from([0x4d, 0x5a, 0x90, 0x00]),
      Uint8Array.from([0x7f, 0x45, 0x4c, 0x46]),
      Uint8Array.from([0x00, 0x00, 0x00, 0x0c, 0x6a, 0x50, 0x20, 0x20]),
      text.encode('ftypheic'),
      text.encode('<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
      text.encode('<!DOCTYPE html><img src=x>'),
      text.encode('RIFF....WAVE'),
      text.encode('\uFFFD\uFEFFPNG'),
    ];
    for (const bytes of foreign) expect(() => inspect(bytes)).toThrow(/Unsupported/);

    const flood = new Uint8Array(8_192);
    flood[0] = 0xff;
    flood[1] = 0xd8;
    flood.fill(0xff, 2);
    expect(() => inspect(flood)).toThrow(/Unsupported/);
  });
});

describe('filename sanitization', () => {
  it('preserves ordinary unicode names and forces the output extension', () => {
    expect(sanitizeFilenameStem('holiday.JPEG')).toBe('holiday');
    expect(sanitizeFilenameStem('my.backup.webp')).toBe('my.backup');
    expect(sanitizeFilenameStem('noext')).toBe('noext');
    expect(downloadFilename('transparent.png', 200, 'image/png')).toBe('transparent-shrink-200kb.png');
    expect(downloadFilename('photo.jpg', 200, 'image/jpeg')).toBe('photo-shrink-200kb.jpg');
    expect(downloadFilename('Café 写真.png', 20, 'image/webp')).toBe('Café 写真-shrink-20kb.webp');
    expect(sanitizeFilenameStem('Cafe\u0301.png')).toBe('Cafe\u0301');
    expect(downloadFilename('фото.jpg', 50, 'image/png')).toBe('фото-shrink-50kb.png');
    expect(downloadFilename('🏖.jpg', 10, 'image/jpeg')).toBe('🏖-shrink-10kb.jpg');
    expect(downloadFilename('report.pdf.exe', 10, 'image/png')).toBe('report.pdf-shrink-10kb.png');
    expect(downloadFilename('image.exe.jpg', 10, 'image/webp')).toBe('image.exe-shrink-10kb.webp');
  });

  it('strips paths, controls, bidi overrides, and illegal filename characters', () => {
    const cases: Array<[string, string]> = [
      ['../secret.jpg', 'secret'],
      ['..\\secret.jpg', 'secret'],
      ['/etc/passwd.jpg', 'passwd'],
      ['C:\\Windows\\System32\\config.jpg', 'config'],
      ['foo/../../bar.jpg', 'bar'],
      ['foo\\bar/baz.jpg', 'baz'],
      ['a\u0000b.jpg', 'ab'],
      ['a\nb.jpg', 'ab'],
      ['a\r\nb.jpg', 'ab'],
      ['safe\u202Egpj.jpg', 'safegpj'],
      ['a\u2028b.jpg', 'ab'],
      ['a\u200Bb.jpg', 'ab'],
      ['\uFEFFphoto.jpg', 'photo'],
      ['a:b*c?.jpg', 'abc'],
      ['a"b<c>d|e.jpg', 'abcde'],
      ['photo .jpg', 'photo'],
      ['  Café.jpg', 'Café'],
    ];
    for (const [name, stem] of cases) {
      expect(sanitizeFilenameStem(name)).toBe(stem);
      const saved = downloadFilename(name, 10, 'image/jpeg');
      expect(saved).toBe(`${stem}-shrink-10kb.jpg`);
      for (const bad of ['/', '\\', '\0', '\n', '\r', '\u202E', '\u2028', '\u200B', '"', '<', '>', '|', ':', '*', '?']) {
        expect(saved.includes(bad)).toBe(false);
      }
    }
  });

  it('falls back when the stem is empty and ignores raw target spellings', () => {
    for (const name of ['', '.', '.jpg', '..', '...', '   ', '///', '***', '\0.jpg', '   .png', '....png']) {
      expect(downloadFilename(name, 1, 'image/jpeg')).toBe('photo-shrink-1kb.jpg');
    }
    expect(downloadFilename('a.jpg', Number('100\n'), 'image/jpeg')).toBe('a-shrink-100kb.jpg');
    expect(downloadFilename('a.jpg', Number('1e2'), 'image/jpeg')).toBe('a-shrink-100kb.jpg');
    expect(downloadFilename('a.jpg', Number('0x64'), 'image/jpeg')).toBe('a-shrink-100kb.jpg');
    expect(downloadFilename('a.jpg', Number(' 200 '), 'image/jpeg')).toBe('a-shrink-200kb.jpg');
    expect(downloadFilename(`${'a'.repeat(200)}.png`, 1, 'image/png')).toBe(`${'a'.repeat(80)}-shrink-1kb.png`);
    for (const kb of [0, -1, 0.5, 20_001, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => downloadFilename('a.jpg', kb, 'image/jpeg')).toThrow(/whole-number target/);
    }
  });

  it('wires the download attribute through the sanitizer and keeps the visible name as text', () => {
    expect(mainSrc).toContain('downloadFilename(selected.file.name, target / 1000, output)');
    expect(mainSrc).not.toContain('file.name.replace');
    expect(mainSrc).toContain("el('filename').textContent = file.name");
    expect(mainSrc).not.toContain('innerHTML');
  });
});
