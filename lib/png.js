// Encodeur PNG minimal (sans dépendance) : agrandit une frame en pixels nets (nearest neighbour).
const zlib = require("zlib");
const { W, H, RGB, SCALE } = require("../public/shared.js");

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
function crc32(buf) { let c = 0xffffffff; for (let i = 0; i < buf.length; i++) c = CRC[(c ^ buf[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}

/** px : Uint8Array(W*H) d'index de palette → Buffer PNG (W*scale × H*scale, RGB). */
function framePng(px, scale = SCALE) {
  const w = W * scale, h = H * scale, rowLen = 1 + w * 3;
  const raw = Buffer.alloc(rowLen * h);
  for (let y = 0; y < H; y++) {
    const row = Buffer.alloc(rowLen); // filtre 0
    for (let x = 0; x < W; x++) {
      const c = RGB[px[y * W + x]];
      for (let k = 0; k < scale; k++) { const o = 1 + (x * scale + k) * 3; row[o] = c[0]; row[o + 1] = c[1]; row[o + 2] = c[2]; }
    }
    for (let k = 0; k < scale; k++) row.copy(raw, (y * scale + k) * rowLen);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr), chunk("IDAT", zlib.deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0)),
  ]);
}

module.exports = { framePng };
