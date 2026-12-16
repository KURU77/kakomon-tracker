// 基礎データの Excel から data/books.js を作る。
//   node tools/build-data.mjs <Excelのあるフォルダ>
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import '../js/xlsx.js';

// 参考書を増やすときはここに 1 行足す。id は記録のキーになるので、後から変えないこと。
const SOURCES = [
  { id: 'sk-jinbun', file: '新スーパー過去問ゼミ 人文科学.xlsx', title: '新スーパー過去問ゼミ 人文科学', short: '人文科学', publisher: '実務教育出版', edition: '2026年9月10日 初版' },
  { id: 'sk-shakai', file: '新スーパー過去問ゼミ 社会科学.xlsx', title: '新スーパー過去問ゼミ 社会科学', short: '社会科学', publisher: '実務教育出版', edition: '2026年9月10日 初版' },
];

const dir = process.argv[2];
if (!dir) {
  console.error('使い方: node tools/build-data.mjs <Excelのあるフォルダ>');
  process.exit(1);
}
const books = [];
for (const { file, ...meta } of SOURCES) {
  const { subjects, warnings } = globalThis.Xlsx.toSubjects(await globalThis.Xlsx.readWorkbook(await readFile(join(dir, file))));
  warnings.forEach((w) => console.warn('注意:', w));
  books.push({ ...meta, subjects });
  for (const s of subjects) {
    const sum = (k) => s.themes.reduce((a, t) => a + t[k], 0);
    console.log(`${meta.short} / ${s.name}: ${s.themes.length}テーマ 必修${sum('h')} ダイヤ${sum('d')} 無印${sum('n')}`);
  }
}
const json = JSON.stringify(books, null, 1).replace(/\{\s*"no"[^}]*\}/g, (m) => m.replace(/\s*\n\s*/g, ' '));
await writeFile(new URL('../data/books.js', import.meta.url), `// tools/build-data.mjs が生成。手で編集しない。\nglobalThis.BOOKS = ${json};\n`);
