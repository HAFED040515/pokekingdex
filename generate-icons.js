// 本地生成宝可梦风格 PNG 图标（不依赖网络），纯 Node 编码 PNG。
const zlib = require('zlib');
const fs = require('fs');
const path = require('path');

function crc32(buf) {
  let table = crc32.table;
  if (!table) {
    table = crc32.table = [];
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      table[n] = c >>> 0;
    }
  }
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) c = table[(c ^ buf[i]) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

function chunk(type, data) {
  const t = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data])));
  return Buffer.concat([len, t, data, crc]);
}

function encodePNG(size, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0); ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.alloc(size * (1 + size * 4));
  for (let y = 0; y < size; y++) {
    raw[y * (1 + size * 4)] = 0;
    rgba.copy(raw, y * (1 + size * 4) + 1, y * size * 4, (y + 1) * size * 4);
  }
  const idat = zlib.deflateSync(raw, { level: 6 });
  return Buffer.concat([sig, chunk('IHDR', ihdr), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
}

// 5x7 像素字体（数字）
const FONT = {
  '0': ['11110', '10001', '10011', '10101', '11001', '10001', '11110'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110']
};

// 画一张精灵球。withText=true 时在中心画 "30"。
function drawPokeBall(size, withText) {
  const px = Buffer.alloc(size * size * 4);
  const cx = size / 2, cy = size / 2;
  const R = size * 0.46;
  const band = Math.max(2, size * 0.05);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
      const d2 = dx * dx + dy * dy;
      const i = (y * size + x) * 4;
      if (d2 > R * R) continue; // 透明
      if (Math.abs(dy) <= band) { px[i] = 30; px[i + 1] = 35; px[i + 2] = 45; px[i + 3] = 255; continue; }
      if (dy < 0) { px[i] = 238; px[i + 1] = 28; px[i + 2] = 37; px[i + 3] = 255; }
      else { px[i] = 255; px[i + 1] = 255; px[i + 2] = 255; px[i + 3] = 255; }
    }
  }
  // 中心按钮（白底 + 黑环）
  const btn = size * 0.13;
  const ring = size * 0.023;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
      const d = Math.sqrt(dx * dx + dy * dy);
      const i = (y * size + x) * 4;
      if (d <= btn) {
        if (d <= btn - ring) { px[i] = 255; px[i + 1] = 255; px[i + 2] = 255; px[i + 3] = 255; }
        else { px[i] = 30; px[i + 1] = 35; px[i + 2] = 45; px[i + 3] = 255; }
      }
    }
  }
  if (withText) placeText(px, size, '30');
  return px;
}

// 在中心放置像素文字（黑色）
function placeText(px, size, text) {
  const scale = Math.max(2, Math.round(size / 90));
  const w = text.length * 5 * scale, h = 7 * scale;
  const startX = Math.round(size / 2 - w / 2);
  const startY = Math.round(size / 2 - h / 2);
  for (let ci = 0; ci < text.length; ci++) {
    const glyph = FONT[text[ci]];
    if (!glyph) continue;
    for (let gy = 0; gy < 7; gy++) {
      for (let gx = 0; gx < 5; gx++) {
        if (glyph[gy][gx] !== '1') continue;
        for (let sy = 0; sy < scale; sy++) {
          for (let sx2 = 0; sx2 < scale; sx2++) {
            const X = startX + ci * 5 * scale + gx * scale + sx2;
            const Y = startY + gy * scale + sy;
            if (X < 0 || Y < 0 || X >= size || Y >= size) continue;
            const i = (Y * size + X) * 4;
            px[i] = 30; px[i + 1] = 35; px[i + 2] = 45; px[i + 3] = 255;
          }
        }
      }
    }
  }
}

const outDir = path.join(__dirname, 'images');
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'icon.png'), encodePNG(256, drawPokeBall(256, true)));
fs.writeFileSync(path.join(outDir, 'pokeball.png'), encodePNG(256, drawPokeBall(256, false)));
console.log('generated images/icon.png and images/pokeball.png');