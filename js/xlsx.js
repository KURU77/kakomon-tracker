/* 依存なしの小さな .xlsx 読み取り。ブラウザ（アプリ内の取り込み）と Node（tools/build-data.mjs）で共用。 */
(function (root) {
  'use strict';

  async function inflate(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  async function unzip(buffer) {
    const u8 = new Uint8Array(buffer);
    const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let end = u8.length - 22;
    while (end >= 0 && dv.getUint32(end, true) !== 0x06054b50) end--;
    if (end < 0) throw new Error('Excel（.xlsx）ファイルとして読み取れませんでした。');
    const count = dv.getUint16(end + 10, true);
    let p = dv.getUint32(end + 16, true);
    const entries = new Map();
    for (let i = 0; i < count; i++) {
      const method = dv.getUint16(p + 10, true);
      const size = dv.getUint32(p + 20, true);
      const nameLen = dv.getUint16(p + 28, true);
      const skip = dv.getUint16(p + 30, true) + dv.getUint16(p + 32, true);
      const offset = dv.getUint32(p + 42, true);
      const name = new TextDecoder().decode(u8.subarray(p + 46, p + 46 + nameLen));
      entries.set(name, { method, size, offset });
      p += 46 + nameLen + skip;
    }
    return async (name) => {
      const e = entries.get(name);
      if (!e) return '';
      const start = e.offset + 30 + dv.getUint16(e.offset + 26, true) + dv.getUint16(e.offset + 28, true);
      const raw = u8.slice(start, start + e.size);
      return new TextDecoder().decode(e.method === 0 ? raw : await inflate(raw));
    };
  }

  const unescapeXml = (s) => s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');

  // <rPh> はふりがな。本文に混ざらないよう先に取り除く。
  const plainText = (xml) => unescapeXml(
    [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => m[1]).join('')
  ).trim();

  const attr = (tag, name) => {
    const m = tag.match(new RegExp('(?:^|\\s)' + name + '="([^"]*)"'));
    return m ? unescapeXml(m[1]) : '';
  };

  /** 全シートを [{ name, rows: [{ A: '…', B: '…' }] }] で返す */
  async function readWorkbook(buffer) {
    const read = await unzip(buffer);
    const strings = [...(await read('xl/sharedStrings.xml')).matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => plainText(m[1]));
    const rels = new Map();
    for (const m of (await read('xl/_rels/workbook.xml.rels')).matchAll(/<Relationship\s([^>]*)>/g)) {
      rels.set(attr(m[1], 'Id'), attr(m[1], 'Target').replace(/^\/?(xl\/)?/, 'xl/'));
    }
    const sheets = [];
    for (const m of (await read('xl/workbook.xml')).matchAll(/<sheet\s([^>]*)>/g)) {
      const xml = await read(rels.get(attr(m[1], 'r:id')));
      const rows = [];
      for (const r of xml.matchAll(/<row\b[^>]*>([\s\S]*?)<\/row>/g)) {
        const row = {};
        for (const c of r[1].matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
          if (!c[2]) continue;
          const type = attr(c[1], 't');
          const v = c[2].match(/<v[^>]*>([\s\S]*?)<\/v>/);
          let value = v ? unescapeXml(v[1]) : '';
          if (type === 's') value = strings[+value] || '';
          if (type === 'inlineStr') value = plainText(c[2]);
          row[attr(c[1], 'r').replace(/\d+/g, '')] = value.trim();
        }
        rows.push(row);
      }
      sheets.push({ name: attr(m[1], 'name'), rows });
    }
    return sheets;
  }

  /**
   * 「テーマ / 題目 / 必修問題数 / ダイヤ問題数 / 無印問題数 / 総問題数」の見出しを持つシートを
   * 科目として読み取る。見出しのないシート（条件と想定時間 など）は対象外。
   */
  function toSubjects(sheets) {
    const subjects = [];
    const warnings = [];
    for (const sheet of sheets) {
      const head = sheet.rows[0] || {};
      const col = (word) => Object.keys(head).find((k) => head[k].includes(word));
      const c = { no: col('テーマ'), title: col('題目'), h: col('必修'), d: col('ダイヤ'), n: col('無印'), all: col('総問題') };
      if (!c.title || !c.h || !c.d || !c.n) continue;
      const themes = [];
      for (const row of sheet.rows.slice(1)) {
        const title = row[c.title];
        if (!title) continue; // 合計行・空行
        const num = (k) => {
          const x = Number(row[k] || 0);
          if (!Number.isInteger(x) || x < 0 || x > 500) throw new Error(`${sheet.name}「${title}」の問題数が正しくありません（${row[k]}）。`);
          return x;
        };
        const theme = { no: Number(row[c.no]) || themes.length + 1, title, h: num(c.h), d: num(c.d), n: num(c.n) };
        if (themes.some((t) => t.no === theme.no)) throw new Error(`${sheet.name} のテーマ番号 ${theme.no} が重複しています。`);
        const sum = theme.h + theme.d + theme.n;
        if (c.all && row[c.all] && Number(row[c.all]) !== sum) {
          warnings.push(`${sheet.name} テーマ${theme.no}「${title}」: 内訳の合計 ${sum} と総問題数 ${row[c.all]} が一致しません`);
        }
        themes.push(theme);
      }
      if (themes.length) subjects.push({ name: sheet.name, themes });
    }
    if (!subjects.length) throw new Error('「題目・必修問題数・ダイヤ問題数・無印問題数」の見出しを持つシートが見つかりませんでした。');
    return { subjects, warnings };
  }

  root.Xlsx = { readWorkbook, toSubjects };
})(globalThis);
