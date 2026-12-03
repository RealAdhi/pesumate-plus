// Pixel size of PNG / JPEG / GIF / BMP / WebP from the header bytes.
export function imageSize(u8) {
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  if (u8.length > 24 && u8[0] === 0x89 && u8[1] === 0x50) return { w: dv.getUint32(16), h: dv.getUint32(20) };
  if (u8.length > 10 && u8[0] === 0x47 && u8[1] === 0x49) return { w: dv.getUint16(6, true), h: dv.getUint16(8, true) };
  if (u8.length > 26 && u8[0] === 0x42 && u8[1] === 0x4d) return { w: dv.getInt32(18, true), h: Math.abs(dv.getInt32(22, true)) };
  if (u8.length > 4 && u8[0] === 0xff && u8[1] === 0xd8) {
    let i = 2;
    while (i + 9 < u8.length) {
      if (u8[i] !== 0xff) { i++; continue; }
      const m = u8[i + 1];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { w: dv.getUint16(i + 7), h: dv.getUint16(i + 5) };
      i += 2 + dv.getUint16(i + 2);
    }
  }
  if (u8.length > 30 && u8[8] === 0x57 && u8[9] === 0x45 && u8[12] === 0x56 && u8[13] === 0x50 && u8[14] === 0x38) {
    if (u8[15] === 0x20) return { w: dv.getUint16(26, true) & 0x3fff, h: dv.getUint16(28, true) & 0x3fff };
    if (u8[15] === 0x4c) { const b = dv.getUint32(21, true); return { w: (b & 0x3fff) + 1, h: ((b >> 14) & 0x3fff) + 1 }; }
  }
  return null;
}
