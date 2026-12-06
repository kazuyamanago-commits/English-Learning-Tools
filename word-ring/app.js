// 語彙練習アプリ（Word Ring）：画面（つなぎ役）。計算は core.js（FSRS）と vp.js（VP）、出題データは deck.js
// 2026-11-25：見本C（ホーム）・見本A（単語カード）を組み込み。スタジアム＝stadium.html、ランキング＝ranking.html
(function () {
  'use strict';
  const C = window.VocabCore;
  const V = window.VP;
  const D = window.DECK;
  const W = window.WR;                // アプリごとの設定（config.js・book.js：教科書版／速単版）
  const KEY = W.keys.state;           // 練習の記録（前の試作 vocab-srs-v0-L6 から book.js が引っこす）
  const LEDGER_KEY = W.keys.ledger;   // P の記録（vp-store.js と同じ）
  const PREF_KEY = W.keys.home;       // ホームでえらんだもの（レッスン・なにを・どうやって・試合の種類）
  const ROUND = 20;                   // 1回の枚数（仕様 13章：約20枚・5〜10分で「今日はここまで」）
  const A = 'assets/';
  const $ = (s) => document.querySelector(s);
  const notesById = Object.fromEntries(D.notes.map((n) => [n.id, n]));
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  // v2 ホーム（2026-12-05 先生承認・projects/word-ring-v2-spec.md）：教科書版だけ（config.homeV2）。?home=classic で前のホーム（テスト用）
  const V2 = !!W.cfg.homeV2 && new URLSearchParams(location.search).get('home') !== 'classic';
  if (V2) document.body.classList.add('v2');

  // ---------- 記録 ----------
  function load() {
    try { const t = localStorage.getItem(KEY); if (t) return C.importState(t); } catch (e) { /* こわれていたら新しく */ }
    return C.newState();
  }
  function loadLedger() {
    try { const o = JSON.parse(localStorage.getItem(LEDGER_KEY) || 'null'); if (o && o.version === 1 && o.days) return o; } catch (e) { /* 新しく */ }
    return V.newLedger();
  }
  let state = load();
  let ledger = loadLedger();
  function save() {
    try { localStorage.setItem(KEY, C.exportState(state)); localStorage.setItem(LEDGER_KEY, JSON.stringify(ledger)); } catch (e) { /* 保存できない端末 */ }
  }
  const now = () => Date.now();
  const prefs = { scope: 'today', how: 'card', mode: 'choice' };
  try { Object.assign(prefs, JSON.parse(localStorage.getItem(PREF_KEY) || '{}')); } catch (e) { /* 既定で */ }
  const savePrefs = () => { try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch (e) { /* */ } };

  // ---------- 小さな道具 ----------
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    }
    for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid);
    return el;
  }
  const NS = 'http://www.w3.org/2000/svg';
  function icon(name) {
    const s = document.createElementNS(NS, 'svg'); s.setAttribute('class', 'ic'); s.setAttribute('aria-hidden', 'true');
    const u = document.createElementNS(NS, 'use'); u.setAttribute('href', '#i-' + name); s.append(u); return s;
  }
  const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const plain = (segs) => segs.map(([t]) => t).join('');
  const marked = (segs) => segs.map(([t, b]) => (b ? h('mark', {}, t) : t));
  const blanked = (segs) => segs.map(([t, b]) => (b ? h('span', { class: 'blank' }, h('span', { class: 'visually-hidden' }, '空所'), ' ') : t));
  const kbd = (k) => h('kbd', { 'aria-hidden': 'true' }, k);

  // ---------- 音 ----------
  // 効果音（自作の wav）
  const sfx = (name) => { if (state && state.settings.sfx === false) return; try { const a = new Audio(`${A}sfx/${name}.wav`); a.volume = name === 'whistle' ? 0.5 * 0.6 : 0.5; a.play().catch(() => {}); } catch (e) { /* */ } };
  // 読み上げ：語・例文は録音（assets/audio/ID_word.mp3・ID_ex.mp3）。なければブラウザの読み上げ
  let voice = null;
  function pickVoice() {
    if (!('speechSynthesis' in window)) return;
    const vs = speechSynthesis.getVoices();
    voice = vs.find((v) => /en-US/i.test(v.lang) && /Google|Natural|Aria|Jenny/i.test(v.name)) ||
      vs.find((v) => /en-US/i.test(v.lang)) || vs.find((v) => /^en/i.test(v.lang)) || null;
  }
  if ('speechSynthesis' in window) { pickVoice(); speechSynthesis.addEventListener('voiceschanged', pickVoice); }
  let audio = null;
  function hush() { if (audio) { audio.pause(); audio = null; } if ('speechSynthesis' in window) speechSynthesis.cancel(); }
  function tts(text) {
    if (!('speechSynthesis' in window) || !text) return;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = 'en-US'; u.rate = state.settings.rate || 1;
    if (voice) u.voice = voice;
    speechSynthesis.speak(u);
  }
  // s = { id, kind: 'word'|'ex', text }
  function speak(s) {
    hush();
    if (!s) return;
    // 録音がない（まだ作っていない）語・例文はブラウザの読み上げ（audio-list.js）
    if (!s.id || (window.AUDIO_HAVE && !window.AUDIO_HAVE.has(`${s.id}_${s.kind}`))) { tts(s.text); return; }
    const a = new Audio(`${A}audio/${s.id}_${s.kind}.mp3`);
    a.playbackRate = state.settings.rate || 1;
    a.addEventListener('error', () => { if (audio === a) { audio = null; tts(s.text); } });
    audio = a;
    a.play().catch(() => {});
  }
  const wordSay = (note) => ({ id: note.id, kind: 'word', text: C.sayable(note.word) });
  const exSay = (note) => ({ id: note.id, kind: 'ex', text: plain(note.example) });
  const speakBtn = (s, label, cls, key) => h('button', { type: 'button', class: 'say ' + (cls || ''), 'aria-keyshortcuts': key ? 'ArrowUp' : null, onclick: () => speak(s) },
    icon('speaker'), label, key ? kbd('↑') : null);
  const sayIcon = (s, label) => h('button', { type: 'button', class: 'say icon', 'aria-label': label, onclick: () => speak(s) }, icon('speaker'));

  // ---------- 画面の切りかえ ----------
  function show(id) {
    if (id !== 'practice') { stopTimer(); hush(); session = null; current = null; }
    if ($('#end').open && id !== 'home') $('#end').close();
    for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== id;
    for (const b of document.querySelectorAll('nav.tabs button')) {
      if (b.dataset.go === id) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    }
    if (id === 'home') renderHome();
    if (id === 'words') renderWords();
    if (id === 'records') renderRecords();
    if (id === 'settings') renderSettings();
    if (id === 'custom') renderCustom();
    window.scrollTo({ top: 0 });
  }
  document.querySelectorAll('nav.tabs button').forEach((b) => b.addEventListener('click', () => show(b.dataset.go)));

  // ---------- ホーム（見本C：なにを × どうやって） ----------
  // えらんだレッスン（生徒がえらぶ・いくつでも。2026-11-25 先生）
  const selLessons = () => W.lessons(prefs);
  const selNotes = () => D.notes.filter(W.noteIn(selLessons()));
  const selDeck = () => ({ notes: selNotes() });
  function leechIds() { return selNotes().filter((n) => C.noteStatus(D, state, n.id) === 'leech').map((n) => n.id); }
  const starIds = () => { const ok = new Set(selNotes().map((n) => n.id)); return state.stars.filter((id) => ok.has(id)); };
  function renderShelf() {
    const sel = selLessons();
    $('#shelf').replaceChildren(...W.cfg.units.map((u) => {
      const ns = D.notes.filter((n) => n.lesson === u);
      if (!ns.length) return h('button', { type: 'button', disabled: true, title: '準備中' }, h('b', {}, `L${u}`), h('small', {}, '準備中'));
      const r = V.recallable({ notes: ns }, state.cards, now(), state.sorted);
      return h('button', { type: 'button', 'aria-pressed': String(sel.includes(u)), 'aria-label': `${W.cfg.unit} ${u}（思い出せる語 ${r}／${ns.length}）`, onclick: () => {
        const cur = selLessons();
        const next = cur.includes(u) ? cur.filter((x) => x !== u) : cur.concat(u).sort((a, b) => a - b);
        if (!next.length && !W.cfg.startEmpty) { $('#home-msg').textContent = 'レッスンは1つ以上えらんでね'; return; }
        prefs.lessons = next; savePrefs(); sfx('flip'); renderHome();
      } }, h('b', {}, `L${u}`), h('small', {}, `${r}/${ns.length}`), h('span', { class: 'mbar', 'aria-hidden': 'true' }, h('i', { style: `width:${(100 * r) / ns.length}%` })));
    }));
  }
  function vpNow() {
    const t = now(), v = V.computeV(state.cards, t, state.sorted, D);
    return { t, v, level: V.level(v), week: V.week(ledger, t, v) };
  }
  function renderHome(msg) {
    const t = now();
    const sel = selLessons();
    const c = C.counts(D, state, t, sel);
    const all = selNotes().length;
    const recall = V.recallable(selDeck(), state.cards, t, state.sorted);
    renderShelf();
    // えらんでいないレッスンに復習がたまっていたら知らせる（えらぶかは生徒が決める・11/25 先生：C）
    const wait = C.waitingElsewhere(D, state, t, sel), wl = Object.keys(wait).map(Number).sort((a, b) => a - b);
    $('#shelf-note').hidden = !wl.length;
    if (wl.length) $('#shelf-note').replaceChildren(icon('calendar'),
      h('span', {}, wl.map((l) => `L${l} の復習が ${wait[l]}語`).join('・'), ' たまっています'),
      h('button', { type: 'button', onclick: () => { prefs.lessons = sel.concat(wl).sort((a, b) => a - b); savePrefs(); sfx('flip'); renderHome(); } },
        `${wl.map((l) => 'L' + l).join('・')} もえらぶ`));
    $('#brand-sub').textContent = `${W.cfg.sub} ・ ${W.label(sel)}`;
    $('#n-known').textContent = recall; $('#n-all').textContent = all; $('#n-all2').textContent = all;
    $('#meter').replaceChildren(...Array.from({ length: all }, (_, k) => h('i', { class: k < recall ? 'on' : null })));
    $('#c-new').textContent = c.fresh; $('#c-learn').textContent = c.learning; $('#c-review').textContent = c.review + c.learning;
    $('#c-today').textContent = c.fresh + c.review + c.learning;
    $('#c-forgot').textContent = c.review + c.learning;
    $('#n-leech').textContent = leechIds().length;
    $('#n-star').textContent = starIds().length;
    const vp = vpNow();
    $('#vp-v').textContent = vp.v.toLocaleString('ja-JP'); $('#vp-lv').textContent = vp.level.name; $('#vp-p').textContent = vp.week.p;
    $('#vp-rank').textContent = V.board(V.rivals(vp.t).concat([{ nick: 'me', p: vp.week.p, me: true }]), 'p').myRank;
    $('#wdays').textContent = vp.week.days; $('#wgoal').textContent = vp.week.days >= 4 ? ' 達成！' : '';
    $('#topic').textContent = sel.length === 1 ? ((D.lessons.find((l) => l.id === sel[0]) || {}).topic || '') : W.label(sel);
    const hr = new Date(t).getHours();
    $('#hello').textContent = hr < 11 ? 'おはよう！' : hr < 17 ? 'おかえり！' : '今日もやろう！';
    let m = msg || '';
    if (!m && prefs.scope === 'today' && !c.fresh && !c.learning && !c.review) {
      m = c.nextLearningAt ? `今日の分はほぼ終わり。練習中の語が ${Math.max(1, Math.round((c.nextLearningAt - t) / 60000))} 分後にもう一度出ます。` : '今日の分は終わりました。また明日！ ほかの「なにを」やスタジアムでも遊べます';
    }
    if (!m && prefs.scope === 'forgot' && !c.review && !c.learning) m = '忘れたころに出す語は、今はありません（覚えた語は、忘れかけたころにここに出てきます）';
    if (!m && prefs.scope === 'weak' && !leechIds().length) m = '苦手な語はまだありません（1回でもまちがえた語が入ります。別の日に2回続けて正解すると卒業）';
    if (!m && prefs.scope === 'star' && !starIds().length) m = '★の語はまだありません（答えのカードや単語帳で★をつけます）';
    $('#home-msg').textContent = m;
    renderChoice0();
    if (V2) renderHome2(msg);
  }
  function renderChoice0() {
    for (const b of document.querySelectorAll('[data-scope]')) b.setAttribute('aria-pressed', String(b.dataset.scope === prefs.scope));
    for (const b of document.querySelectorAll('[data-how]')) b.setAttribute('aria-pressed', String(b.dataset.how === prefs.how));
    for (const b of document.querySelectorAll('[data-mode]')) b.setAttribute('aria-pressed', String(b.dataset.mode === prefs.mode));
    const match = prefs.how === 'stadium';
    $('#match-mode').hidden = !match;
    $('#start').classList.toggle('match', match);
    $('#start use').setAttribute('href', match ? '#i-ball' : '#i-play');
    $('#go-label').textContent = match ? '試合開始' : prefs.how === 'sort' ? '入門テスト開始' : prefs.how === 'flip' ? 'カードを並べる' : '始める';
  }
  for (const b of document.querySelectorAll('[data-scope]')) b.addEventListener('click', () => { prefs.scope = b.dataset.scope; savePrefs(); sfx('flip'); renderHome(); });
  for (const b of document.querySelectorAll('[data-how]')) b.addEventListener('click', () => { prefs.how = b.dataset.how; savePrefs(); sfx(prefs.how === 'stadium' ? 'whistle' : 'flip'); renderChoice0(); });
  for (const b of document.querySelectorAll('[data-mode]')) b.addEventListener('click', () => { prefs.mode = b.dataset.mode; savePrefs(); sfx('click'); renderChoice0(); });

  const learnIds = () => { const ok = new Set(selNotes().map((n) => n.id)); return (prefs.flipLearn || []).filter((id) => ok.has(id) && !C.isSorted(state, id)); };
  function sessionFor(scope) {
    if (scope === 'forgot') return { mode: 'normal', lessons: selLessons(), noNew: true, label: '忘れたころに' };
    if (scope === 'list') return { mode: 'focus', noteIds: learnIds(), label: '練習リスト' };
    if (scope === 'weak') return { mode: 'focus', noteIds: leechIds(), label: '苦手な語' };
    if (scope === 'star') return { mode: 'focus', noteIds: starIds(), label: '★の語' };
    if (scope === 'all') return { mode: 'focus', noteIds: selNotes().map((n) => n.id), label: `${W.label(selLessons())} ぜんぶ`, skipSorted: true };
    return { mode: 'normal', lessons: selLessons() };
  }
  function go() {
    savePrefs();
    if (!selLessons().length) { renderHome('まず ① で、レッスンをえらんでね'); return; }
    if (prefs.how === 'stadium') { location.href = `stadium.html?mode=${prefs.mode}&scope=${prefs.scope}&lessons=${selLessons().join(',')}`; return; }
    if (prefs.how === 'flip') { startFlip(); return; }
    if (prefs.how === 'sort') {
      // 入門（仕分け）：語も問題の種類もランダム。できている語を見つけて、ふだんの練習から外す（仕様 14章）
      const ids = prefs.scope === 'star' ? starIds() : selNotes().map((n) => n.id);
      if (!C.sortCandidates(D, state, ids).length) { renderHome('仕分けできる語がもうありません（まちがえたことのある語・仕分けずみの語は出ません）'); return; }
      startSession({ mode: 'sort', noteIds: ids, prog: {}, out: new Set(), sorted: 0, label: '入門（仕分け）' });
      return;
    }
    const s = sessionFor(prefs.scope);
    if (s.mode === 'focus' && !s.noteIds.length) { renderHome(); return; }
    if (prefs.scope === 'forgot' && !C.pickNext(D, state, now(), s)) { renderHome(); return; }
    startSession(s);
  }
  $('#start').addEventListener('click', go);

  // ---------- カードで仕分け（2026-11-30 先生） ----------
  // 選んだレッスンの語をカードで並べる → 裏返して意味 →「覚えている」は外す（仕分けずみ・抜き打ちは早め）／「覚えていない」は残して練習
  let flip = null;   // { ids: 並べる語（はじめの順）, learn: Set(覚えていない), out: この回に外した数, last: 最後に外した語 }
  const flipPool = () => (prefs.scope === 'star' ? starIds() : selNotes().map((n) => n.id)).filter((id) => !C.isSorted(state, id));
  const flipShown = () => flip.ids.filter((id) => !C.isSorted(state, id));
  function saveFlipLearn() { prefs.flipLearn = [...flip.learn]; savePrefs(); }
  function startFlip() {
    const ids = flipPool();
    if (!ids.length) { renderHome('仕分けできる語がもうありません（ぜんぶ「覚えている」で外しました）'); return; }
    const kept = new Set(prefs.flipLearn || []);
    flip = { ids, learn: new Set(ids.filter((id) => kept.has(id))), out: 0, last: null };
    show('flip');
    $('#flip-sub').textContent = prefs.scope === 'star' ? '★の語' : W.label(selLessons());
    renderFlip();
    const f = $('#flip-grid .front'); if (f) f.focus({ preventScroll: true });
  }
  function turn(li, open) {
    li.classList.toggle('open', open);
    const front = li.querySelector('.front'), back = li.querySelector('.back');
    front.inert = open; back.inert = !open;
    back.setAttribute('aria-hidden', String(!open));
    if (open) {
      sfx('flip');
      speak(wordSay(notesById[li.dataset.id]));
      setTimeout(() => { const k = back.querySelector('.known'); if (k && li.isConnected) k.focus({ preventScroll: true }); }, 50);
    } else front.focus({ preventScroll: true });
  }
  function flipCard(note) {
    const li = h('li', { class: 'fc' + (flip.learn.has(note.id) ? ' learn' : ''), 'data-id': note.id });
    const front = h('button', { type: 'button', class: 'face front', 'aria-label': `${note.word}${flip.learn.has(note.id) ? '（覚えていない）' : ''}　タップで意味`, onclick: () => turn(li, true) },
      h('span', { class: 'w', lang: 'en' }, note.word),
      note.pos ? h('span', { class: 'pos' }, note.pos) : null,
      h('span', { class: 'tap', 'aria-hidden': 'true' }, 'タップで意味'));
    const back = h('div', { class: 'face back', 'aria-hidden': 'true' },
      h('div', { class: 'bw' }, h('span', { lang: 'en' }, note.word), sayIcon(wordSay(note), `${note.word} を聞く`)),
      h('p', { class: 'm' }, note.meaning),
      h('button', { type: 'button', class: 'turn', onclick: () => turn(li, false) }, '表にもどす'),
      h('div', { class: 'two' },
        h('button', { type: 'button', class: 'known', onclick: () => flipKnown(note, li) }, '覚えている'),
        h('button', { type: 'button', class: 'learn', onclick: () => flipLearn(note, li) }, '覚えていない')));
    back.inert = true;
    li.append(front, back);
    return li;
  }
  function renderFlip() {
    $('#flip-grid').replaceChildren(...flipShown().map((id) => flipCard(notesById[id])));
    flipCounts();
  }
  function flipCounts() {
    const shown = flipShown(), learn = shown.filter((id) => flip.learn.has(id)).length;
    $('#flip-left').textContent = shown.length; $('#flip-learn').textContent = learn; $('#flip-out').textContent = flip.out;
    $('#flip-empty').hidden = shown.length > 0;
    if (!shown.length) $('#flip-empty').textContent = 'ぜんぶ外しました！ このレッスンの語は、ふだんの練習には出ません（ときどき抜き打ちで確かめます。まちがえたら「覚えていない」にもどります）。';
    $('#flip-go').hidden = !shown.length;
    $('#flip-go-label').textContent = learn ? `覚えていない ${learn}語を練習する` : `のこり ${shown.length}語を練習する`;
  }
  function flipKnown(note, li) {
    C.selfSort(state, note.id, now()); save();
    flip.out++; flip.learn.delete(note.id); saveFlipLearn(); flip.last = note.id;
    sfx('correct');
    const next = li.nextElementSibling || li.previousElementSibling;
    li.classList.add('gone');
    const done = () => { li.remove(); flipCounts(); if (next && next.isConnected) next.querySelector('.front').focus({ preventScroll: true }); };
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) done(); else setTimeout(done, 300);
    const u = $('#flip-undo');
    u.hidden = false;
    u.replaceChildren(h('span', {}, `「${note.word}」を外しました`), h('button', { type: 'button', onclick: flipUndo }, '元に戻す'));
    flipCounts();
  }
  function flipUndo() {
    const id = flip && flip.last;
    if (!id || !C.unselfSort(state, id)) return;
    save(); flip.out--; flip.last = null;
    $('#flip-undo').hidden = true;
    sfx('click');
    renderFlip();
    const li = $(`#flip-grid .fc[data-id="${id}"]`); if (li) li.querySelector('.front').focus();
  }
  function flipLearn(note, li) {
    flip.learn.add(note.id); saveFlipLearn();
    li.classList.add('learn');
    li.querySelector('.front').setAttribute('aria-label', `${note.word}（覚えていない）　タップで意味`);
    sfx('click');
    turn(li, false);
    flipCounts();
  }
  $('#flip-quit').addEventListener('click', () => { flip = null; show('home'); });
  $('#flip-go').addEventListener('click', () => {
    const shown = flipShown(), learn = shown.filter((id) => flip.learn.has(id));
    const ids = learn.length ? learn : shown;
    if (!ids.length) return;
    flip = null;
    startSession({ mode: 'focus', noteIds: ids, label: 'カードで残した語' });
  });

  // ---------- 練習 ----------
  let session = null;
  let current = null;
  // 時間とのしょうぶはスタジアムへ（カードの「落ちてくるゲーム」は 11/25 先生の判断で削除）
  function stopTimer() { /* カード練習には制限時間なし */ }

  function startSession(opts) {
    if ($('#end').open) $('#end').close();
    show('practice');
    session = Object.assign({ seen: new Set(), done: 0, right: 0, first: 0, combo: 0, best: 0, p: 0, again: opts }, opts);
    nextCard();
  }
  // reason: 'round'（20枚）／'empty'（出す問題がない）／'quit'（やめる）
  function endSession(reason) {
    const s = session;
    if (s && reason === 'empty' && s.mode === 'normal' && s.done) s.p += V.awardDailyDone(ledger, now());
    if (s && s.done) state.sessions = (state.sessions || 0) + 1;   // 練習1回（仕分けずみの語の抜き打ちは 10回後）
    save();
    const again = s && s.again;
    show('home');
    if (s && s.done) {
      let msg = `この回：${s.done} 問に答えました（最初で正解 ${s.first}・やり直して正解 ${s.right - s.first}）・P +${s.p}`;
      if (s.mode === 'sort') msg += `・仕分けずみ ${s.sorted}語（ふだんの練習には出ません）`;
      $('#end-h').textContent = reason === 'empty' && s.mode === 'normal' ? '今日の分、おしまい！' : reason === 'empty' && s.mode === 'sort' ? '仕分け、ぜんぶ終わり！' : '今日はここまで';
      $('#end-msg').textContent = msg;
      $('#end-again').hidden = reason === 'empty';
      endAgain = again;
      $('#end').showModal();
      sfx(reason === 'quit' ? 'click' : 'fanfare');
    } else {
      $('#start').focus();
    }
  }
  let endAgain = null;
  $('#end').addEventListener('close', () => {
    const v = $('#end').returnValue; $('#end').returnValue = '';
    if (v === 'again' && endAgain) startSession(endAgain); else if (!$('#home').hidden) $('#start').focus();
  });
  $('#quit').addEventListener('click', () => endSession('quit'));

  function nextCard() {
    if (!session) return;
    stopTimer();
    if (session.done >= ROUND) { current = null; endSession('round'); return; }
    const p = session.mode === 'sort' ? C.pickSort(D, state, session) : C.pickNext(D, state, now(), session);
    if (!p) { current = null; endSession('empty'); return; }
    const note = notesById[p.card.noteId];
    current = { card: p.card, queue: p.queue, note, stage: 0, hinted: false, done: false };
    if (session.mode === 'focus') session.seen.add(p.card.id);
    if (session.mode === 'sort') session.last = p.card.noteId;   // 同じ語を続けて出さない
    drawCard(true);
  }

  function updateTop() {
    const left = ROUND - session.done;
    $('#p-count').textContent = left;
    $('#p-bar').style.width = `${(session.done / ROUND) * 100}%`;
    const label = session.label || '今日の分';
    $('#p-left').textContent = label;
  }

  function drawCard(first) {
    const cur = current;
    cur.t0 = performance.now();
    updateTop();
    const slot = $('#card-slot');
    slot.replaceChildren(renderCard(cur));
    if (first || cur.stage > 0) {
      const f = slot.querySelector('input:not([disabled]), .choices button:not([disabled])');
      if (f) f.focus({ preventScroll: true });
    }
    if (cur.say && (first || cur.stage > 0)) setTimeout(() => { if (current === cur && !cur.done) speak(cur.say); }, 150);
  }

  const QUEUE_TAG = { new: 'はじめて', review: '復習', learning: '練習中', focus: '', sort: '入門', quiz: '抜き打ち' };
  function cardShell(cur, ...body) {
    return h('article', { class: 'card paper', 'aria-labelledby': 'card-kind' },
      h('span', { class: 'ring', 'aria-hidden': 'true' }),
      h('p', { class: 'kind', id: 'card-kind' },
        h('span', {}, C.TYPE_LABEL[cur.card.type], cur.stage > 0 ? '（ヒントつきでもう一度）' : ''),
        h('span', { class: 'tag' }, QUEUE_TAG[cur.queue] || '')),
      ...body,
      h('p', { class: 'keys', 'aria-hidden': 'true' },
        cur.card.type === 'w2m' ? [kbd('1'), '〜', kbd('4'), ' 選ぶ　'] : [kbd('Enter'), ' 答える　'],
        kbd('↑'), ' もう一度聞く　',
        cur.card.type !== 'w2m' && cur.card.type !== 'm2w' && cur.stage === 0 ? [kbd('?'), ' ヒント　'] : '',
        kbd('Esc'), ' 覚えていない'));
  }

  function textInput(id, label, placeholder) {
    return [h('label', { for: id, class: 'visually-hidden' }, label),
      h('input', { type: 'text', id, name: id, placeholder, autocomplete: 'off', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'done', class: 'en' })];
  }
  const answersOf = (cur) => (cur.card.type === 'cloze' ? cur.note.answers : [cur.note.word]);
  const readTyped = (cur) => answersOf(cur).map((_, i) => { const el = document.querySelector('#a' + i); return el ? el.value : ''; });

  function renderCard(cur) {
    if (cur.card.type === 'w2m') return renderChoice(cur);
    const { card, note, stage } = cur;
    const answers = answersOf(cur);
    const changed = note.kind === 'word' && C.normalize(note.answers[0]) !== C.normalize(note.word);
    let prompt;
    if (stage === 0) {
      if (card.type === 'listen') {
        cur.say = wordSay(note);
        prompt = [h('p', {}, speakBtn(cur.say, 'もう一度聞く', 'huge', true)), h('p', { class: 'muted' }, '聞こえた語を書こう'), ...textInput('a0', '聞こえた語')];
      } else if (card.type === 'm2w') {
        cur.say = null;
        prompt = [h('p', { class: 'bigja' }, note.meaning),
          h('p', { class: 'muted' }, '最初の文字：', h('b', { class: 'en' }, note.word[0]), `（${note.word.length} 文字）`),
          ...textInput('a0', '英語で書く')];
      } else {
        cur.say = exSay(note);
        prompt = [h('p', { style: 'margin-top:20px' }, speakBtn(cur.say, '例文を聞く', '', true)), clozeSentence(note, false),
          h('p', { class: 'ja' }, marked(note.exampleJa)),
          changed ? h('p', { class: 'note' }, '※ 文に合う形にして書こう（例：過去形・複数形）') : null];
      }
    } else {
      // ヒントつきでもう一度（難易度を下げる）
      const yours = cur.firstTyped && cur.firstTyped.some((v) => v.trim()) ? `あなた：${cur.firstTyped.join(' / ')}` : '';
      const why = 'ちがいました。';
      const head = h('p', { class: 'retry-msg', role: 'status' }, `${why}ヒントつきでもう一度。`, yours ? h('span', { class: 'en muted' }, `（${yours}）`) : '');
      if (card.type === 'cloze') {
        cur.say = exSay(note);
        prompt = [head, h('p', {}, speakBtn(cur.say, '例文を聞く', '', true)), clozeSentence(note, true),
          h('p', { class: 'ja' }, marked(note.exampleJa)),
          h('p', { class: 'muted' }, '意味：', note.meaning)];
      } else {
        cur.say = card.type === 'listen' ? wordSay(note) : exSay(note);
        prompt = [head,
          h('p', {}, card.type === 'listen' ? speakBtn(cur.say, '語を聞く', '', true) : speakBtn(cur.say, '例文を聞く', '', true)),
          h('p', { class: 'sentence' }, blanked(note.example)),
          h('p', { class: 'ja' }, marked(note.exampleJa)),
          h('p', { class: 'muted' }, '意味：', note.meaning, '　最初の文字：', h('b', { class: 'en' }, note.word[0]), `（${note.word.length} 文字）`),
          changed ? h('p', { class: 'note' }, `※ 例文では形が変わっています。元の形（辞書の形）で書こう`) : null,
          ...textInput('a0', '英語で書く', C.letterHint(note.word))];
      }
    }
    const hintOut = h('p', { class: 'note hint', role: 'status' });
    const form = h('form', { class: 'stack', onsubmit: (e) => {
      e.preventDefault();
      if (cur.done) return;
      const vals = readTyped(cur);
      if (vals.every((v) => !v.trim())) { hintOut.textContent = '書いてから「答える」を押してね。わからないときは「覚えていない」（Esc）。'; return; }
      const ok = vals.every((v, i) => C.checkTyped(v, answers[i]));
      if (cur.stage === 0) {
        if (ok) finish(cur, C.gradeTyped({ correct: true, ms: performance.now() - cur.t0, len: answers.join('').length, hinted: cur.hinted }), { typed: vals, answers });
        else { sfx('wrong'); toRetry(cur, vals); }
      } else finish(cur, C.gradeRetry(ok), { typed: vals, answers });
    } },
    prompt,
    hintOut,
    h('div', { class: 'actions' },
      h('button', { type: 'submit', class: 'primary' }, '答える', kbd('Enter')),
      card.type !== 'm2w' && stage === 0 ? h('button', { type: 'button', class: 'hint-btn', 'aria-keyshortcuts': '?', onclick: () => giveHint(cur, hintOut) }, 'ヒント', kbd('?')) : null,
      h('button', { type: 'button', class: 'give', 'aria-keyshortcuts': 'Escape', onclick: () => finish(cur, 1, { gave: true, answers }) }, '覚えていない', kbd('Esc'))));
    return cardShell(cur, form);
  }

  function clozeSentence(note, withHint) {
    let k = 0;
    return h('p', { class: 'sentence' }, note.example.map(([t, b]) => {
      if (!b) return t;
      const id = 'a' + k++;
      return h('span', {}, h('label', { for: id, class: 'visually-hidden' }, `空所 ${k}`),
        h('input', { type: 'text', id, name: id, size: Math.max(4, t.length + 1), placeholder: withHint ? C.letterHint(t) : null, autocomplete: 'off', autocapitalize: 'none', autocorrect: 'off', spellcheck: 'false', enterkeyhint: 'done' }));
    }));
  }

  function giveHint(cur, out) {
    if (cur.done || cur.stage > 0 || cur.card.type === 'm2w' || cur.card.type === 'w2m') return;
    cur.hinted = true;
    out.textContent = 'ヒント：最初の文字は ' + answersOf(cur).map((a) => `「${a[0]}」`).join('・');
  }

  function toRetry(cur, typed) {
    if (cur.done || cur.stage > 0) return;
    stopTimer();
    if (session) session.combo = 0;
    cur.stage = 1;
    cur.firstTyped = typed;
    drawCard(false);
  }

  function renderChoice(cur) {
    const { note, stage } = cur;
    cur.say = wordSay(note);
    cur.options = cur.options || shuffle([note.choice || note.meaning, ...note.wrong]);
    const box = h('div', { class: 'choices', role: 'group', 'aria-label': '意味を選ぶ' },
      cur.options.map((o, i) => {
        const b = h('button', { type: 'button', 'data-i': i + 1, 'aria-keyshortcuts': String(i + 1), onclick: () => choose(cur, o) }, kbd(String(i + 1)), h('span', {}, o));
        if (stage > 0 && o === cur.firstWrong) { b.dataset.state = 'wrong'; b.disabled = true; }
        return b;
      }));
    const body = [h('p', { class: 'big' }, h('span', { class: 'en' }, note.word), sayIcon(cur.say, '発音を聞く'))];
    if (stage > 0) {
      const why = `ちがいました（「${cur.firstWrong}」ではありません）。`;
      body.push(h('p', { class: 'retry-msg', role: 'status' }, why, '文の中で考えてみよう。'),
        h('p', {}, speakBtn(exSay(note), '例文を聞く')),
        h('p', { class: 'sentence' }, blanked(note.example)),
        h('p', { class: 'ja' }, blanked(note.exampleJa)),
        h('p', {}, h('b', { class: 'en' }, note.word), ' の意味は？'));
    }
    body.push(box, h('div', { class: 'actions' },
      h('button', { type: 'button', class: 'give', 'aria-keyshortcuts': 'Escape', onclick: () => finish(cur, 1, { gave: true }) }, '覚えていない', kbd('Esc'))));
    return cardShell(cur, ...body);
  }

  function choose(cur, o) {
    if (cur.done) return;
    const right = o === (cur.note.choice || cur.note.meaning);
    if (right || cur.stage > 0) {
      for (const b of document.querySelectorAll('#card-slot .choices button')) {
        const t = b.querySelector('span').textContent;
        if (t === (cur.note.choice || cur.note.meaning)) b.dataset.state = 'right';
        else if (t === o) b.dataset.state = 'wrong';
      }
      finish(cur, C.gradeChoice({ firstCorrect: right && cur.stage === 0, retryCorrect: cur.stage > 0 && right }), { chosen: o });
      return;
    }
    if (session) session.combo = 0;
    stopTimer();
    sfx('wrong');
    cur.firstWrong = o;
    cur.stage = 1;
    drawCard(false);
  }

  function dueText(cs) {
    const ms = cs.due - now();
    if (ms < 60 * 60000) return `${Math.max(1, Math.round(ms / 60000))} 分後`;
    const days = Math.round((C.dayStart(cs.due) - C.dayStart(now())) / C.DAY);
    return days <= 1 ? '明日' : `${days} 日後`;
  }

  const PRAISE = ['いいね！', 'その調子！', 'ナイス！', '完ぺき！'];
  const CHEER = ['次はいける！', 'ドンマイ！', 'もう一度見ておこう'];
  function finish(cur, g, info) {
    if (cur.done) return;
    cur.done = true;
    stopTimer();
    const t = now();
    const ms = performance.now() - cur.t0;
    let cs = null, sortRes = null;
    if (cur.queue === 'sort') {
      // 仕分け：正解は記録（次に出す日）を動かさない。まちがえたら③（意味を選ぶ）から練習に入れ、苦手に
      sortRes = C.sortAnswer(state, session.prog, cur.card, g > 1, t);
      if (sortRes === 'out') {
        session.out.add(cur.card.noteId);
        cs = C.answer(state, { id: `${cur.card.noteId}:w2m`, noteId: cur.card.noteId, type: 'w2m' }, 1, t, ms);
      } else {
        state.log.push({ t, c: cur.card.id, g, ms: Math.round(ms), sort: true });
        if (sortRes === 'sorted') { session.sorted++; session.out.add(cur.card.noteId); }
      }
    } else {
      cs = C.answer(state, cur.card, g, t, ms, cur.stage > 0);
      // v2「覚えていない語を覚える」：まちがえた語は、その回の最後にもう一度（12/5 仕様 2-2）
      if (session && session.retryWrong && g === 1) session.seen.delete(cur.card.id);
      if (cur.queue === 'quiz') {
        // カードで「覚えている」にした語が抜き打ちでまちがえたら、カード一覧でも「覚えていない」にもどす（11/30 先生）
        const wasSelf = !!(state.sorted && state.sorted[cur.card.noteId] && state.sorted[cur.card.noteId].self);
        C.quizAnswer(state, cur.card.noteId, g > 1);
        if (wasSelf && g === 1) { prefs.flipLearn = [...new Set((prefs.flipLearn || []).concat(cur.card.noteId))]; savePrefs(); cur.backToLearn = true; }
      }
    }
    // P：最初の挑戦で正解したときだけ（ヒントつきのもう一度・覚えていない は 0。同じカードは1日1回）
    const gotP = V.awardP(ledger, cur.card.id, t, { correct: g > 1, retry: cur.stage > 0 });
    V.recordV(ledger, t, V.computeV(state.cards, t, state.sorted, D));
    save();
    if (session) {
      session.done++;
      session.p += gotP;
      if (g > 1 && cur.stage === 0) session.first++;
      if (g > 1) { session.right++; session.combo = cur.stage === 0 ? session.combo + 1 : 0; } else session.combo = 0;
      session.best = Math.max(session.best, session.combo);
      updateTop();
    }
    const { note } = cur;
    const ok = g > 1;
    sfx(ok ? 'correct' : 'wrong');
    setTimeout(() => sfx('flip'), 120);
    const verdict = info.gave ? ['答えを見ました', 'ng', 'cross']
      : g === 1 ? ['ちがいました', 'ng', 'cross'] : g === 2 ? ['正解（少しあやしい）', 'hard', 'check'] : g === 3 ? ['正解', 'ok', 'check'] : ['正解・速い！', 'ok', 'check'];
    const starOn = () => state.stars.includes(note.id);
    const star = h('button', { type: 'button', class: 'star', 'aria-label': 'My単語帳（★）に入れる', 'aria-pressed': String(starOn()), onclick: (e) => {
      toggleStar(note.id); const b = e.currentTarget; b.setAttribute('aria-pressed', String(starOn())); b.replaceChildren(icon(starOn() ? 'star-fill' : 'star'));
    } }, icon(starOn() ? 'star-fill' : 'star'));
    const nextBtn = h('button', { type: 'button', class: 'primary next', onclick: () => { sfx('click'); nextCard(); } }, '次へ', kbd('Enter'));
    const showYours = info.typed && g === 1 && !info.gave;
    // 裏の面：カードがめくれて、意味と例文が出る（見本A）
    const back = h('article', { class: 'card paper back result', 'aria-label': '答え' },
      h('span', { class: 'ring', 'aria-hidden': 'true' }),
      g === 1 ? h('div', { class: 'sticky' }, 'もう一度') : null,
      h('p', { class: 'verdict ' + verdict[1], role: 'status' },
        h('b', {}, icon(verdict[2]), verdict[0], gotP ? h('span', { class: 'en' }, `　P +${gotP}`) : ''),
        h('span', { class: 'due' }, sortRes === 'sorted' ? '仕分けずみ！ ふだんの練習には出ません'
          : sortRes === 'progress' ? 'あと1種類（書く問題をふくむ）で仕分け'
            : sortRes === 'out' ? '練習に入れました（意味を選ぶ から）'
              : cur.queue === 'quiz' ? (g > 1 ? '抜き打ち合格！ また10回あとに' : cur.backToLearn ? '「覚えていない」にもどして練習します' : '練習にもどします')
                : g === 1 ? 'すぐにもう一度出ます' : `次は ${dueText(cs)}`)),
      h('div', { class: 'head' }, h('span', { class: 'w' }, note.word), h('span', { class: 'pos' }, note.pos), h('span', { class: 'meaning' }, note.meaning),
        sayIcon(wordSay(note), '発音を聞く')),
      showYours ? h('p', { class: 'yours' }, 'あなた：', h('span', { class: 'en' }, info.typed.join(' / ') || '（空）'), '　正解：', h('b', { class: 'en' }, info.answers.join(' … '))) : null,
      h('p', { class: 'ex' }, marked(note.example), ' ', sayIcon(exSay(note), '例文を聞く')),
      h('p', { class: 'exja' }, marked(note.exampleJa)),
      note.phrases ? h('p', { class: 'phr' }, note.phrases) : null,
      cs && cs.leech && g === 1 ? h('p', { class: 'note' }, '苦手な語に入りました（ホームの「苦手な語」で練習できます。別の日に2回続けて正解すると卒業）') : null,
      h('div', { class: 'buddy', 'aria-hidden': 'true' }, h('div', { class: 'bubble' }, pick(ok ? PRAISE : CHEER)), h('img', { src: `${A}char/${ok ? 'A1_correct' : 'A2_wrong'}.png`, alt: '' })));
    $('#card-slot').replaceChildren(back, h('div', { class: 'next-row' }, nextBtn, star));
    nextBtn.focus({ preventScroll: true });
    // 答えの画面では例文を自動で読む
    if (state.settings.autoEx !== false) setTimeout(() => { if (current === cur) speak(exSay(note)); }, 450);
    window.scrollTo({ top: 0, behavior: reduceMotion.matches ? 'auto' : 'smooth' });
  }

  // ---------- キーボード ----------
  document.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing || e.keyCode === 229) return;
    // ホーム：Enter で始める（ボタン・リンクの上では、そのボタンが動く）
    if (!$('#home').hidden) {
      if (V2) return;   // v2 のホームには「始める」がない（ボタンごとに始める）
      if (e.key === 'Enter' && !document.querySelector('dialog[open]') && !(e.target instanceof HTMLButtonElement || e.target instanceof HTMLAnchorElement || e.target instanceof HTMLInputElement)) { e.preventDefault(); go(); }
      return;
    }
    if ($('#practice').hidden || !current) return;
    const cur = current;
    const inText = e.target instanceof HTMLInputElement && e.target.type === 'text';
    if (cur.done) {
      // 答えのあと：Enter で次へ（ボタン以外にフォーカスがあるときも）
      if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) { e.preventDefault(); nextCard(); }
      return;
    }
    if (e.key === 'ArrowUp') { e.preventDefault(); speak(cur.say || wordSay(cur.note)); return; }
    if (e.key === 'Escape') { e.preventDefault(); finish(cur, 1, { gave: true, answers: cur.card.type === 'w2m' ? null : answersOf(cur) }); return; }
    if (e.key === '?') { e.preventDefault(); giveHint(cur, $('#card-slot .hint')); return; }
    if (cur.card.type === 'w2m' && !inText && /^[1-4]$/.test(e.key)) {
      const b = $(`#card-slot .choices button[data-i="${e.key}"]`);
      if (b && !b.disabled) { e.preventDefault(); b.click(); }
    }
  });

  function toggleStar(id) {
    const i = state.stars.indexOf(id);
    if (i >= 0) state.stars.splice(i, 1); else state.stars.push(id);
    save();
  }

  // ---------- 単語帳 ----------
  let filter = 'all';
  document.querySelectorAll('.filters button').forEach((b) => b.addEventListener('click', () => {
    filter = b.dataset.f;
    document.querySelectorAll('.filters button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    renderWords();
  }));
  $('#q').addEventListener('input', () => renderWords());
  $('#redsheet').addEventListener('change', () => renderWords());
  const STATUS_JA = { new: 'まだ', learning: '練習中', known: '覚えた', leech: '苦手' };
  function renderWords() {
    const q = $('#q').value.trim().toLowerCase();
    // 赤シート：off／ja（日本語をかくす）／en（英語をかくす）。押すとシートがずれて見える（もう一度押すともどる）
    const sheet = ($('#redsheet input:checked') || {}).value || 'off';
    const cover = (text, label) => h('button', { type: 'button', class: 'sheet', 'aria-label': `${label}を見る`, 'aria-pressed': 'false', onclick: (e) => {
      const b = e.currentTarget, up = !b.classList.contains('lift'); b.classList.toggle('lift', up); b.setAttribute('aria-pressed', String(up));
    } }, text);
    // えらんだレッスンの語を、レッスンごとに見出しをつけて並べる
    let lastL = null;
    const items = selNotes().filter((n) => {
      const st = C.noteStatus(D, state, n.id);
      if (filter === 'leech' && st !== 'leech') return false;
      if (filter === 'star' && !state.stars.includes(n.id)) return false;
      return !q || n.word.toLowerCase().includes(q) || n.meaning.includes(q);
    }).map((n) => {
      const st = C.noteStatus(D, state, n.id);
      const meaning = sheet === 'ja' ? cover(n.meaning, `${n.word} の意味`) : n.meaning;
      const word = sheet === 'en' ? cover(n.word, `「${n.meaning}」の英語`) : n.word;
      const on = () => state.stars.includes(n.id);
      const head = n.lesson !== lastL && selLessons().length > 1 ? h('li', { class: 'grp' }, `${W.cfg.unit} ${n.lesson}`) : null;
      lastL = n.lesson;
      return [head, h('li', {},
        h('i', { class: 'dot', 'data-s': st, title: STATUS_JA[st] }, h('span', { class: 'visually-hidden' }, STATUS_JA[st])),
        h('div', {}, h('div', { class: 'w' }, word), h('div', { class: 'm' }, meaning)),
        h('button', { type: 'button', 'aria-label': `${n.word} を読み上げ`, onclick: () => speak(wordSay(n)) }, icon('speaker')),
        h('button', { type: 'button', class: 'star', 'aria-label': `${n.word} を★に入れる`, 'aria-pressed': String(on()), onclick: (e) => {
          toggleStar(n.id); const b = e.currentTarget; b.setAttribute('aria-pressed', String(on())); b.replaceChildren(icon(on() ? 'star-fill' : 'star'));
        } }, icon(on() ? 'star-fill' : 'star')))];
    }).flat().filter(Boolean);
    $('#word-list').replaceChildren(...(items.length ? items : [h('li', {}, h('span'), h('span', { class: 'muted' }, 'あてはまる語はありません'))]));
  }

  // ---------- 記録（2026-11-25 作りなおし：思い出せる語・V／P・語のようす・この7日） ----------
  const WD = ['月', '火', '水', '木', '金', '土', '日'];
  function renderRecords() {
    const s = C.stats(D, state, now());
    const vp = vpNow();
    const all = D.notes.length, recall = V.recallable(D, state.cards, vp.t, state.sorted);
    $('#r-known').textContent = recall; $('#r-all').textContent = all;
    $('#r-meter').replaceChildren(...Array.from({ length: all }, (_, k) => h('i', { class: k < recall ? 'on' : null })));
    // V と段階
    $('#r-v').textContent = vp.v.toLocaleString('ja-JP'); $('#r-lv').textContent = vp.level.name;
    const nx = vp.level.next;
    $('#r-lvbar').style.width = nx ? `${Math.round(100 * (vp.v - vp.level.from) / (nx.at - vp.level.from))}%` : '100%';
    $('#r-next').textContent = nx ? `あと ${(nx.at - vp.v).toLocaleString('ja-JP')} で ${nx.name}` : '最高の段階！';
    // P と今週やった日（月〜日）
    $('#r-p').textContent = vp.week.p; $('#r-days').textContent = vp.week.days;
    const todayIdx = (new Date(vp.t).getDay() + 6) % 7;
    $('#r-week').replaceChildren(...vp.week.active.map((on, k) => h('span', { class: k === todayIdx ? 'wk-today' : null },
      h('i', { class: on ? 'on' : null }), h('b', {}, WD[k]), h('span', { class: 'visually-hidden' }, on ? 'やった' : 'まだ'))));
    // 語のようす（覚えた・練習中・苦手・まだ）
    const st = s.status, JA = [['known', '覚えた'], ['learning', '練習中'], ['leech', '苦手'], ['new', 'まだ']];
    $('#r-bar').replaceChildren(...JA.map(([k]) => h('i', { 'data-s': k, style: `width:${(100 * st[k]) / all}%` })));
    $('#r-legend').replaceChildren(...JA.map(([k, ja]) => h('span', {}, h('i', { class: 'dot', 'data-s': k }), ja, ' ', h('b', {}, String(st[k])))));
    // この7日：答えた数（正解・まちがい）
    const days = Array.from({ length: 7 }, (_, k) => {
      const t = vp.t - (6 - k) * C.DAY, key = C.dayKey(t);
      const logs = state.log.filter((l) => C.dayKey(l.t) === key);
      return { k, t, ok: logs.filter((l) => l.g > 1 && !l.r).length, rt: logs.filter((l) => l.g > 1 && l.r).length, ng: logs.filter((l) => l.g === 1).length };
    });
    const max = Math.max(10, ...days.map((d) => d.ok + d.rt + d.ng));
    $('#r-days7').replaceChildren(...days.map((d) => h('div', { class: 'col' + (d.k === 6 ? ' today' : '') },
      h('span', { class: 'n' }, String(d.ok + d.rt + d.ng || '')),
      h('div', { class: 'bar7', style: `height:${(100 * (d.ok + d.rt + d.ng)) / max}%`, title: `最初で正解 ${d.ok}・やり直して正解 ${d.rt}・まちがい ${d.ng}` },
        h('i', { class: 'ok', style: `flex:${d.ok}` }), h('i', { class: 'ng', style: `flex:${d.ng + d.rt}` })),
      h('span', {}, d.k === 6 ? '今日' : WD[(new Date(d.t).getDay() + 6) % 7]))));
    const tile = (n, label) => h('div', {}, h('b', {}, String(n)), label);
    $('#stats').replaceChildren(
      tile(s.todayCount, '今日答えた数'),
      tile(s.firstAccuracy == null ? '—' : s.firstAccuracy + '%', s.accuracy == null ? '正答率（最初の答え）' : `正答率（最初の答え）・やり直し後 ${s.accuracy}%`),
      tile(s.streak + '日', '続いた日数'));
  }

  // ---------- 設定（2026-11-25 作りなおし） ----------
  const form = $('#settings-form');
  let savedTimer = 0;
  const saved = (m) => { $('#settings-msg').textContent = m; clearTimeout(savedTimer); savedTimer = setTimeout(() => { $('#settings-msg').textContent = ''; }, 2500); };
  function renderSettings() {
    for (const r of form.querySelectorAll('input[name=newPerDay]')) r.checked = Number(r.value) === Number(state.settings.newPerDay);
    for (const r of form.querySelectorAll('input[name=rate]')) r.checked = Number(r.value) === Number(state.settings.rate);
    for (const t of C.TYPES) form.elements[t].checked = state.settings.types[t] !== false;
    form.elements.autoEx.checked = state.settings.autoEx !== false;
    form.elements.sfx.checked = state.settings.sfx !== false;
    form.elements.typesound.checked = window.TypeSound ? window.TypeSound.on : false;
    form.elements.nick.value = ledger.nick || '';
    $('#settings-msg').textContent = '';
  }
  form.addEventListener('submit', (e) => e.preventDefault());
  form.addEventListener('change', (e) => {
    if (e.target.name === 'nick') return;
    if (e.target.name === 'typesound') { window.TypeSound.on = e.target.checked; if (e.target.checked) window.TypeSound.press('key'); saved('保存しました'); return; }
    const types = Object.fromEntries(C.TYPES.map((t) => [t, form.elements[t].checked]));
    if (!Object.values(types).some(Boolean)) {
      saved('問題の種類は1つ以上えらんでください。');
      for (const t of C.TYPES) form.elements[t].checked = state.settings.types[t] !== false;
      return;
    }
    const n = form.querySelector('input[name=newPerDay]:checked');
    if (n) state.settings.newPerDay = Number(n.value);
    const r = form.querySelector('input[name=rate]:checked');
    if (r) state.settings.rate = Number(r.value);
    state.settings.types = types;
    state.settings.autoEx = form.elements.autoEx.checked;
    state.settings.sfx = form.elements.sfx.checked;
    save();
    if (e.target.name === 'sfx' && state.settings.sfx) sfx('click');
    saved('保存しました');
  });
  // ニックネーム（ランキングの名前）：打ち終わったら保存
  form.elements.nick.addEventListener('change', () => {
    ledger.nick = form.elements.nick.value.trim().slice(0, 16); form.elements.nick.value = ledger.nick;
    save(); saved('名前を保存しました');
  });
  // 記録の文字（ファイルでもコピーでも同じ中身）：VP（P の記録・ニックネーム）もいっしょに
  // book＝どの本（教科書版・速単版）の記録か（別の本に戻さないため・レビュー 中2）
  const recordText = () => JSON.stringify(Object.assign(JSON.parse(C.exportState(state)), { vpLedger: ledger, book: KEY }));
  // 記録の文字を読む（戻す前の確かめ）。まちがいは生徒にわかる日本語で（レビュー 中3・低）
  function readRecord(text) {
    let o;
    try { o = JSON.parse(text); } catch (e) {
      throw new Error(text.trim().startsWith('{') ? '記録の文字が途中で切れているようです。メモアプリに全部貼ってから、もう一度コピーしてください' : 'Word Ring の記録の文字ではないようです');
    }
    if (o && o.book && o.book !== KEY) throw new Error('別の本（もう一つの Word Ring）の記録です。その本のページで戻してください');
    let s;
    try { s = C.importState(text); } catch (e) { throw new Error('Word Ring の記録の文字ではないようです'); }
    delete s.vpLedger; delete s.book;
    const lg = o.vpLedger && o.vpLedger.version === 1 && o.vpLedger.days ? o.vpLedger : null;
    return { state: s, ledger: lg };
  }
  // 記録のあらまし（戻す前に、今の記録と並べて見せる）
  function summary(s) {
    const last = s.log.length ? s.log[s.log.length - 1].t : null;
    const d = last ? new Date(last) : null;
    return `練習したカード ${Object.keys(s.cards).length}枚・答えた数 ${s.log.length}回・最後に練習した日 ${d ? `${d.getMonth() + 1}/${d.getDate()}` : 'なし'}`;
  }
  const BACKUP_KEY = KEY + '-before-restore'; // 戻す直前の記録を1つだけ取っておく（レビュー 高1）
  // 記録の文字から戻す（ファイルの読みこみ・コピーから戻すの両方）
  function applyRecord(rec) {
    try { localStorage.setItem(BACKUP_KEY, recordText()); } catch (e) { /* 取っておけない端末 */ }
    state = rec.state;
    if (rec.ledger) ledger = rec.ledger;
    save();
    renderSettings();
    restoredLogLen = state.log.length; // このあと練習したら、取り消しはできない（再レビュー 中1）
    $('#undo-restore').hidden = false;
  }
  let restoredLogLen = -1;
  // 戻す・取り消すの前に、いつも同じ確認の画面（今の記録と、置きかわる記録を並べる）
  function askRestore(rec, label, undo) {
    pendingRestore = Object.assign({}, rec, { undo: !!undo });
    $('#restore-now').textContent = '今の記録：' + summary(state);
    $('#restore-new').textContent = label + summary(rec.state);
    $('#restore-dialog').showModal();
  }
  // 記録を消さないで、とブラウザにお願いする（効くかは端末しだい・先生の決定 W-1）
  function askPersist() {
    const msg = $('#persist-msg');
    if (!(navigator.storage && navigator.storage.persist)) { msg.textContent = ''; return; }
    navigator.storage.persisted()
      .then((p) => p || navigator.storage.persist())
      .then((ok) => { msg.textContent = ok ? 'この端末では「記録を残してください」のお願いが通っています。' : 'この端末では、ブラウザが記録を消すことがあります。ときどき「記録をコピー」しておきましょう。'; })
      .catch(() => { msg.textContent = ''; });
  }
  askPersist();
  // 記録をコピー（iPhone の Safari は、しばらく開かないと記録を消すことがある＝2026-11 の対策）
  $('#copy-rec').addEventListener('click', async () => {
    const text = recordText();
    try {
      await navigator.clipboard.writeText(text);
      $('#io-msg').textContent = 'コピーしました。メモアプリなどに貼りつけておきましょう。';
    } catch (e) {
      // コピーできない端末：貼りつけ欄に出して、全部選んだ状態にする（長押しでコピー）
      $('#paste-box').hidden = false;
      const ta = $('#paste-text'); ta.value = text; ta.focus(); ta.select();
      $('#io-msg').textContent = '自動でコピーできませんでした。下の欄の文字を全部コピーしてください。';
    }
  });
  $('#paste-open').addEventListener('click', () => { $('#paste-box').hidden = false; $('#paste-text').value = ''; $('#paste-text').focus(); });
  $('#paste-apply').addEventListener('click', () => {
    const text = $('#paste-text').value.trim();
    if (!text) { $('#io-msg').textContent = 'コピーしておいた記録を貼りつけてから押します。'; return; }
    let rec;
    try { rec = readRecord(text); } catch (err) { $('#io-msg').textContent = '戻せませんでした：' + err.message + '。'; return; }
    // 確認なしで上書きしない：今の記録と貼った記録を並べて「戻す／やめる」（レビュー 高1）
    askRestore(rec, '貼った記録：');
  });
  let pendingRestore = null;
  $('#restore-dialog').addEventListener('close', () => {
    const d = $('#restore-dialog');
    if (d.returnValue === 'restore' && pendingRestore && pendingRestore.undo) {
      state = pendingRestore.state; if (pendingRestore.ledger) ledger = pendingRestore.ledger;
      save(); renderSettings();
      try { localStorage.removeItem(BACKUP_KEY); } catch (e) { /* */ }
      $('#undo-restore').hidden = true; restoredLogLen = -1;
      $('#io-msg').textContent = '取り消しました（戻す前の記録になりました）。';
    } else if (d.returnValue === 'restore' && pendingRestore) {
      applyRecord(pendingRestore);
      $('#paste-box').hidden = true; $('#paste-text').value = '';
      $('#io-msg').textContent = '戻しました。まちがえたときは、練習する前に「取り消す」を押します。';
    }
    pendingRestore = null; d.returnValue = '';
  });
  $('#undo-restore').addEventListener('click', () => {
    let t = null;
    try { t = localStorage.getItem(BACKUP_KEY); } catch (e) { /* */ }
    // 戻したあとに練習していたら取り消さない（その練習が消えるため・再レビュー 中1）
    if (!t || state.log.length !== restoredLogLen) {
      $('#undo-restore').hidden = true;
      $('#io-msg').textContent = t ? '戻したあとに練習したので、取り消せません（今の記録のままです）。' : '取り消しに使う記録がありません。';
      return;
    }
    try { askRestore(readRecord(t), '取り消したあとの記録：', true); } catch (e) { $('#io-msg').textContent = '取り消しに使う記録が読めませんでした。'; }
  });
  $('#export').addEventListener('click', () => {
    const blob = new Blob([recordText()], { type: 'application/json' });
    const a = h('a', { href: URL.createObjectURL(blob), download: `単語れんしゅう記録_${C.dayKey(now())}.json` });
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    $('#io-msg').textContent = '書き出しました。新しい端末で「記録を読みこむ」から選んでください。';
  });
  $('#import').addEventListener('click', () => $('#import-file').click());
  $('#import-file').addEventListener('change', async (e) => {
    const f = e.target.files[0];
    if (!f) return;
    try {
      askRestore(readRecord(await f.text()), '読みこむ記録：'); // ファイルも同じ確認の画面を通す（再レビュー 低）
    } catch (err) {
      $('#io-msg').textContent = '読みこめませんでした：' + err.message + '。書き出したファイルを選んでください。';
    }
    e.target.value = '';
  });
  const dlg = $('#reset-dialog');
  $('#reset').addEventListener('click', () => dlg.showModal());
  dlg.addEventListener('close', () => {
    if (dlg.returnValue === 'reset') {
      state = C.newState(); ledger = V.newLedger(); save();
      try { localStorage.removeItem(BACKUP_KEY); } catch (e) { /* 「元にもどせません」と合わせる */ }
      $('#undo-restore').hidden = true; restoredLogLen = -1;
      $('#io-msg').textContent = '記録を消しました。';
      renderSettings();
    }
    dlg.returnValue = '';
  });

  // ======================================================================
  // v2 ホーム（2026-12-05 先生承認・projects/word-ring-v2-spec.md）
  // ② 単語カードで仕分け（わかる＝仕分けずみ／練習にいれる＝練習リスト prefs.flipLearn）・③ やること4つ・自分でやり方・節の練習
  // 記録の名前は今のまま（仕分け・練習リストは前の「カードで仕分け」と同じしくみ）
  // ======================================================================
  const BUDDY = { front: ['A7_hello', 'めくってみて！'], back: ['A3_thinking', 'おぼえてた？'], known: ['A1_correct', 'やったね！'],
    learn: ['A5_cheer', 'いっしょに練習しよう！'], done: ['A6_champion', 'ぜんぶ仕分けた！'] };
  let wc = { open: false, last: null };   // カードの裏表・最後の操作（元に戻す用）
  const buddy = (k) => { const [img, say] = BUDDY[k]; $('#buddy-img').src = `${A}char/${img}.png`; $('#buddy-say').textContent = say; };
  // 仕分けるカード：えらんだレッスンの語のうち、まだ仕分けていない・練習リストにも入れていない語（レッスン・番号の順）
  const wcPool = () => { const inList = new Set(prefs.flipLearn || []); return selNotes().filter((n) => !C.isSorted(state, n.id) && !inList.has(n.id)); };
  const spanText = (parts) => parts.map(([t, b]) => (b ? h('b', {}, t) : t));
  function renderHome2(msg) {
    const sel = selNotes(), pool = wcPool(), note = pool[0];
    const known = sel.filter((n) => C.isSorted(state, n.id)).length, learn = learnIds().length;
    const card = $('#wc-card');
    if (!note) {
      card.replaceChildren(h('p', { class: 'done' }, sel.length ? 'えらんだレッスンの語は、ぜんぶ仕分けました！ ③で練習しよう' : 'レッスンをえらんでね'));
      $('#wc-known').disabled = $('#wc-learn').disabled = true;
      buddy(sel.length ? 'done' : 'front');
    } else {
      const face = wc.open
        ? h('button', { type: 'button', 'aria-label': `${note.word}：${note.meaning}（タップで表にもどす）`, onclick: () => { wc.open = false; renderHome2(); } },
          h('span', { class: 'wb', lang: 'en' }, note.word), h('p', { class: 'm' }, note.meaning),
          h('p', { class: 'ex', lang: 'en' }, ...spanText(note.example)),
          h('span', { class: 'tap' }, '🔊 もう一度きく', h('span', { class: 'key-only' }, '：↑ キー')))
        : h('button', { type: 'button', 'aria-label': `${note.word}（タップで意味）`, onclick: () => { wc.open = true; sfx('flip'); speak(wordSay(note)); renderHome2(); } },
          h('span', { class: 'w', lang: 'en' }, note.word), h('p', { class: 'tap' }, 'タップして裏（意味・例文）を見る'));
      card.replaceChildren(face, h('span', { class: 'tab' }, `L${note.lesson}`), h('span', { class: 'cnt' }, `${known + learn + 1} / ${sel.length}`));
      $('#wc-known').disabled = $('#wc-learn').disabled = false;
      if (!wc.last) buddy(wc.open ? 'back' : 'front');
    }
    $('#wc-note').replaceChildren('練習リスト ', h('b', {}, String(learn)), ' 語 ・ わかる ', h('b', {}, String(known)), ' 語');
    $('#n-learn').textContent = `${learn}語`;
    $('#home2-msg').textContent = msg || '';
  }
  function wcAct(kind) {
    const note = wcPool()[0];
    if (!note) return;
    if (kind === 'known') { C.selfSort(state, note.id, now()); save(); sfx('correct'); }
    else { prefs.flipLearn = [...new Set((prefs.flipLearn || []).concat(note.id))]; savePrefs(); sfx('click'); }
    wc = { open: false, last: { kind, id: note.id, word: note.word } };
    buddy(kind);
    const u = $('#wc-undo');
    u.hidden = false;
    u.replaceChildren(h('span', {}, `「${note.word}」を${kind === 'known' ? '「わかる」に' : '練習リストに'}入れました`), h('button', { type: 'button', onclick: wcUndo }, '元に戻す'));
    renderHome2();
    const b = $('#wc-card button'); if (b) b.focus({ preventScroll: true });
  }
  function wcUndo() {
    const l = wc.last; if (!l) return;
    if (l.kind === 'known') { C.unselfSort(state, l.id); save(); }
    else { prefs.flipLearn = (prefs.flipLearn || []).filter((id) => id !== l.id); savePrefs(); }
    wc = { open: false, last: null };
    $('#wc-undo').hidden = true; sfx('click');
    renderHome2();
  }
  $('#wc-known').addEventListener('click', () => wcAct('known'));
  $('#wc-learn').addEventListener('click', () => wcAct('learn'));
  // ③ やること
  $('#do-quiz').addEventListener('click', () => { savePrefs(); location.href = `stadium.html?mode=mix&lessons=${selLessons().join(',')}`; });
  $('#do-learn').addEventListener('click', () => {
    const ids = learnIds();
    if (!ids.length) { renderHome2('練習リストはまだ空です。まず②で「練習にいれる」語をえらぼう'); return; }
    startSession({ mode: 'focus', noteIds: ids, types: ['w2m'], anyStage: true, retryWrong: true, label: '練習リスト（訳の4択）' });
  });
  $('#do-clause').addEventListener('click', () => {
    const p = $('#clause-pick'), open = p.hidden;
    p.hidden = !open; $('#do-clause').setAttribute('aria-expanded', String(open));
    if (open) $('#clause-practice').focus();
  });
  $('#clause-match').addEventListener('click', () => { savePrefs(); location.href = `stadium.html?mode=clause&lessons=${selLessons().join(',')}`; });
  $('#clause-practice').addEventListener('click', () => startClause(selNotes().filter((n) => n.clause), 'えらんだレッスン'));
  $('#do-custom').addEventListener('click', () => show('custom'));

  // ---------- 自分でやり方をえらぶ ----------
  const CRANGE_IDS = { list: () => learnIds(), weak: () => leechIds(), star: () => starIds(), all: () => selNotes().map((n) => n.id) };
  function renderCustom() {
    prefs.cType = prefs.cType || 'w2m'; prefs.cRange = prefs.cRange || 'today';
    const c = C.counts(D, state, now(), selLessons());
    $('#custom-sub').textContent = `えらんだレッスン：${W.label(selLessons())}`;
    $('#cr-today').textContent = c.fresh + c.review + c.learning; $('#cr-forgot').textContent = c.review + c.learning;
    $('#cr-list').textContent = learnIds().length; $('#cr-weak').textContent = leechIds().length; $('#cr-star').textContent = starIds().length;
    $('#cr-all').textContent = selNotes().length;
    for (const b of document.querySelectorAll('[data-ctype]')) b.setAttribute('aria-pressed', String(b.dataset.ctype === prefs.cType));
    for (const b of document.querySelectorAll('[data-crange]')) {
      b.setAttribute('aria-pressed', String(b.dataset.crange === prefs.cRange));
      b.disabled = prefs.cType === 'clause' && (b.dataset.crange === 'today' || b.dataset.crange === 'forgot');   // 節は語の記録を使わないので「語の範囲」だけ
    }
    if (prefs.cType === 'clause' && (prefs.cRange === 'today' || prefs.cRange === 'forgot')) { prefs.cRange = 'all'; renderCustom(); }
  }
  for (const b of document.querySelectorAll('[data-ctype]')) b.addEventListener('click', () => { prefs.cType = b.dataset.ctype; savePrefs(); sfx('click'); $('#custom-msg').textContent = ''; renderCustom(); });
  for (const b of document.querySelectorAll('[data-crange]')) b.addEventListener('click', () => { prefs.cRange = b.dataset.crange; savePrefs(); sfx('click'); $('#custom-msg').textContent = ''; renderCustom(); });
  $('#custom-back').addEventListener('click', () => show('home'));
  $('#custom-go').addEventListener('click', () => {
    const type = prefs.cType, range = prefs.cRange;
    if (type === 'clause') {
      const ids = new Set(CRANGE_IDS[range]());
      const notes = D.notes.filter((n) => ids.has(n.id) && n.clause);
      if (!notes.length) { $('#custom-msg').textContent = 'この範囲には節の問題がありません'; return; }
      startClause(notes, '自分でえらんだ範囲'); return;
    }
    const base = range === 'today' ? { mode: 'normal', lessons: selLessons() } : sessionFor(range);
    const s = Object.assign({}, base, { types: [type], anyStage: true });
    if (s.mode === 'focus' && !s.noteIds.length) { $('#custom-msg').textContent = 'この範囲の語はまだありません'; return; }
    if (!C.pickNext(D, state, now(), s)) { $('#custom-msg').textContent = range === 'forgot' ? '忘れたころに出す語は、今はありません' : 'この組み合わせで今出せる問題はありません'; return; }
    startSession(s);
  });

  // ---------- 節ディクテーション（練習）：時間なし・1文ずつ・まちがえた節はその回の最後にもう一度 ----------
  const CL_ROUND = 10;
  let cl = null;   // { queue: [note], done, right, missed: Set, label, cur, answered }
  const loose = (t) => String(t).toLowerCase().replace(/[’‘`]/g, "'").replace(/[^a-z0-9' ]/g, ' ').replace(/\s+/g, ' ').trim();
  const clauseSay = (n) => ({ id: n.id, kind: 'clause', text: n.clause });
  function startClause(notes, label) {
    if (!notes.length) { if (V2) renderHome2('えらんだレッスンには節の問題がありません'); return; }
    const pick = shuffle(notes).slice(0, CL_ROUND);
    cl = { queue: pick, total: pick.length, done: 0, right: 0, missed: new Set(), label, cur: null, answered: false };
    show('clause');
    clNext();
  }
  function clNext() {
    if (!cl) return;
    if (!cl.queue.length) return clEnd();
    const n = cl.cur = cl.queue.shift(); cl.answered = false;
    $('#cl-count').textContent = cl.queue.length + 1;
    $('#cl-bar').style.width = `${(100 * cl.done) / (cl.total + cl.missed.size || 1)}%`;
    $('#cl-slots').textContent = [...n.clause].map((ch) => (ch === ' ' ? ' ' : /[,;:'’-]/.test(ch) ? ch : '_')).join('');
    const inp = $('#cl-in'); inp.value = ''; inp.className = ''; inp.readOnly = false;
    $('#cl-ans').replaceChildren(); $('#cl-next').hidden = true;
    inp.focus();
    speak(clauseSay(n));
  }
  function clCheck() {
    if (!cl || cl.answered) return;
    const v = $('#cl-in').value; if (!v.trim()) return;
    const n = cl.cur, ok = loose(v) === loose(n.clause);
    cl.answered = true; cl.done++;
    if (ok) cl.right++; else if (!cl.missed.has(n.id)) { cl.missed.add(n.id); cl.queue.push(n); }   // まちがえた節は最後にもう一度（1回だけ）
    sfx(ok ? 'correct' : 'wrong');
    const inp = $('#cl-in'); inp.readOnly = true; inp.classList.add(ok ? 'right' : 'wrong');
    $('#cl-ans').replaceChildren(h('b', {}, ok ? '正解！' : '正しくは'), h('span', { class: 'en', lang: 'en' }, n.clause), `${n.word}：${n.meaning}`);
    $('#cl-next').hidden = false; $('#cl-next').focus();
  }
  function clEnd() {
    const c = cl; cl = null;
    show('home');
    if (c && c.done) {
      $('#end-h').textContent = '節ディクテーション、おしまい！';
      $('#end-msg').textContent = `${c.done} 回答えました（正解 ${c.right}）・まちがえた節 ${c.missed.size}`;
      $('#end-again').hidden = true; endAgain = null;
      $('#end').showModal(); sfx('fanfare');
    }
  }
  $('#cl-form').addEventListener('submit', (e) => { e.preventDefault(); clCheck(); });
  $('#cl-next').addEventListener('click', clNext);
  $('#cl-say').addEventListener('click', () => { if (cl && cl.cur) speak(clauseSay(cl.cur)); $('#cl-in').focus(); });
  $('#cl-quit').addEventListener('click', () => clEnd());
  document.addEventListener('keydown', (e) => {
    if ($('#clause').hidden || !cl) return;
    if (e.key === 'Control') { e.preventDefault(); $('#cl-say').click(); return; }
    if (e.key === 'Enter' && cl.answered && e.target !== $('#cl-next')) { e.preventDefault(); clNext(); }
  });
  // ホームのカード：↑ でもう一度聞く・Enter／Space で裏返す（カードにフォーカスがあるとき）
  document.addEventListener('keydown', (e) => {
    if (!V2 || $('#home').hidden || document.querySelector('dialog[open]')) return;
    if (e.key === 'ArrowUp' && wc.open) { const n = wcPool()[0]; if (n) { e.preventDefault(); speak(wordSay(n)); } }
  });

  // テスト用：今の問題・記録・時間の倍率
  window.VocabApp = { get state() { return state; }, get ledger() { return ledger; }, get current() { return current; }, get prefs() { return prefs; }, get clause() { return cl; }, V2, ROUND };
  show('home');
  $('#start').focus();
})();
