/* 画面に依存しない計算。test/core.test.mjs からも読み込む。 */
(function (root) {
  'use strict';
  const ROUNDS = 6;
  const DAY = 86400000;

  // ---- 日付（'YYYY-MM-DD'。時差の影響を受けないよう UTC で計算） ----
  const toTime = (s) => Date.parse(s + 'T00:00:00Z');
  const addDays = (s, n) => new Date(toTime(s) + n * DAY).toISOString().slice(0, 10);
  const diffDays = (from, to) => Math.round((toTime(to) - toTime(from)) / DAY);
  const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)
    && !Number.isNaN(toTime(s)) && new Date(toTime(s)).toISOString().slice(0, 10) === s;
  function today(d = new Date()) {
    const p = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
  }

  // ---- 保存データ ----
  const emptyState = () => ({
    version: 1,
    recs: {},    // 問題キー → { a: [{d,r}|null ×6], m: 理解した日|null, s: ★指定 }
                 //   r は 'o'=○解けた / 'x'=△解けなかった / ''=結果なし（以前の版の記録）
    marks: {},   // テーマキー → ダイヤの No. の配列（未設定なら仮の並び）
    books: [],   // アプリ内で取り込んだ参考書
    plans: [],   // 保存したペース
    events: [],  // 予定・目標
    goal: { exam: '国家公務員総合職試験（大卒程度・教養区分）', date: '', target: '', policy: '' },
    time: { q: 5, point: 15, daily: 60, miss: 40 },
  });

  const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x);

  /** 保存・バックアップの内容を検証して、欠けた項目を補う。形が違えば例外。 */
  function normalize(raw) {
    if (!isObj(raw) || raw.version !== 1 || !isObj(raw.recs)) throw new Error('このアプリのバックアップではないようです。');
    const s = emptyState();
    for (const [k, v] of Object.entries(raw.recs)) {
      if (!isObj(v)) continue;
      const a = Array.from({ length: ROUNDS }, (_, i) => {
        const x = Array.isArray(v.a) ? v.a[i] : null;
        return isObj(x) && isDate(x.d) ? { d: x.d, r: x.r === 'o' || x.r === 'x' ? x.r : '' } : null;
      });
      const rec = { a, m: isDate(v.m) ? v.m : null, s: !!v.s };
      if (!isEmptyRec(rec)) s.recs[k] = rec;
    }
    if (isObj(raw.marks)) {
      for (const [k, v] of Object.entries(raw.marks)) if (Array.isArray(v)) s.marks[k] = v.filter(Number.isInteger);
    }
    if (Array.isArray(raw.books)) s.books = raw.books.filter(isBook);
    if (Array.isArray(raw.plans)) {
      s.plans = raw.plans.filter((p) => isObj(p) && isDate(p.start) && isDate(p.end) && Array.isArray(p.themes))
        .map((p) => ({ ...p, id: String(p.id), name: String(p.name || ''), round: clamp(Math.round(p.round), 1, ROUNDS, 1), themes: p.themes.map(String), qs: Array.isArray(p.qs) ? p.qs.map(String) : null }));
    }
    if (Array.isArray(raw.events)) {
      s.events = raw.events.filter((e) => isObj(e) && isDate(e.date))
        .map((e) => ({ id: String(e.id), date: e.date, title: String(e.title || ''), note: String(e.note || ''), done: !!e.done }));
    }
    if (isObj(raw.goal)) for (const k of Object.keys(s.goal)) if (typeof raw.goal[k] === 'string') s.goal[k] = raw.goal[k];
    if (s.goal.date && !isDate(s.goal.date)) s.goal.date = '';
    if (isObj(raw.time)) for (const k of Object.keys(s.time)) if (Number.isFinite(raw.time[k]) && raw.time[k] >= 0) s.time[k] = raw.time[k];
    return s;
  }

  const count = (x) => Number.isInteger(x) && x >= 0 && x <= 500;
  const isBook = (b) => isObj(b) && typeof b.id === 'string' && typeof b.title === 'string' && Array.isArray(b.subjects)
    && b.subjects.every((s) => isObj(s) && typeof s.name === 'string' && Array.isArray(s.themes)
      && s.themes.every((t) => isObj(t) && Number.isFinite(t.no) && typeof t.title === 'string' && count(t.h) && count(t.d) && count(t.n)));

  const clamp = (x, lo, hi, dflt) => (Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : dflt);

  // ---- 問題 ----
  const themeKey = (book, subject, theme) => `${book.id}|${subject.name}|${theme.no}`;

  /** 全参考書のテーマを本の順に並べたもの */
  function listThemes(books) {
    return books.flatMap((book) => book.subjects.flatMap((subject) =>
      subject.themes.map((theme) => ({ key: themeKey(book, subject, theme), book, subject, theme }))));
  }

  // 基礎データにあるのは個数だけなので、ダイヤの番号は未設定なら先頭から仮に割り当てる
  const diamonds = (state, t) => state.marks[t.key] || Array.from({ length: t.theme.d }, (_, i) => i + 1);

  /** テーマの問題一覧。type: h=必修 / d=ダイヤ / n=無印 */
  function questions(state, t) {
    const { h, d, n } = t.theme;
    const dia = new Set(diamonds(state, t));
    const list = [];
    for (let i = 1; i <= h; i++) list.push({ key: `${t.key}/h${i}`, label: h > 1 ? `必修${i}` : '必修', type: 'h' });
    for (let i = 1; i <= d + n; i++) list.push({ key: `${t.key}/n${i}`, label: `No.${i}`, no: i, type: dia.has(i) ? 'd' : 'n' });
    return list;
  }

  const NO_REC = Object.freeze({ a: Object.freeze([null, null, null, null, null, null]), m: null, s: false });
  const rec = (state, key) => state.recs[key] || NO_REC;
  const isEmptyRec = (r) => !r.m && !r.s && r.a.every((x) => !x);
  /** その周を終えたか。「理解済み」はやり直し不要なので、どの周でも終わった扱い */
  const isDone = (r, round) => !!(r.m || r.a[round - 1]);

  const SCOPES = {
    h: '必修のみ',
    hd: '必修＋ダイヤ',
    all: 'すべて（必修＋ダイヤ＋無印）',
    star: '★指定した問題のみ',
    miss: '前の周で解けなかった問題（△）のみ',
  };

  function inScope(scope, q, r, round) {
    switch (scope) {
      case 'h': return q.type === 'h';
      case 'hd': return q.type !== 'n';
      case 'all': return true;
      case 'star': return r.s;
      case 'miss': return round > 1 && r.a[round - 2]?.r === 'x';
      default: return false;
    }
  }

  /**
   * 選んだテーマ × 区分 × 周 の問題を集める。
   * sel = { themes: [テーマキー], scope, round, skip: 済みを除く, qs?: 問題キーの固定リスト }
   */
  function collect(state, all, sel) {
    const chosen = new Set(sel.themes);
    const fixed = sel.qs ? new Set(sel.qs) : null;
    const rows = [];
    for (const t of all) {
      if (!chosen.has(t.key)) continue;
      const target = questions(state, t).filter((q) => (fixed ? fixed.has(q.key) : inScope(sel.scope, q, rec(state, q.key), sel.round)));
      const left = target.filter((q) => !isDone(rec(state, q.key), sel.round));
      const todo = sel.skip ? left : target;
      if (target.length) rows.push({ t, total: target.length, left: left.length, todo: todo.length });
    }
    return rows;
  }

  /** 所要時間（分）。Point は、解く問題が残っているテーマだけ数える */
  function estimate(rows, { q, point }) {
    const active = rows.filter((r) => r.todo > 0)
      .map((r) => ({ ...r, minutes: point + r.todo * q }));
    const nQ = active.reduce((a, r) => a + r.todo, 0);
    return { rows: active, themes: active.length, questions: nQ, pointMin: active.length * point, questionMin: nQ * q, total: active.length * point + nQ * q };
  }

  /** 期間内に終えるためのペース。start・end は両方とも含む */
  function pace(est, start, end) {
    const days = diffDays(start, end) + 1;
    if (!(days > 0 && days <= 3660)) return null;
    const weeks = days / 7;
    const n = est.rows.length;
    const plan = [];
    est.rows.forEach((row, i) => {
      // i 番目のテーマを終える日を期間に均等に割り振り、その日が属する週に入れる
      const w = Math.floor((Math.ceil(((i + 1) * days) / n) - 1) / 7);
      (plan[w] ||= []).push(row);
    });
    const schedule = Array.from({ length: Math.ceil(weeks) }, (_, w) => {
      const rows = plan[w] || [];
      const from = addDays(start, w * 7);
      const to = addDays(start, Math.min(days, (w + 1) * 7) - 1);
      return { from, to, rows, questions: rows.reduce((a, r) => a + r.todo, 0), minutes: rows.reduce((a, r) => a + r.minutes, 0) };
    });
    return { days, weeks, themesPerWeek: n / weeks, questionsPerWeek: est.questions / weeks, questionsPerDay: est.questions / days, minutesPerWeek: est.total / weeks, minutesPerDay: est.total / days, schedule };
  }

  /** 保存したペースの進み具合 */
  function planStatus(state, all, plan, now) {
    const rows = collect(state, all, { ...plan, skip: true });
    const total = rows.reduce((a, r) => a + r.total, 0);
    const left = rows.reduce((a, r) => a + r.left, 0);
    const days = diffDays(plan.start, plan.end) + 1;
    const elapsed = clamp(diffDays(plan.start, now), 0, days, 0); // 昨日までに過ぎた日数
    const expected = Math.floor((total * elapsed) / days);
    const daysLeft = diffDays(now < plan.start ? plan.start : now, plan.end) + 1;
    const themesLeft = rows.filter((r) => r.left > 0).length;
    return {
      total, done: total - left, left, expected, themesLeft, daysLeft,
      gap: total - left - expected,
      themesPerWeek: daysLeft > 0 ? themesLeft / Math.max(1, daysLeft / 7) : null,
      phase: total > 0 && left === 0 ? 'done' : now < plan.start ? 'before' : daysLeft <= 0 ? 'over' : 'active',
      next: rows.find((r) => r.left > 0)?.t || null,
    };
  }

  function progress(state, themes) {
    const p = { total: 0, rounds: Array(ROUNDS).fill(0), mastered: 0 };
    for (const t of themes) {
      for (const q of questions(state, t)) {
        const r = rec(state, q.key);
        p.total++;
        r.a.forEach((x, i) => { if (x) p.rounds[i]++; });
        if (r.m) p.mastered++;
      }
    }
    return p;
  }

  root.Core = {
    ROUNDS, SCOPES, emptyState, normalize, addDays, diffDays, isDate, today, themeKey, listThemes, diamonds,
    questions, rec, isEmptyRec, isDone, inScope, collect, estimate, pace, planStatus, progress, clamp,
  };
})(globalThis);
