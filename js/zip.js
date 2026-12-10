/* Minimal, dependency-free ZIP reader.
 * Reads only the central directory + the entries you ask for, so multi-GB
 * Instagram exports (with photos/videos) never have to be loaded into memory.
 * Supports stored (0) and deflate (8) entries and ZIP64.
 * Decompression uses the browser's native DecompressionStream('deflate-raw').
 */
(function (global) {
  'use strict';

  const SIG_EOCD = 0x06054b50;
  const SIG_EOCD64_LOC = 0x07064b50;
  const SIG_EOCD64 = 0x06064b50;
  const SIG_CDH = 0x02014b50;
  const SIG_LFH = 0x04034b50;

  async function dv(blob, start, end) {
    return new DataView(await blob.slice(start, end).arrayBuffer());
  }

  async function listEntries(file) {
    const tailLen = Math.min(file.size, 65535 + 22 + 20);
    const tailStart = file.size - tailLen;
    const tail = await dv(file, tailStart, file.size);
    let eocd = -1;
    for (let i = tail.byteLength - 22; i >= 0; i--) {
      if (tail.getUint32(i, true) === SIG_EOCD) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error(file.name + ' is not a ZIP file (or it is damaged / still downloading).');

    let count = tail.getUint16(eocd + 10, true);
    let cdSize = tail.getUint32(eocd + 12, true);
    let cdOffset = tail.getUint32(eocd + 16, true);

    if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
      const loc = eocd - 20;
      if (loc >= 0 && tail.getUint32(loc, true) === SIG_EOCD64_LOC) {
        const off = Number(tail.getBigUint64(loc + 8, true));
        const z = await dv(file, off, off + 56);
        if (z.getUint32(0, true) === SIG_EOCD64) {
          count = Number(z.getBigUint64(32, true));
          cdSize = Number(z.getBigUint64(40, true));
          cdOffset = Number(z.getBigUint64(48, true));
        }
      }
    }

    const cd = await dv(file, cdOffset, cdOffset + cdSize);
    const dec = new TextDecoder('utf-8');
    const entries = [];
    let p = 0;
    while (p + 46 <= cd.byteLength && cd.getUint32(p, true) === SIG_CDH) {
      const method = cd.getUint16(p + 10, true);
      let csize = cd.getUint32(p + 20, true);
      let usize = cd.getUint32(p + 24, true);
      const nlen = cd.getUint16(p + 28, true);
      const xlen = cd.getUint16(p + 30, true);
      const clen = cd.getUint16(p + 32, true);
      let offset = cd.getUint32(p + 42, true);
      const name = dec.decode(new Uint8Array(cd.buffer, cd.byteOffset + p + 46, nlen));

      let x = p + 46 + nlen;
      const xend = x + xlen;
      while (x + 4 <= xend) {
        const id = cd.getUint16(x, true);
        const sz = cd.getUint16(x + 2, true);
        if (id === 0x0001) {
          let q = x + 4;
          if (usize === 0xffffffff) { usize = Number(cd.getBigUint64(q, true)); q += 8; }
          if (csize === 0xffffffff) { csize = Number(cd.getBigUint64(q, true)); q += 8; }
          if (offset === 0xffffffff) { offset = Number(cd.getBigUint64(q, true)); q += 8; }
        }
        x += 4 + sz;
      }
      if (!name.endsWith('/')) entries.push({ name, method, csize, usize, offset, file });
      p = xend + clen;
    }
    return entries;
  }

  async function readText(entry) {
    const f = entry.file;
    const lh = await dv(f, entry.offset, entry.offset + 30);
    if (lh.getUint32(0, true) !== SIG_LFH) throw new Error('Bad local header for ' + entry.name);
    const start = entry.offset + 30 + lh.getUint16(26, true) + lh.getUint16(28, true);
    const blob = f.slice(start, start + entry.csize);
    if (entry.method === 0) return blob.text();
    if (entry.method === 8) {
      const stream = blob.stream().pipeThrough(new DecompressionStream('deflate-raw'));
      return new Response(stream).text();
    }
    throw new Error('Unsupported compression method ' + entry.method + ' in ' + entry.name);
  }

  global.MiniZip = { listEntries, readText };
})(typeof window !== 'undefined' ? window : globalThis);
