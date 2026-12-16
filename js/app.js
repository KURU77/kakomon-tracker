(function () {
  'use strict';
  const C = globalThis.Core;
  const KEY = 'kakomon-tracker.v1';
  const UI_KEY = 'kakomon-tracker.ui';
  const $ = (s, el = document) => el.querySelector(s);
  const main = $('#main');
  const dialog = $('#dialog');

  // ============ 状態 ============
  let state = load();
  const ui = loadUi();
  let books, all, byKey;
  rebuild();

  function load() {
    let text = null;
    try {
      text = localStorage.getItem(KEY);
      return text ? C.normalize(JSON.parse(text)) : C.emptyState();
    } catch (err) {
      console.error(err);
      // 読めないデータを上書きで失わないよう控えておく
      try { if (text) localStorage.setItem(`${KEY}.broken-${Date.now()}`, text); } catch { /* 保存できない環境 */ }
      return C.emptyState();
    }
  }

  function loadUi() {
    const base = { open: [], subject: {}, themes: [], scope: 'hd', round: 1, skip: true, point: true, start: C.today(), end: '' };
    try {
      const x = JSON.parse(localStorage.getItem(UI_KEY)) || {};
      for (const k of Object.keys(base)) if (typeof x[k] === typeof base[k] && Array.isArray(x[k]) === Array.isArray(base[k])) base[k] = x[k];
    } catch { /* 既定値で続行 */ }
    if (!C.SCOPES[base.scope]) base.scope = 'hd';
    base.round = C.clamp(base.round, 1, C.ROUNDS, 1);
    if (!C.isDate(base.start) || base.start < C.today()) base.start = C.today();
    if (base.end && !C.isDate(base.end)) base.end = '';
    return base;
  }
  const saveUi = () => { try { localStorage.setItem(UI_KEY, JSON.stringify(ui)); } catch { /* 表示設定なので無視 */ } };

  // アプリ内で取り込んだ参考書は、同じ id の同梱データより優先する
  function rebuild() {
    const custom = new Map(state.books.map((b) => [b.id, b]));
    books = globalThis.BOOKS.map((b) => custom.get(b.id) || b);
    books.push(...state.books.filter((b) => !globalThis.BOOKS.some((x) => x.id === b.id)));
    all = C.listThemes(books);
    byKey = new Map(all.map((t) => [t.key, t]));
  }

  function persist() {
    rebuild();
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (err) {
      console.error(err);
      alert('記録を保存できませんでした。ブラウザの空き容量や、プライベートブラウズになっていないかを確認してください。');
    }
  }
  /** 変更 → 保存 → 再描画。msg があれば「元に戻す」つきで知らせる */
  function commit(fn, msg) {
    const before = JSON.stringify(state);
    fn();
    persist();
    render();
    if (msg) toast(msg, () => { state = C.normalize(JSON.parse(before)); persist(); render(); });
  }
  function editRec(key, fn) {
    const r = state.recs[key] || { a: Array(C.ROUNDS).fill(null), m: null, s: false };
    fn(r);
    if (C.isEmptyRec(r)) delete state.recs[key]; else state.recs[key] = r;
  }

  // ============ 表示の部品 ============
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const num = (x) => (Math.round(x * 10) / 10).toLocaleString('ja-JP');
  const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const dur = (min) => {
    const m = Math.round(min);
    const h = Math.floor(m / 60);
    return h ? `${h.toLocaleString('ja-JP')}時間${m % 60 ? `${m % 60}分` : ''}` : `${m}分`;
  };
  const md = (s) => `${+s.slice(5, 7)}/${+s.slice(8)}`;
  const ymd = (s) => `${s.slice(0, 4)}年${+s.slice(5, 7)}月${+s.slice(8)}日（${'日月火水木金土'[new Date(s + 'T00:00:00Z').getUTCDay()]}）`;
  const opts = (list, val) => list.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(val) ? ' selected' : ''}>${esc(t)}</option>`).join('');
  const roundOpts = (val) => opts(Array.from({ length: C.ROUNDS }, (_, i) => [i + 1, `${i + 1}周目`]), val);
  const name = (t) => `${t.subject.name} ${t.theme.no} ${t.theme.title}`;
  const meter = (done, total, label) => `<div class="meter"><span>${esc(label)}</span><i><b style="width:${total ? Math.floor((done / total) * 100) : 0}%"></b></i><span class="num">${done}/${total}</span></div>`;

  let toastTimer;
  function toast(msg, undo) {
    const el = $('#toast');
    el.innerHTML = `<span>${esc(msg)}</span>${undo ? '<button type="button">元に戻す</button>' : ''}`;
    el.classList.add('show');
    const hide = () => { el.classList.remove('show'); el.innerHTML = ''; };
    if (undo) $('button', el).onclick = () => { hide(); undo(); };
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hide, undo ? 8000 : 4000);
  }

  function openDialog(title, body, handlers = {}) {
    dialog.innerHTML = `<form method="dialog"><header><h2 id="dialog-title">${esc(title)}</h2><button type="button" class="ghost" data-close aria-label="閉じる">✕</button></header>${body}</form>`;
    $('form', dialog).onsubmit = (e) => handlers[e.submitter?.value]?.(Object.fromEntries(new FormData(e.target)));
    dialog.showModal();
  }
  dialog.addEventListener('click', (e) => { if (e.target === dialog || e.target.closest('[data-close]')) dialog.close(); });

  // ============ ページ ============
  const route = () => {
    const [page, id] = location.hash.replace(/^#\/?/, '').split('/');
    return { page: page || 'home', id: id ? decodeURIComponent(id) : '' };
  };
  const bookUrl = (b) => `#/book/${encodeURIComponent(b.id)}`;
  const shortName = (b) => b.short || b.title;

  function renderNav() {
    const { page, id } = route();
    const link = (href, label, on, cls = '') => `<a href="${href}" class="${cls}"${on ? ' aria-current="page"' : ''}>${esc(label)}</a>`;
    const current = books.find((b) => b.id === id) || books[0];
    $('#nav').innerHTML = `<p class="brand">過去問<br>しんちょく帳</p>
      ${link('#/', 'ホーム', page === 'home')}
      <p class="nav-label">参考書</p>
      ${books.map((b) => link(bookUrl(b), shortName(b), page === 'book' && current === b, 'wide')).join('')}
      ${link(bookUrl(current), '参考書', page === 'book', 'narrow')}
      <p class="nav-label">計画</p>
      ${link('#/time', '所要時間', page === 'time')}
      ${link('#/pace', '週ペース', page === 'pace')}
      ${link('#/goal', '予定・目標', page === 'goal')}
      ${link('#/data', 'データ', page === 'data')}`;
  }

  // 入力欄の確定（change）はボタンを押した瞬間に起きる。そこで描き直すとボタンが
  // 入れ替わってクリックが消えるため、押している間の描画は離したあとに回す。
  let pressing = false, pending = false;
  for (const ev of ['pointerdown', 'mousedown']) document.addEventListener(ev, () => { pressing = true; }, true);
  for (const ev of ['pointerup', 'mouseup', 'pointercancel']) {
    window.addEventListener(ev, () => setTimeout(() => {
      pressing = false;
      if (pending) render();
    }, 50), true);
  }

  function render() {
    if (pressing) { pending = true; return; }
    pending = false;
    const { page, id } = route();
    const focus = document.activeElement?.id;
    renderNav();
    const views = { home: viewHome, book: () => viewBook(id), time: viewTime, pace: viewPace, goal: viewGoal, data: viewData };
    main.innerHTML = (views[page] || viewHome)();
    for (const el of main.querySelectorAll('[data-some]')) el.indeterminate = true;
    if (focus) document.getElementById(focus)?.focus({ preventScroll: true });
  }
  /** 入力中の欄を作り直さずに、試算結果だけを更新する */
  function renderResult() {
    const { page } = route();
    if (page === 'time') $('#result').innerHTML = timeResult();
    if (page === 'pace') $('#result').innerHTML = paceResult();
  }

  // ---- ホーム ----
  function viewHome() {
    const now = C.today();
    const g = state.goal;
    const left = g.date ? C.diffDays(now, g.date) : null;
    const monday = C.addDays(now, -((new Date(now + 'T00:00:00Z').getUTCDay() + 6) % 7));
    let week = 0, day = 0;
    for (const r of Object.values(state.recs)) {
      for (const x of r.a) {
        if (x && x.d >= monday && x.d <= now) week++;
        if (x && x.d === now) day++;
      }
    }
    const upcoming = state.events.filter((e) => !e.done).sort((a, b) => a.date.localeCompare(b.date)).slice(0, 4);
    return `<h1>ホーム</h1>
    <section class="hero">
      <div><p>${esc(g.exam || '試験')}</p>
        ${left === null ? '<p class="big">試験日が未設定です</p><a class="btn" href="#/goal">試験日を入れる</a>'
          : left > 0 ? `<p class="big">あと <b>${left}</b> 日</p><p>${ymd(g.date)}</p>`
          : `<p class="big">${left === 0 ? '今日が試験日です' : '試験日を過ぎています'}</p><p>${ymd(g.date)}</p>`}
        ${g.target ? `<p class="target">目標: ${esc(g.target)}</p>` : ''}</div>
      <dl><div><dt>今日解いた</dt><dd><b>${day}</b>問</dd></div><div><dt>今週解いた</dt><dd><b>${week}</b>問</dd></div></dl>
    </section>
    <section><h2>進行中のペース</h2>
      ${state.plans.length ? state.plans.map((p) => planCard(p, now)).join('') : '<p class="empty">テーマと期間を決めると、週に何テーマ進めればよいかを試算して保存できます。<a href="#/pace">週ペースを試算する</a></p>'}</section>
    <section><h2>参考書</h2><div class="cards">${books.map((b) => {
      const p = C.progress(state, all.filter((t) => t.book === b));
      return `<a class="card" href="${bookUrl(b)}"><h3>${esc(b.title)}</h3>
        ${meter(p.rounds[0], p.total, '1周目')}${meter(p.rounds[1], p.total, '2周目')}${meter(p.rounds[2], p.total, '3周目')}${meter(p.mastered, p.total, '理解済み')}</a>`;
    }).join('')}</div></section>
    <section><h2>これからの予定</h2>${upcoming.length ? `<ul class="events">${upcoming.map((e) => eventRow(e, now, false)).join('')}</ul>` : '<p class="empty">予定はまだありません。<a href="#/goal">予定・目標を書く</a></p>'}</section>`;
  }

  function planCard(p, now) {
    const s = C.planStatus(state, all, p, now);
    const tag = s.phase === 'done' ? ['ok', '完了']
      : s.phase === 'before' ? ['', `${md(p.start)} 開始`]
      : s.phase === 'over' ? ['bad', `期限切れ・残り${s.left}問`]
      : s.gap < 0 ? ['bad', `${-s.gap}問の遅れ`] : ['ok', s.gap ? `${s.gap}問 先行` : '予定どおり'];
    return `<article class="card plan"><header><h3>${esc(p.name)}</h3><span class="tag ${tag[0]}">${tag[1]}</span></header>
      <p class="sub">${md(p.start)}〜${md(p.end)}・${p.round}周目・${esc(C.SCOPES[p.scope] || '')}</p>
      ${s.total ? meter(s.done, s.total, '進み') : '<p class="sub">対象の問題がありません。</p>'}
      ${s.left && s.daysLeft > 0 ? `<p>残り ${s.themesLeft}テーマ・あと${s.daysLeft}日。<b>週${num(s.themesPerWeek)}テーマ</b>で間に合います。</p>` : ''}
      <footer>${s.next ? `<button type="button" data-act="goto" data-t="${esc(s.next.key)}">次: ${esc(name(s.next))}</button>` : '<span></span>'}
      <button type="button" class="ghost" data-act="plan-del" data-id="${esc(p.id)}">削除</button></footer></article>`;
  }

  function eventRow(e, now, edit) {
    const d = C.diffDays(now, e.date);
    const rest = e.done ? '' : d > 0 ? `・あと${d}日` : d === 0 ? '・今日' : `・${-d}日前`;
    return `<li class="${e.done ? 'done' : ''}"><label><input type="checkbox" id="ev-${esc(e.id)}" data-act="ev-done" data-id="${esc(e.id)}"${e.done ? ' checked' : ''}>
      <span><b>${esc(e.title)}</b><small>${ymd(e.date)}${rest}</small>${e.note ? `<small class="note">${esc(e.note)}</small>` : ''}</span></label>
      ${edit ? `<button type="button" class="ghost" data-act="ev-edit" data-id="${esc(e.id)}">編集</button>` : ''}</li>`;
  }

  // ---- 参考書 ----
  let markEdit = ''; // ダイヤの番号を編集中のテーマ

  function viewBook(id) {
    const b = books.find((x) => x.id === id) || books[0];
    const subject = b.subjects.find((s) => s.name === ui.subject[b.id]) || b.subjects[0];
    const themes = all.filter((t) => t.book === b && t.subject === subject);
    const p = C.progress(state, themes);
    return `<div class="switch">${books.map((x) => `<a href="${bookUrl(x)}"${x === b ? ' aria-current="page"' : ''}>${esc(shortName(x))}</a>`).join('')}</div>
    <h1>${esc(b.title)}</h1><p class="sub">${esc([b.publisher, b.edition].filter(Boolean).join('　'))}</p>
    <div class="tabs" role="group" aria-label="科目">${b.subjects.map((s, i) => `<button type="button" id="sub-${i}" data-act="subject" data-b="${esc(b.id)}" data-s="${esc(s.name)}" aria-pressed="${s === subject}">${esc(s.name)}</button>`).join('')}</div>
    <div class="summary">${p.rounds.slice(0, 3).map((n, i) => meter(n, p.total, `${i + 1}周目`)).join('')}${meter(p.mastered, p.total, '理解済み')}</div>
    <p class="legend"><span><b class="q-d">◆</b> ダイヤ</span><span><b class="star on">★</b> 自分で指定</span><span>1〜6の枠を押すと、その周の日付と ○× を記録</span></p>
    ${themes.map(themeBlock).join('')}`;
  }

  function themeBlock(t) {
    const open = ui.open.includes(t.key);
    const qs = C.questions(state, t);
    const p = C.progress(state, [t]);
    const reached = p.rounds.filter(Boolean).length;
    const k = esc(t.key);
    return `<article class="theme">
      <h3><button type="button" id="th-${k}" data-act="toggle" data-t="${k}" aria-expanded="${open}">
        <span class="no">${t.theme.no}</span><span>${esc(t.theme.title)}<small>必修${t.theme.h}・◆${t.theme.d}・無印${t.theme.n}${reached ? `　${reached}周目 ${p.rounds[reached - 1]}/${p.total}` : ''}${p.mastered ? `・理解 ${p.mastered}` : ''}</small></span>
        <span class="dots" aria-hidden="true">${qs.map((q) => {
          const r = C.rec(state, q.key);
          return `<i class="${r.m ? 'm' : r.a.some(Boolean) ? 'f' : ''}"></i>`;
        }).join('')}</span></button></h3>
      ${open ? themeBody(t, qs) : ''}</article>`;
  }

  function themeBody(t, qs) {
    const editing = markEdit === t.key;
    const ambiguous = t.theme.d > 0 && t.theme.n > 0; // 全部ダイヤ／全部無印なら番号を決めるまでもない
    const dia = C.diamonds(state, t).length;
    const k = esc(t.key);
    let notice = '';
    if (ambiguous && editing) {
      notice = `<div class="notice"><p>本を見て、<b>◆の付いた問題番号</b>を押してください（${dia}/${t.theme.d}問）。</p><button type="button" class="btn" data-act="mark-ok" data-t="${k}"${dia === t.theme.d ? '' : ' disabled'}>この番号で確定</button></div>`;
    } else if (ambiguous && !state.marks[t.key]) {
      notice = `<div class="notice"><p>◆の番号は仮の並びです。本と合わせてください。</p><button type="button" data-act="mark-edit" data-t="${k}">◆を設定</button></div>`;
    } else if (ambiguous && dia !== t.theme.d) {
      notice = `<div class="notice"><p>◆の数（${dia}問）が基礎データ（${t.theme.d}問）と違います。</p></div>`;
    }
    return `<div class="body">${notice}
      <div class="row head" aria-hidden="true"><span></span>${Array.from({ length: C.ROUNDS }, (_, i) => `<span>${i + 1}周</span>`).join('')}<span>理解</span></div>
      ${qs.map((q) => questionRow(q, editing && q.no)).join('')}
      <div class="actions"><button type="button" data-act="bulk" data-t="${k}">まとめて記録</button>
      ${ambiguous && !editing && state.marks[t.key] ? `<button type="button" class="ghost" data-act="mark-edit" data-t="${k}">◆を直す</button>` : ''}</div></div>`;
  }

  function questionRow(q, editing) {
    const r = C.rec(state, q.key);
    const k = esc(q.key);
    const label = `${esc(q.label)}${q.type === 'd' ? ' <b class="q-d">◆</b>' : ''}`;
    const slots = r.a.map((x, i) => {
      const said = x ? `${x.d} ${{ o: '正解', x: '不正解', '': '記号なし' }[x.r]}` : '未記録';
      return `<button type="button" id="s${i}-${k}" class="slot ${x ? `fill ${x.r}` : ''}" data-act="slot" data-q="${k}" data-r="${i + 1}" aria-label="${esc(q.label)} ${i + 1}周目 ${said}"${x ? ` title="${x.d}"` : ''}>${x ? `<b>${{ o: '○', x: '×', '': '済' }[x.r]}</b><small>${md(x.d)}</small>` : i + 1}</button>`;
    }).join('');
    return `<div class="row"><span class="q">${editing
      ? `<button type="button" id="mk-${k}" class="mark" data-act="mark" data-q="${k}" aria-pressed="${q.type === 'd'}">${label}</button>`
      : `<span>${label}</span><button type="button" id="st-${k}" class="star${r.s ? ' on' : ''}" data-act="star" data-q="${k}" aria-pressed="${r.s}" aria-label="${esc(q.label)} を指定">${r.s ? '★' : '☆'}</button>`}</span>
      ${slots}
      <button type="button" id="sm-${k}" class="slot last ${r.m ? 'fill' : ''}" data-act="slot" data-q="${k}" data-r="7" aria-label="${esc(q.label)} 完全に理解 ${r.m || '未'}"${r.m ? ` title="${r.m}"` : ''}><b>✓</b>${r.m ? `<small>${md(r.m)}</small>` : ''}</button></div>`;
  }

  const themeOf = (qKey) => byKey.get(qKey.slice(0, qKey.lastIndexOf('/')));
  const dateField = (val) => `<label class="field">完了した日<input type="date" name="date" value="${val}" max="${C.today()}" required></label>`;
  const resultButtons = (cur) => `<p class="field-label">結果を押すと記録します</p><div class="results">
    <button class="res${cur === 'o' ? ' cur' : ''}" value="o"><b>○</b>できた</button>
    <button class="res x${cur === 'x' ? ' cur' : ''}" value="x"><b>×</b>間違えた</button>
    <button class="res${cur === '' ? ' cur' : ''}" value="n"><b>済</b>記号なし</button></div>`;

  function slotDialog(key, round) {
    const t = themeOf(key);
    const q = C.questions(state, t).find((x) => x.key === key);
    const r = C.rec(state, key);
    const head = `<p class="sub">${esc(name(t))}</p>`;
    if (round === 7) {
      openDialog(`${q.label}・完全に理解`, `${head}<p>もうやり直す必要がない問題として記録します。以後の試算から除かれます。</p>${dateField(r.m || C.today())}
        <div class="actions"><button class="btn" value="save">${r.m ? '日付を変更' : '理解済みにする'}</button>${r.m ? '<button value="del" formnovalidate>取り消す</button>' : ''}</div>`, {
        save: ({ date }) => commit(() => editRec(key, (x) => { x.m = date; }), `${q.label} を理解済みにしました`),
        del: () => commit(() => editRec(key, (x) => { x.m = null; }), `${q.label} の理解済みを取り消しました`),
      });
      return;
    }
    const cur = r.a[round - 1];
    const save = (res) => ({ date }) => commit(() => editRec(key, (x) => { x.a[round - 1] = { d: date, r: res }; }), `${q.label} の${round}周目を記録しました`);
    openDialog(`${q.label}・${round}周目`, `${head}${dateField(cur?.d || C.today())}${resultButtons(cur?.r)}
      ${cur ? '<div class="actions"><button value="del" formnovalidate>この記録を消す</button></div>' : ''}`, {
      o: save('o'), x: save('x'), n: save(''),
      del: () => commit(() => editRec(key, (x) => { x.a[round - 1] = null; }), `${q.label} の${round}周目を消しました`),
    });
  }

  function bulkDialog(t) {
    const qs = C.questions(state, t);
    const first = [1, 2, 3, 4, 5, 6].find((n) => qs.some((q) => !C.isDone(C.rec(state, q.key), n))) || 1;
    const save = (res) => ({ date, round, scope }) => {
      const n = +round;
      const target = qs.filter((q) => C.inScope(scope, q, C.rec(state, q.key), n) && !C.isDone(C.rec(state, q.key), n));
      if (!target.length) { toast('まだ記録していない問題がありません'); return; }
      commit(() => target.forEach((q) => editRec(q.key, (x) => { x.a[n - 1] = { d: date, r: res }; })), `${target.length}問の${n}周目を記録しました`);
    };
    openDialog('まとめて記録', `<p class="sub">${esc(name(t))}</p><p>その周の記録がまだない問題だけに入ります。</p>
      <div class="grid2"><label class="field">周<select name="round">${roundOpts(first)}</select></label>
      <label class="field">区分<select name="scope">${opts(['h', 'hd', 'all'].map((s) => [s, C.SCOPES[s]]), first === 1 ? 'hd' : 'all')}</select></label></div>
      ${dateField(C.today())}${resultButtons()}`, { o: save('o'), x: save('x'), n: save('') });
  }

  // ---- 対象の選択（所要時間・週ペースで共用） ----
  const selection = () => ({ themes: ui.themes, scope: ui.scope, round: ui.round, skip: ui.skip });
  const times = () => ({ q: state.time.q, point: ui.point ? state.time.point : 0 });
  const openGroups = new Set();

  function picker() {
    const chosen = new Set(ui.themes);
    return `<section class="panel"><h2>対象</h2>
      <div class="grid2"><label class="field">区分<select id="f-scope" data-ui="scope">${opts(Object.entries(C.SCOPES), ui.scope)}</select></label>
      <label class="field">何周目として<select id="f-round" data-ui="round">${roundOpts(ui.round)}</select></label></div>
      ${ui.scope === 'miss' && ui.round === 1 ? '<p class="warn">「前の周で間違えた問題」は2周目以降で使えます。</p>' : ''}
      <label class="check"><input type="checkbox" id="f-skip" data-ui="skip"${ui.skip ? ' checked' : ''}>${ui.round}周目が済んだ問題と理解済みの問題を除く</label>
      <label class="check"><input type="checkbox" id="f-point" data-ui="point"${ui.point ? ' checked' : ''}>Pointを読む時間も含める</label>
      <div class="grid2"><label class="field">1問当たりの時間（分）<input type="number" id="f-q" data-time="q" min="0.5" max="180" step="0.5" value="${state.time.q}"></label>
      <label class="field">Pointの時間（分／テーマ）<input type="number" id="f-pt" data-time="point" min="0" max="600" step="1" value="${state.time.point}"></label></div>
      <h3 class="pick-title">テーマ <span class="num">${all.filter((t) => chosen.has(t.key)).length}/${all.length}</span>
        <button type="button" class="ghost" data-act="pick-none">すべて外す</button></h3>
      ${books.map((b, bi) => `<h4>${esc(shortName(b))}</h4>${b.subjects.map((s, si) => pickGroup(b, s, `${bi}-${si}`, chosen)).join('')}`).join('')}</section>`;
  }

  function pickGroup(b, s, no, chosen) {
    const ts = all.filter((t) => t.book === b && t.subject === s);
    const n = ts.filter((t) => chosen.has(t.key)).length;
    const gid = esc(`${b.id}|${s.name}`);
    const chips = (t) => `<div class="chips">${C.questions(state, t).map((q) => `<button type="button" id="c-${esc(q.key)}" data-act="star" data-q="${esc(q.key)}" aria-pressed="${C.rec(state, q.key).s}">${esc(q.label)}${q.type === 'd' ? '◆' : ''}</button>`).join('')}</div>`;
    return `<details class="pick" data-g="${gid}"${openGroups.has(`${b.id}|${s.name}`) ? ' open' : ''}><summary><input type="checkbox" id="g-${no}" data-act="pick-all" data-g="${gid}" aria-label="${esc(s.name)}をすべて選ぶ"${n === ts.length ? ' checked' : n ? ' data-some' : ''}><span>${esc(s.name)}</span><span class="num">${n}/${ts.length}</span></summary>
      ${ts.map((t) => `<label class="check"><input type="checkbox" id="p-${esc(t.key)}" data-act="pick" data-t="${esc(t.key)}"${chosen.has(t.key) ? ' checked' : ''}>${t.theme.no}　${esc(t.theme.title)}</label>${ui.scope === 'star' && chosen.has(t.key) ? chips(t) : ''}`).join('')}</details>`;
  }

  function nothing() {
    if (!ui.themes.some((k) => byKey.has(k))) return '<p class="empty">テーマを選ぶと、ここに結果が出ます。科目名の左のチェックで、その科目をまとめて選べます。</p>';
    if (ui.scope === 'star') return '<p class="empty">対象になる★の問題がありません。科目を開くと、選んだテーマの下に問題番号が並ぶので、押して指定してください。</p>';
    return '<p class="empty">この条件で残っている問題はありません。区分や周を変えてみてください。</p>';
  }

  // ---- 所要時間 ----
  const viewTime = () => `<h1>所要時間の試算</h1><div class="split">${picker()}<div id="result">${timeResult()}</div></div>`;

  function timeResult() {
    const est = C.estimate(C.collect(state, all, selection()), times());
    const daily = state.time.daily;
    const days = Math.max(1, Math.ceil(est.total / daily));
    return `<section class="panel result"><h2>結果</h2>${est.themes ? `<p class="big"><b>${dur(est.total)}</b></p>
      <p>${est.themes}テーマ・${est.questions}問（Point ${dur(est.pointMin)} ＋ 問題 ${dur(est.questionMin)}）</p>
      <label class="field inline">1日に勉強する時間（分）<input type="number" id="f-daily" data-time="daily" min="5" max="1440" step="5" value="${daily}"></label>
      <p><b>${days}日</b>で終わります。今日から毎日続けると <b>${ymd(C.addDays(C.today(), days - 1))}</b> に完了。</p>
      <details><summary>テーマごとの内訳</summary><table><thead><tr><th>テーマ</th><th>問題</th><th>時間</th></tr></thead><tbody>${est.rows.map((r) => `<tr><td>${esc(name(r.t))}</td><td>${r.todo}</td><td>${dur(r.minutes)}</td></tr>`).join('')}</tbody></table></details>` : nothing()}</section>
      ${ui.themes.some((k) => byKey.has(k)) ? threeRounds() : ''}`;
  }

  /** Excel「条件と想定時間」にある 3 周の進め方での合計 */
  function threeRounds() {
    const t = times();
    const run = (scope, round) => C.estimate(C.collect(state, all, { themes: ui.themes, scope, round, skip: ui.skip }), t);
    const r1 = run('hd', 1), r2 = run('all', 2), r3 = run('miss', 3);
    // 2周目がまだの問題は、間違える割合を仮定して見積もる
    const rest = C.collect(state, all, { themes: ui.themes, scope: 'all', round: 2, skip: true }).filter((r) => r.left);
    const guess = Math.round(rest.reduce((a, r) => a + r.left, 0) * state.time.miss / 100);
    const known = new Set(r3.rows.map((r) => r.t.key));
    const th3 = known.size + Math.min(guess, rest.filter((r) => !known.has(r.t.key)).length);
    const q3 = r3.questions + guess;
    const rows = [['1周目', '必修とダイヤのみ', r1.questions, r1.total], ['2周目', 'すべて', r2.questions, r2.total], ['3周目', '2周目で間違えた問題', q3, th3 * t.point + q3 * t.q]];
    return `<section class="panel"><h2>3周する場合の合計</h2><table><thead><tr><th>周</th><th>問題</th><th>時間</th></tr></thead>
      <tbody>${rows.map((r) => `<tr><td>${r[0]}<small>${r[1]}</small></td><td>${r[2]}</td><td>${dur(r[3])}</td></tr>`).join('')}</tbody>
      <tfoot><tr><td>合計</td><td>${rows.reduce((a, r) => a + r[2], 0)}</td><td>${dur(rows.reduce((a, r) => a + r[3], 0))}</td></tr></tfoot></table>
      <label class="field inline">2周目で間違える割合の仮定（%）<input type="number" id="f-miss" data-time="miss" min="0" max="100" step="5" value="${state.time.miss}"></label>
      <p class="sub">2周目を記録すると、仮定の代わりに実際の × の数を使います。「区分」と「何周目」の選択は、この表には影響しません。</p></section>`;
  }

  // ---- 週ペース ----
  function viewPace() {
    const exam = state.goal.date > C.addDays(C.today(), 1);
    return `<h1>週ペースの試算</h1><div class="split">${picker()}<div>
      <section class="panel"><h2>期間</h2><div class="grid2"><label class="field">開始日<input type="date" id="f-start" data-ui="start" value="${ui.start}"></label>
      <label class="field">終了日<input type="date" id="f-end" data-ui="end" value="${ui.end}"></label></div>
      <div class="actions">${[4, 8, 12, 24].map((w) => `<button type="button" id="w-${w}" data-act="weeks" data-w="${w}">${w}週間</button>`).join('')}${exam ? '<button type="button" id="w-exam" data-act="until-exam">試験前日まで</button>' : ''}</div></section>
      <section class="panel result"><h2>結果</h2><div id="result">${paceResult()}</div></section></div></div>`;
  }

  function paceResult() {
    const est = C.estimate(C.collect(state, all, selection()), times());
    if (!est.themes) return nothing();
    if (!ui.end) return '<p class="empty">終了日を入れると、週に何テーマ必要かを計算します。</p>';
    const p = C.pace(est, ui.start, ui.end);
    if (!p) return '<p class="warn">終了日は、開始日から10年以内の日付にしてください。</p>';
    const short = p.days < 7;
    const head = short
      ? `<p class="big">${p.days}日間で <b>${est.themes}</b> テーマ</p><p class="sub">期間が1週間未満のため、期間全体の数です。</p>`
      : `<p class="big">週に <b>${num(p.themesPerWeek)}</b> テーマ</p>${Number.isInteger(p.themesPerWeek) ? '' : `<p class="sub">毎週 ${Math.ceil(p.themesPerWeek)}テーマ進めれば期間内に終わります。</p>`}`;
    return `${head}
      <p>${est.themes}テーマ・${est.questions}問を ${p.days}日（${num(p.weeks)}週）で。</p>
      <ul class="facts"><li>1日 <b>${num(p.questionsPerDay)}</b>問</li><li>1日 <b>${dur(p.minutesPerDay)}</b></li>${short ? '' : `<li>週 <b>${num(p.questionsPerWeek)}</b>問</li><li>週 <b>${dur(p.minutesPerWeek)}</b></li>`}</ul>
      <button type="button" class="btn" data-act="plan-save">このペースを保存</button>
      <h3>週ごとの割り振り</h3><ol class="weeks">${p.schedule.map((w, i) => `<li><header><b>第${i + 1}週</b><span>${md(w.from)}〜${md(w.to)}</span><span class="num">${w.rows.length ? `${w.questions}問・${dur(w.minutes)}` : '前のテーマの続き'}</span></header>${w.rows.map((r) => `<p>${esc(name(r.t))}</p>`).join('')}</li>`).join('')}</ol>`;
  }

  function savePlanDialog() {
    const rows = C.collect(state, all, selection()).filter((r) => r.todo);
    const label = [...new Set(rows.map((r) => r.t.subject.name))].slice(0, 3).join('・');
    openDialog('ペースを保存', `<label class="field">名前<input name="name" maxlength="60" required value="${esc(`${label} ${ui.round}周目`)}"></label>
      <p class="sub">ホームに進み具合と遅れが表示されます。</p><div class="actions"><button class="btn" value="save">保存</button></div>`, {
      save: (d) => {
        const { scope, round, start, end } = ui;
        const themes = rows.map((r) => r.t.key);
        // ★と×は後から変わるので、いまの対象をそのまま控えておく
        const qs = scope === 'star' || scope === 'miss'
          ? themes.flatMap((k) => C.questions(state, byKey.get(k))).filter((q) => C.inScope(scope, q, C.rec(state, q.key), round)).map((q) => q.key)
          : null;
        commit(() => state.plans.push({ id: newId(), name: d.name.trim() || 'ペース', themes, scope, round, start, end, qs }), 'ペースを保存しました');
      },
    });
  }

  // ---- 予定・目標 ----
  function viewGoal() {
    const g = state.goal, now = C.today();
    const list = [...state.events].sort((a, b) => a.done - b.done || a.date.localeCompare(b.date));
    return `<h1>予定・目標</h1><div class="split">
      <section class="panel"><h2>試験と目標</h2>
        <label class="field">試験名<input id="g-exam" data-goal="exam" maxlength="80" value="${esc(g.exam)}"></label>
        <label class="field">試験日<input type="date" id="g-date" data-goal="date" value="${g.date}"></label>
        <label class="field">目標<input id="g-target" data-goal="target" maxlength="120" placeholder="例: 人文科学は8割" value="${esc(g.target)}"></label>
        <label class="field">方針・メモ<textarea id="g-policy" data-goal="policy" rows="8" placeholder="例: 1周目は必修とダイヤだけを3月までに終える">${esc(g.policy)}</textarea></label>
        <p class="sub">入力した内容は自動で保存されます。</p></section>
      <div><section class="panel"><div class="title-row"><h2>予定</h2><button type="button" class="btn" data-act="ev-add">予定を追加</button></div>
        ${list.length ? `<ul class="events">${list.map((e) => eventRow(e, now, true)).join('')}</ul>` : '<p class="empty">模試、申込期限、「日本史1周目を終える」などの節目を書いておけます。</p>'}</section>
      <section><h2>保存したペース</h2>${state.plans.map((p) => planCard(p, now)).join('') || '<p class="empty"><a href="#/pace">週ペースを試算</a>して保存すると、ここに並びます。</p>'}</section></div></div>`;
  }

  function eventDialog(e) {
    openDialog(e ? '予定を編集' : '予定を追加', `<label class="field">日付<input type="date" name="date" required value="${e?.date || C.today()}"></label>
      <label class="field">内容<input name="title" maxlength="80" required value="${esc(e?.title || '')}"></label>
      <label class="field">メモ<textarea name="note" rows="3">${esc(e?.note || '')}</textarea></label>
      <div class="actions"><button class="btn" value="save">保存</button>${e ? '<button value="del" formnovalidate>削除</button>' : ''}</div>`, {
      save: (d) => commit(() => {
        const next = { id: e?.id || newId(), date: d.date, title: d.title.trim() || '予定', note: d.note.trim(), done: e?.done || false };
        state.events = [...state.events.filter((x) => x.id !== next.id), next];
      }, '予定を保存しました'),
      del: () => commit(() => { state.events = state.events.filter((x) => x.id !== e.id); }, '予定を削除しました'),
    });
  }

  // ---- データ ----
  function viewData() {
    return `<h1>データ</h1>
      <section class="panel"><h2>バックアップ</h2><p>記録はこのブラウザの中だけに保存されています（${Object.keys(state.recs).length}問分）。ブラウザのデータを消すと失われるので、ときどき書き出してください。別の端末へ移すときも使えます。</p>
        <div class="actions"><button type="button" class="btn" data-act="export">書き出す</button><button type="button" data-act="import">読み込む</button></div></section>
      <section class="panel"><h2>参考書を追加</h2><p>いまの2冊と同じ形の Excel（科目ごとのシートに「テーマ・題目・必修問題数・ダイヤ問題数・無印問題数」の見出し）を選ぶと、参考書として加わります。同じ書名なら問題数だけを更新し、記録は残します。</p>
        <div class="actions"><button type="button" class="btn" data-act="book-add">Excelを選ぶ</button></div>
        <ul class="plain">${books.map((b) => {
          const ts = all.filter((t) => t.book === b);
          const undo = globalThis.BOOKS.some((x) => x.id === b.id) ? '最初のデータに戻す' : '外す';
          return `<li><span><b>${esc(b.title)}</b><small>${ts.length}テーマ・${C.progress(state, ts).total}問</small></span>${state.books.includes(b) ? `<button type="button" class="ghost" data-act="book-del" data-id="${esc(b.id)}">${undo}</button>` : ''}</li>`;
        }).join('')}</ul></section>`;
  }

  function pickFile(accept, fn) {
    const input = $('#file');
    input.value = '';
    input.accept = accept;
    input.onchange = async () => {
      const f = input.files[0];
      if (!f) return;
      try { await fn(f); } catch (err) { console.error(err); openDialog('読み込めませんでした', `<p>${esc(err.message)}</p>`); }
    };
    input.click();
  }

  async function addBook(file) {
    const { subjects, warnings } = globalThis.Xlsx.toSubjects(await globalThis.Xlsx.readWorkbook(await file.arrayBuffer()));
    const total = subjects.flatMap((s) => s.themes).reduce((a, t) => a + t.h + t.d + t.n, 0);
    openDialog('参考書を追加', `<label class="field">書名<input name="title" required maxlength="80" value="${esc(file.name.replace(/\.xlsx$/i, ''))}"></label>
      <label class="field">出版社<input name="publisher" maxlength="60"></label><label class="field">版<input name="edition" maxlength="60" placeholder="例: 2026年9月10日 初版"></label>
      <p class="sub">${subjects.map((s) => `${esc(s.name)} ${s.themes.length}テーマ`).join('、')}（合計${total}問）</p>
      ${warnings.map((w) => `<p class="warn">${esc(w)}</p>`).join('')}
      <div class="actions"><button class="btn" value="save">追加</button></div>`, {
      save: (d) => {
        const title = d.title.trim() || file.name;
        const old = books.find((b) => b.title === title);
        const book = { ...old, id: old?.id || `c-${newId()}`, title, publisher: d.publisher.trim() || old?.publisher || '', edition: d.edition.trim() || old?.edition || '', subjects };
        commit(() => { state.books = [...state.books.filter((b) => b.id !== book.id), book]; }, old ? '参考書を更新しました' : '参考書を追加しました');
      },
    });
  }

  function exportData() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(state)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `kakomon-tracker-${C.today()}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }

  // ============ 操作 ============
  const show = () => { saveUi(); render(); };
  const actions = {
    subject: (d) => { ui.subject[d.b] = d.s; show(); },
    toggle: (d) => {
      ui.open = ui.open.includes(d.t) ? ui.open.filter((k) => k !== d.t) : [...ui.open, d.t];
      if (markEdit === d.t) markEdit = '';
      show();
    },
    goto: (d) => {
      const t = byKey.get(d.t);
      ui.subject[t.book.id] = t.subject.name;
      if (!ui.open.includes(t.key)) ui.open.push(t.key);
      saveUi();
      location.hash = bookUrl(t.book);
      setTimeout(() => document.getElementById(`th-${t.key}`)?.scrollIntoView({ block: 'start' }), 150);
    },
    slot: (d) => slotDialog(d.q, +d.r),
    bulk: (d) => bulkDialog(byKey.get(d.t)),
    star: (d) => commit(() => editRec(d.q, (r) => { r.s = !r.s; })),
    'mark-edit': (d) => { markEdit = d.t; render(); },
    mark: (d) => commit(() => {
      const t = themeOf(d.q);
      const no = +d.q.slice(d.q.lastIndexOf('/n') + 2);
      const cur = C.diamonds(state, t);
      state.marks[t.key] = cur.includes(no) ? cur.filter((x) => x !== no) : [...cur, no].sort((a, b) => a - b);
    }),
    'mark-ok': (d) => { markEdit = ''; commit(() => { state.marks[d.t] = C.diamonds(state, byKey.get(d.t)); }); toast('◆の番号を確定しました'); },
    pick: (d, el) => { ui.themes = el.checked ? [...ui.themes, d.t] : ui.themes.filter((k) => k !== d.t); show(); },
    'pick-all': (d, el) => {
      const ks = all.filter((t) => `${t.book.id}|${t.subject.name}` === d.g).map((t) => t.key);
      ui.themes = ui.themes.filter((k) => !ks.includes(k));
      if (el.checked) ui.themes.push(...ks);
      show();
    },
    'pick-none': () => { ui.themes = []; show(); },
    weeks: (d) => { ui.end = C.addDays(ui.start, d.w * 7 - 1); show(); },
    'until-exam': () => { ui.end = C.addDays(state.goal.date, -1); show(); },
    'plan-save': savePlanDialog,
    'plan-del': (d) => commit(() => { state.plans = state.plans.filter((p) => p.id !== d.id); }, 'ペースを削除しました'),
    'ev-add': () => eventDialog(null),
    'ev-edit': (d) => eventDialog(state.events.find((e) => e.id === d.id)),
    'ev-done': (d, el) => commit(() => { state.events.find((e) => e.id === d.id).done = el.checked; }),
    export: exportData,
    import: () => pickFile('.json,application/json', async (f) => {
      let next;
      try { next = C.normalize(JSON.parse(await f.text())); } catch { throw new Error('このアプリのバックアップとして読み取れませんでした。今の記録は変わっていません。'); }
      openDialog('バックアップを読み込む', `<p>今の記録（${Object.keys(state.recs).length}問分）を、ファイルの記録（${Object.keys(next.recs).length}問分）で置き換えます。予定や保存したペースも入れ替わります。</p><div class="actions"><button class="btn" value="ok">置き換える</button></div>`,
        { ok: () => commit(() => { state = next; }, 'バックアップを読み込みました') });
    }),
    'book-add': () => pickFile('.xlsx', addBook),
    'book-del': (d) => commit(() => { state.books = state.books.filter((b) => b.id !== d.id); }, '参考書を変更しました（記録は残っています）'),
  };

  main.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el || el.disabled || el.type === 'checkbox') return; // チェックボックスは change で扱う
    actions[el.dataset.act](el.dataset, el);
  });

  main.addEventListener('change', (e) => {
    const el = e.target;
    const { act, ui: field, time, goal } = el.dataset;
    if (act) {
      actions[act](el.dataset, el);
    } else if (field === 'start' || field === 'end') {
      ui[field] = el.value || (field === 'start' ? C.today() : '');
      saveUi(); renderResult();
    } else if (field) {
      ui[field] = el.type === 'checkbox' ? el.checked : field === 'round' ? +el.value : el.value;
      show();
    } else if (time) {
      state.time[time] = C.clamp(el.value === '' ? NaN : +el.value, +el.min, +el.max, state.time[time]);
      el.value = state.time[time];
      persist();
      if (el.closest('#result')) render(); else renderResult();
    } else if (goal) {
      state.goal[goal] = el.value.trim();
      persist();
    }
  });

  // 入力途中でページを離れても、目標・方針が消えないようにする
  main.addEventListener('input', (e) => {
    const { goal } = e.target.dataset;
    if (!goal) return;
    state.goal[goal] = e.target.value;
    persist();
  });

  // 科目の開閉を、再描画のあとも保つ
  main.addEventListener('toggle', (e) => {
    const g = e.target.dataset?.g;
    if (!g || !e.target.isConnected) return;
    if (e.target.open) openGroups.add(g); else openGroups.delete(g);
  }, true);

  window.addEventListener('hashchange', () => { markEdit = ''; dialog.close(); pressing = false; render(); window.scrollTo(0, 0); });
  // 別のタブで記録したときに、古い内容で上書きしないよう読み直す
  window.addEventListener('storage', (e) => { if (e.key === KEY) { state = load(); rebuild(); render(); } });

  render();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(console.error);
})();
