// node --test
import test from 'node:test';
import assert from 'node:assert/strict';
import '../data/books.js';
import '../js/core.js';

const C = globalThis.Core;
const all = C.listThemes(globalThis.BOOKS);
const keys = (...n) => n.map((i) => all[i].key);
const attempt = (round, r) => ({ a: Array.from({ length: 6 }, (_, i) => (i === round - 1 ? { d: '2026-12-01', r } : null)), m: null, s: false });

test('基礎データの件数が Excel の合計行と一致する', () => {
  const sum = (bookId, name) => all.filter((t) => t.book.id === bookId && t.subject.name === name)
    .reduce((a, { theme: t }) => [a[0] + t.h, a[1] + t.d, a[2] + t.n], [0, 0, 0]);
  assert.deepEqual(sum('sk-jinbun', '日本史'), [11, 26, 19]);
  assert.deepEqual(sum('sk-jinbun', '世界史'), [11, 22, 20]);
  assert.deepEqual(sum('sk-jinbun', '地理'), [11, 22, 33]);
  assert.deepEqual(sum('sk-jinbun', '思想'), [6, 12, 10]);
  assert.deepEqual(sum('sk-jinbun', '文学・芸術'), [6, 15, 8]);
  assert.deepEqual(sum('sk-shakai', '政治'), [14, 19, 36]);
  assert.deepEqual(sum('sk-shakai', '経済'), [14, 23, 44]);
  assert.deepEqual(sum('sk-shakai', '社会'), [7, 16, 8]);
  assert.equal(new Set(all.map((t) => t.key)).size, all.length);
});

test('所要時間 = Point × テーマ数 + 1問の時間 × 問題数', () => {
  const s = C.emptyState();
  // 日本史1（必修1 ダイヤ2 無印0）・2（1/2/2）
  const est = (scope) => C.estimate(C.collect(s, all, { themes: keys(0, 1), scope, round: 1, skip: true }), { q: 5, point: 15 });
  assert.equal(est('h').total, 2 * 15 + 2 * 5);
  assert.equal(est('hd').total, 2 * 15 + 6 * 5);
  assert.equal(est('all').total, 2 * 15 + 8 * 5);
  assert.equal(est('star').total, 0);
});

test('済み・理解済みは除かれ、終わったテーマの Point も数えない', () => {
  const s = C.emptyState();
  const k = all[0].key;
  s.recs[`${k}/h1`] = attempt(1, 'o');
  s.recs[`${k}/n1`] = { ...attempt(1, ''), m: '2026-12-02' };
  let rows = C.collect(s, all, { themes: [k], scope: 'all', round: 1, skip: true });
  assert.equal(rows[0].left, 1);
  rows = C.collect(s, all, { themes: [k], scope: 'all', round: 2, skip: true });
  assert.equal(rows[0].left, 2, '理解済みは 2 周目でも対象外');
  assert.equal(C.collect(s, all, { themes: [k], scope: 'all', round: 1, skip: false })[0].todo, 3);
  s.recs[`${k}/n2`] = attempt(1, 'x');
  assert.equal(C.estimate(C.collect(s, all, { themes: [k], scope: 'all', round: 1, skip: true }), { q: 5, point: 15 }).total, 0);
});

test('3周目 = 2周目で解けなかった（△）問題', () => {
  const s = C.emptyState();
  const k = all[1].key;
  s.recs[`${k}/n1`] = attempt(2, 'x');
  s.recs[`${k}/n2`] = attempt(2, 'o');
  s.recs[`${k}/n3`] = attempt(1, 'x');
  assert.equal(C.collect(s, all, { themes: [k], scope: 'miss', round: 3, skip: true })[0].total, 1);
  assert.deepEqual(C.collect(s, all, { themes: [k], scope: 'miss', round: 1, skip: true }), []);
});

test('ダイヤの番号を設定すると区分に反映される', () => {
  const s = C.emptyState();
  s.marks[all[1].key] = [2, 4];
  assert.deepEqual(C.questions(s, all[1]).map((q) => q.type).join(''), 'hndnd');
});

test('週ペース: 全テーマがちょうど1回ずつ割り当てられる', () => {
  const s = C.emptyState();
  for (const [n, end] of [[11, '2026-12-31'], [80, '2027-03-01'], [3, '2027-06-30'], [5, '2026-12-16']]) {
    const est = C.estimate(C.collect(s, all, { themes: all.slice(0, n).map((t) => t.key), scope: 'all', round: 1, skip: true }), { q: 5, point: 15 });
    const p = C.pace(est, '2026-12-16', end);
    assert.equal(p.schedule.flatMap((w) => w.rows).length, n);
    assert.equal(p.schedule.at(-1).to, end);
    assert.equal(p.schedule.at(-1).rows.at(-1), est.rows.at(-1));
  }
  const est = C.estimate(C.collect(s, all, { themes: all.slice(0, 8).map((t) => t.key), scope: 'h', round: 1, skip: true }), { q: 5, point: 15 });
  const p = C.pace(est, '2026-12-01', '2026-12-28');
  assert.equal(p.themesPerWeek, 2);
  assert.deepEqual(p.schedule.map((w) => w.rows.length), [2, 2, 2, 2]);
  assert.equal(C.pace(est, '2026-12-02', '2026-12-01'), null);
});

test('保存したペースの遅れ・先行', () => {
  const s = C.emptyState();
  const plan = { themes: keys(0, 1), scope: 'all', round: 1, start: '2026-12-01', end: '2026-12-08' }; // 8問 8日
  assert.equal(C.planStatus(s, all, plan, '2026-12-01').gap, 0);
  assert.equal(C.planStatus(s, all, plan, '2026-12-05').gap, -4);
  assert.equal(C.planStatus(s, all, plan, '2026-11-30').phase, 'before');
  assert.equal(C.planStatus(s, all, plan, '2026-12-08').phase, 'active');
  assert.equal(C.planStatus(s, all, plan, '2026-12-09').phase, 'over');
  for (const t of all.slice(0, 2)) for (const q of C.questions(s, t)) s.recs[q.key] = attempt(1, 'o');
  assert.equal(C.planStatus(s, all, plan, '2026-12-05').phase, 'done');
});

test('バックアップの検証', () => {
  assert.throws(() => C.normalize({ foo: 1 }));
  const s = C.emptyState();
  s.recs.x = attempt(1, 'o');
  s.books = [{ id: 'bad' }, globalThis.BOOKS[0]];
  const back = C.normalize(JSON.parse(JSON.stringify(s)));
  assert.equal(back.books.length, 1);
  assert.deepEqual(back.recs.x, s.recs.x);
  assert.equal(C.isDate('2026-02-30'), false);
});
