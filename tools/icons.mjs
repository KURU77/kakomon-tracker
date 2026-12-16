// マークシートの楕円をかたどったアイコンを作る: node tools/icons.mjs
import { deflateSync, crc32 } from 'node:zlib';
import { writeFileSync } from 'node:fs';

const BG = [15, 110, 99], PAPER = [247, 250, 249], INK = [38, 45, 47];

// 3つの楕円のうち、中央だけ塗りつぶす
function color(x, y) {
  for (const [cx, filled] of [[0.27, false], [0.5, true], [0.73, false]]) {
    const d = Math.hypot((x - cx) / 0.085, (y - 0.5) / 0.2);
    if (d <= 1) return filled ? INK : d > 0.74 ? PAPER : BG;
    if (filled && d <= 1.28) return PAPER;
  }
  return BG;
}

function png(size) {
  const S = 4; // 1画素を 4×4 に分けて縁をなめらかにする
  const rows = [];
  for (let y = 0; y < size; y++) {
    const row = Buffer.alloc(1 + size * 3);
    for (let x = 0; x < size; x++) {
      const sum = [0, 0, 0];
      for (let i = 0; i < S * S; i++) {
        color((x + ((i % S) + 0.5) / S) / size, (y + (Math.floor(i / S) + 0.5) / S) / size).forEach((v, k) => { sum[k] += v; });
      }
      sum.forEach((v, k) => { row[1 + x * 3 + k] = Math.round(v / (S * S)); });
    }
    rows.push(row);
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0);
  head.writeUInt32BE(size, 4);
  head[8] = 8; // 8bit
  head[9] = 2; // RGB
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', head), chunk('IDAT', deflateSync(Buffer.concat(rows), { level: 9 })), chunk('IEND', Buffer.alloc(0)),
  ]);
}

for (const [name, size] of [['icon-192', 192], ['icon-512', 512], ['apple-touch-icon', 180]]) {
  writeFileSync(new URL(`../icons/${name}.png`, import.meta.url), png(size));
}
