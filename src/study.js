// 勉強の時間を測る流れ(v13)。読書記録の「読む → 開始前 → 読書中 → 読書終了」と同じ形にする
//  ・＋の一覧(QuickMenu) ・何で勉強するか選ぶ窓(StartSheet) ・開始前/勉強中の画面(StudyScreen) ・下の帯(MiniBar) ・メモ(MemoSheet)
import React, { useEffect, useRef, useState } from 'react';
import { html, today, uuid, lsGet, lsSet, lsJson, Sheet } from './core.js';
import { Icon } from './icons.js';
import * as store from './store.js';
import { sum, fmtMin, lane, entries, counted, goalOf, byRecent, labelOf, mmss, parseTime, shortTitle } from './logic.js';
import { MODE, EARLY_MS, useTick, clock, chime, runningList, useActions, startTrack, RunBtns, endOf } from './parts.js';
import { PlayLink, Thumb, isVideo, KIND, placeText, urlOf } from './tracks.js';
import { activeSubjects, bookPlace, WORDS, stepOf } from './plan.js';
import { bookOf } from './book.js';
import { howOf, waysOf, withMemo } from './setup.js';
import { spanOf, vidOf } from './player.js';
import { TopicTabs, inTopic, liveTopic } from './topic.js';
import { Mascot } from './art.js';

// 参考書を「何ページ目から」始めたか。前回の続きと違うところから始めたときだけ覚える(記録したら消す)
const FROM = 'manabi:from';
const lastOf = (tr) => WORDS[tr.id] || bookOf(store.getState(), tr.id)?.pages || Infinity;
export const startPageOf = (tr) => {
  const f = lsJson(FROM, null), p = bookPlace(tr).page || 1;
  return f?.id === tr.id ? f.page : p >= lastOf(tr) + stepOf(tr) ? 1 : p; // 最後まで読んだ本は最初から
};
export const setStartPage = (tr, page) => lsSet(FROM, page ? JSON.stringify({ id: tr.id, page }) : null);
export const isPaged = (tr) => !isVideo(tr) && tr.kind !== 'web' && tr.kind !== 'video';

// 参考書・問題か、動画か
export const kindOf = (tr) => (tr.kind === 'video' ? 'video' : 'book');
export const KINDS = [['book', 'book', '参考書・問題'], ['video', 'play', '動画']];

/* ---- ＋を押したとき ---- */
export function QuickMenu({ s, onClose, open }) {
  const run = runningList(s)[0];
  const go = (x) => () => { onClose(); x(); };
  const row = (icon, label, sub, on) => html`<button class="quick" onClick=${on}><${Icon} name=${icon} size=${22} /><span>${label}<small>${sub}</small></span></button>`;
  return html`<${Sheet} title="なにをする？" onClose=${onClose}>
    ${row('clock', run ? 'タイマーの画面を開く' : '勉強を始める', run ? run.name : '参考書か動画を選んで、時間を測る', go(() => open(run ? { type: 'timer', key: run.key } : { type: 'start' })))}
    ${row('pen', '記録する', 'どこまで・何分をあとから。直すのもここ', go(() => open({ type: 'new' })))}
    ${row('pin', 'メモを残す', '見直したい場面・ページ', go(() => open({ type: 'memo' })))}
    ${row('play', '動画を登録', 'リンクを貼って、文法・スピーキングなどに分ける', go(() => { location.hash = '#/add/video'; }))}
    ${row('plus', '参考書などを登録', 'バーコード・題で探す・サイト', go(() => { location.hash = '#/add'; }))}
  <//>`;
}

/* ---- 何で勉強するか: 先に 参考書か動画か、次に教材 ---- */
export function StartSheet({ s, toast, onClose, open }) {
  const t = today();
  const subs = activeSubjects(s, t);
  const live = new Set(subs.map((x) => x.id));
  const list = byRecent(s, s.tracks.filter((x) => live.has(x.subject_id)));
  const [kind, setKindS] = useState(() => lsGet('manabi:startkind') || (list[0] ? kindOf(list[0]) : 'book'));
  const setKind = (k) => { setKindS(k); lsSet('manabi:startkind', k); };
  const nameOf = (id) => s.subjects.find((x) => x.id === id)?.name || '';
  const ofKind = list.filter((x) => kindOf(x) === kind);
  const [topicIn, setTopic] = useState('');
  const topic = kind === 'video' ? liveTopic(ofKind, topicIn) : '';
  const shown = ofKind.filter((x) => inTopic(x, topic));
  const timer = (sub, way) => { startTimer(sub, way, toast); open({ type: 'timer', key: 'timer' }); };
  return html`<${Sheet} title="何で勉強する？" onClose=${onClose}>
    <div class="kinds three" role="group" aria-label="何でやる">${[...KINDS, ['none', 'clock', '教材なし']].map(([k, ic, l]) => html`<button key=${k} class=${kind === k ? 'on' : ''} aria-pressed=${kind === k} onClick=${() => setKind(k)}><${Icon} name=${ic} size=${20} /><span>${l}</span></button>`)}</div>
    ${kind === 'video' && html`<${TopicTabs} list=${ofKind} value=${topic} onChange=${setTopic} />`}
    ${kind === 'none'
      ? subs.map((x) => html`<div class="card" key=${x.id}><b class="card-t">${x.name}</b><div class="chips">${waysOf(s, x.id).map((w) => html`<button class="chip" key=${w.name} onClick=${() => timer(x, w.name)}>${w.name}</button>`)}<button class="chip" onClick=${() => timer(x)}>${waysOf(s, x.id).length ? 'そのほか' : '時間を測る'}</button></div></div>`)
      : shown.map((tr) => html`<button class="mat card" key=${tr.id} onClick=${() => open(tr.started_at ? { type: 'timer', key: tr.id } : { type: 'ready', id: tr.id })}>
          <${Thumb} s=${s} tr=${tr} /><span class="grow"><span class="mat-n">${tr.name}</span><small>${nameOf(tr.subject_id)}${tr.topic ? ` ・ ${tr.topic}` : ''} ・ ${tr.started_at ? '測っています' : `次は ${placeText(tr, 'focus')}`}</small></span><${Icon} name="right" size=${16} /></button>`)}
    ${kind !== 'none' && !shown.length && html`<div class="blank"><p>${kind === 'video' ? '動画' : '参考書・問題'}がまだありません。</p><a class="btn primary wide" href="#/add">教材を登録する</a></div>`}
  <//>`;
}

export function startTimer(sub, way, toast) {
  if (store.getTimer()) { toast({ text: 'いま測っているものを出します' }); return; }
  store.setTimer({ subject_id: sub.id, at: new Date().toISOString(), mode: 'focus', ...(way ? { way } : {}) });
}

/* ---- 始めるページ(参考書) ---- */
function StartPage({ s, tr }) {
  const [v, setV] = useState(() => startPageOf(tr));
  const max = WORDS[tr.id] || bookOf(s, tr.id)?.pages || 3000;
  const put = (n) => { const x = Math.max(1, Math.min(max, n || 1)); setV(x); setStartPage(tr, x); };
  const word = WORDS[tr.id];
  return html`<div class="read-page"><label for="startPage">${word ? '始める番号' : '始めるページ'}<small>${word ? '何番から' : '何ページ目から'}</small></label>
    <div><button type="button" onClick=${() => put(v - 1)} aria-label="1つもどす">−</button>
      <input id="startPage" type="text" inputmode="numeric" value=${v} onFocus=${(e) => e.target.select()} onChange=${(e) => { const x = Number(e.target.value.normalize('NFKC').replace(/\D/g, '')); if (x) put(x); else setV(''); }} onBlur=${() => v || put(startPageOf(tr))} />
      <button type="button" onClick=${() => put(v + 1)} aria-label="1つ進める">＋</button></div></div>`;
}

/* ---- 開始前の画面 ---- */
function Ready({ s, tr, toast, open, onClose }) {
  const video = isVideo(tr);
  const [last] = useState(() => lsGet('manabi:mode') || 'focus');
  const order = video ? (last === 'listen' ? ['listen', 'focus'] : ['focus', 'listen']) : ['focus'];
  const sub = s.subjects.find((x) => x.id === tr.subject_id);
  const from = (m) => { const p = lane(tr, m); return p.finished ? `${p.lap + 1}周目を最初から` : `${labelOf(tr, p.n || 1).text}を${p.t ? `${mmss(p.t)}から` : '最初から'}`; };
  const verb = (m) => (!video ? (urlOf(tr) ? '開いて始める' : '勉強を始める') : m === 'listen' ? 'ながらで聞く' : '集中して見る');
  const start = (m, main) => {
    const cls = main ? 'bigstart' : 'substart', inner = html`<b>${verb(m)}</b><small>${video ? from(m) : 'すぐに時間を測り始めます'}</small>`;
    if (video && lane(tr, m).finished) return html`<button key=${m} class=${cls} onClick=${() => store.newLap(tr.id, m).then((r) => toast({ text: `${r.lap}周目の${labelOf(tr, 1).text}からです。もう一度押すと始まります` })).catch((err) => toast({ text: err.message }))}>${inner}</button>`;
    return html`<${PlayLink} key=${m} s=${s} tr=${tr} mode=${m} toast=${toast} open=${open} cls=${cls}>${inner}<//>`;
  };
  return html`<div class="study ready" role="dialog" aria-label="勉強を始める">
    <button class="btn quiet small study-x" onClick=${onClose}>やめる</button>
    <div class="study-art"><${Thumb} s=${s} tr=${tr} mode=${order[0]} /></div>
    <p class="state">開始前</p><h2>${tr.name}</h2><p class="fine">${[sub?.name, KIND[tr.kind]].filter(Boolean).join(' ・ ')}</p>
    ${isPaged(tr) ? html`<${StartPage} key=${tr.id} s=${s} tr=${tr} />`
      : video ? html`<div class="read-page"><label>次はここから<small>${shortTitle(lane(tr, order[0]).title).slice(0, 34)}</small></label><button class="btn small" onClick=${() => open({ type: 'items', id: tr.id, mode: order[0] })}>変える</button></div>`
      : html`<div class="read-page"><label>次はここから<small>${placeText(tr, 'focus')}</small></label></div>`}
    <p class="fine kind-hint">${video ? order[0] === 'listen' ? '押すと動画が開きます。ながらは時間を測りません' : '押すと動画が開いて測り始めます。止めるときは、ここに戻って「一時停止」' : ''}</p>
    ${start(order[0], true)}
    ${order[1] && html`<p class="fine kind-hint">ほかの見方で始める</p>`}
    <div class="substarts">${order[1] && start(order[1])}
      ${video && html`<button class="substart" onClick=${() => { startTrack(tr, 'focus', toast); open({ type: 'timer', key: tr.id }); }}><b>時間だけ測る</b><small>動画は別の画面で見る</small></button>`}</div>
    <button class="direct" onClick=${() => { onClose(); open({ type: 'move', id: tr.id, mode: order[0] }); }}>タイマーを使わず、あとから記録する</button>
  </div>`;
}

/* ---- 暗い幕: 測っている間、しばらく触らなければ画面を暗くする(読書記録と同じ 6秒 / 起こしたあと 20秒) ---- */
export const dimOn = () => lsGet('manabi:dim') !== 'off';
function useVeil(on) {
  const [dark, setDark] = useState(false);
  const at = useRef(0);
  useEffect(() => {
    if (!on) { setDark(false); return undefined; }
    at.current = Date.now() + 6000;
    const id = setInterval(() => { if (Date.now() >= at.current && document.activeElement?.tagName !== 'INPUT') setDark(true); }, 500);
    return () => clearInterval(id);
  }, [on]);
  // 別のアプリやロック画面から戻ったときは、暗いままにせず時間を見せる
  useEffect(() => {
    const f = () => { if (document.visibilityState === 'visible') wake(); };
    document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  }, []);
  useEffect(() => {
    if (!dark) return undefined;
    const metas = [...document.querySelectorAll('meta[name="theme-color"]')].map((m) => [m, m.content]);
    metas.forEach(([m]) => { m.content = '#000000'; });
    return () => metas.forEach(([m, c]) => { m.content = c; });
  }, [dark]);
  const wake = () => { at.current = Date.now() + 20000; setDark(false); };
  return { dark, wake };
}

/* ---- 勉強中の画面 ---- */
function Running({ s, x, toast, open, onClose, covered }) {
  useTick(!x.paused);
  const { toggle, finish } = useActions(toast);
  const awake = !x.paused;
  useEffect(() => {
    if (!awake || !navigator.wakeLock) return undefined;
    let lock = null, gone = false;
    const ask = () => { if (document.visibilityState === 'visible') navigator.wakeLock.request('screen').then((l) => { if (gone) l.release(); else lock = l; }).catch(() => {}); };
    ask();
    document.addEventListener('visibilitychange', ask);
    return () => { gone = true; lock?.release().catch(() => {}); document.removeEventListener('visibilitychange', ask); };
  }, [awake]);
  const veil = useVeil(awake && !covered && dimOn());
  // 区切りの合図: 0=なし / 25 / 50(分)。音とふるえで知らせる(計測は止めない)
  const [pomo, setPomoS] = useState(() => Number(lsGet('manabi:pomo')) || 0);
  const setPomo = (v) => { setPomoS(v); lsSet('manabi:pomo', v ? String(v) : null); };
  const round = useRef(null);
  const ms = x.ms();
  const nowRound = pomo ? Math.floor(ms / (pomo * 60e3)) : 0;
  useEffect(() => { if (round.current != null && nowRound > round.current) chime(); round.current = nowRound; }, [nowRound, pomo]);
  const tr = x.tr, video = tr && isVideo(tr);
  const t0 = today(), goal = goalOf(s).day;
  const done = sum(entries(s).filter((e) => e.day === t0 && counted(e))) + (x.mode === 'listen' ? 0 : Math.floor(ms / 60e3));
  const early = ms < EARLY_MS;
  const hear = x.mode === 'listen' && video; // ながらは時間を見せない・聞かない
  const p = tr && lane(tr, x.mode), sp = video && spanOf(tr, x.mode);
  const url = tr && (video ? p.url : urlOf(tr));
  const inApp = video && x.mode !== 'listen' && howOf(s, tr.id) === 'app' && vidOf(p.url);
  const quit = async () => { if (await finish(x, false)) { if (tr) setStartPage(tr, null); onClose(); } };
  const again = inApp ? html`<button class="btn" onClick=${() => open({ type: 'play', id: tr.id, mode: x.mode })}>動画にもどる</button>`
    : url ? html`<a class="btn" href=${url} target="_blank" rel="noopener" onClick=${() => x.paused && toggle(x)}>${x.paused ? `${video ? '動画' : '教材'}を開き直す` : video ? '動画を開く' : '教材を開く'}</a>` : null;
  return html`<div class="study" role="dialog" aria-label="勉強の時間" onPointerDown=${veil.wake}>
    <button class="btn quiet small study-x" onClick=${onClose}>${hear ? '閉じる（あとで記録できます）' : '閉じる（計測は続きます）'}</button>
    <div class="study-art"><${Mascot} rest=${x.paused} /></div>
    <p class="state">${x.paused ? '一時停止中' : x.mode === 'listen' ? 'ながらで聞いています' : '勉強中…'}</p>
    <h2>${x.name}</h2>
    <p class="fine num">${hear ? '' : pomo ? `${nowRound + 1}回目 ・ 区切りまで あと${Math.ceil((pomo * 60e3 - (ms % (pomo * 60e3))) / 60e3)}分` : `今日 ${fmtMin(done)} / 目標 ${fmtMin(goal)}`}</p>
    ${hear ? html`<p class="hear-note">時間は測りません。画面を消して大丈夫です。<br />聞き終わったら「どこまで聞いた？」だけ残します</p>` : html`<div class="reading-time num">${clock(ms)}</div>`}
    ${tr && isPaged(tr) && html`<${StartPage} key=${tr.id} s=${s} tr=${tr} />`}
    ${video && html`<div class="read-page"><label>始めた動画<small>${shortTitle(p.title).slice(0, 34)}</small></label><b class="code num">${sp?.now ? `いま ${sp.now}` : `${labelOf(tr, p.n || 1).text}${p.t ? ` ${mmss(p.t)}` : ''}`}</b></div>`}
    <${RunBtns} x=${x} toast=${toast} onEnd=${() => open(endOf(x))} />
    <div class="study-btns">
      ${again}${tr ? html`<button class="btn" onClick=${() => open({ type: 'memo', id: tr.id })}>メモ</button>` : html`<button class="btn" onClick=${quit}>やめる</button>`}
    </div>
    <div class="study-l">${tr && html`<button class="link" onClick=${quit}>${early ? 'まちがえて始めた（記録しない）' : '記録しないでやめる'}</button>`}</div>
    ${!hear && html`<details class="study-more"><summary>区切りの合図${pomo ? `：${pomo}分ごと` : ''}</summary><div class="seg" role="group" aria-label="区切り">${[[0, 'なし'], [25, '25分ごと'], [50, '50分ごと']].map(([v, l]) => html`<button key=${v} class=${pomo === v ? 'on' : ''} aria-pressed=${pomo === v} onClick=${() => setPomo(v)}>${l}</button>`)}</div></details>`}
    ${veil.dark && html`<button class="veil" onPointerDown=${(e) => e.stopPropagation()} onClick=${veil.wake}><span>タップで明るくする</span></button>`}
  </div>`;
}

const OPEN = 'manabi:open';
export function reopen(s) {
  const key = lsGet(OPEN);
  return key && runningList(s).some((x) => x.key === key) ? { key } : null;
}
// view = { key: 教材の id か 'timer', ready: 開始前の画面を出してよいか }。閉じても計測は続く
export function StudyScreen({ s, view, toast, open, onClose, covered }) {
  const x = runningList(s).find((r) => r.key === view.key);
  const tr = s.tracks.find((r) => r.id === view.key);
  const seen = useRef(false);
  if (x) seen.current = true;
  const gone = !x && (seen.current || !view.ready || !tr);
  useEffect(() => { if (gone) onClose(); }, [gone]);
  // iPhone が裏でアプリを終わらせても、開き直したらこの画面に戻れるように覚えておく
  const on = !!x;
  useEffect(() => { if (!on) return undefined; lsSet(OPEN, view.key); return () => lsSet(OPEN, null); }, [on, view.key]);
  useEffect(() => { document.body.classList.add('studying'); return () => document.body.classList.remove('studying'); }, []);
  if (gone) return null;
  return x ? html`<${Running} s=${s} x=${x} toast=${toast} open=${open} onClose=${onClose} covered=${covered} />` : html`<${Ready} s=${s} tr=${tr} toast=${toast} open=${open} onClose=${onClose} />`;
}

/* ---- 下の帯: 測っている間、どの画面でも下に出る ---- */
export function MiniBar({ s, open, toast }) {
  const { toggle } = useActions(toast);
  const list = runningList(s);
  useTick(list.some((x) => !x.paused));
  if (!list.length) return null;
  return html`<div class="minis">${list.map((x) => html`<div class="mini-reading" key=${x.key}><button class="mini-open" onClick=${() => open({ type: 'timer', key: x.key })} aria-label=${`${x.name}のタイマーを開く`}>
    ${x.tr ? html`<${Thumb} s=${s} tr=${x.tr} mode=${x.mode} />` : html`<span class="thumb plain"><${Icon} name="clock" size=${20} /></span>`}
    <span class="grow"><small>${x.paused ? '一時停止中' : `${MODE[x.mode]}で勉強中`}・${x.name}</small><b class="num">${x.mode === 'listen' && x.tr ? '聞いています' : clock(x.ms())}</b></span></button>
    ${x.mode === 'listen' && x.tr ? '' : html`<button class="mini-b go" onClick=${() => toggle(x)} aria-label=${x.paused ? '再開' : '一時停止'}><${Icon} name=${x.paused ? 'play' : 'pause'} size=${24} /></button>`}
    <button class="mini-b" onClick=${() => open(endOf(x))} aria-label=${x.mode === 'listen' && x.tr ? 'ここまで聞いた' : '勉強終了'}><${Icon} name="stop" size=${22} /></button></div>`)}</div>`;
}

/* ---- メモ: 見直したい場面(動画)・ページ(参考書) ---- */
export function MemoSheet({ s, id, toast, onClose }) {
  const t = today();
  const live = new Set(activeSubjects(s, t).map((x) => x.id));
  const list = byRecent(s, s.tracks.filter((x) => (live.has(x.subject_id) || x.id === id) && x.kind !== 'web'));
  const [tid, setTid] = useState(id && list.some((x) => x.id === id) ? id : list[0]?.id || '');
  const tr = list.find((x) => x.id === tid);
  const video = tr && isVideo(tr);
  const [n, setN] = useState(''), [time, setTime] = useState(''), [text, setText] = useState('');
  const pick = (x) => { setTid(x); setN(''); setTime(''); };
  const save = async (e) => {
    e.preventDefault();
    const at = video ? parseTime(time) : null;
    if (at === undefined) { toast({ text: '時間は 9:50 のように入れてください' }); return; }
    if (!text.trim() && !at && !n) { toast({ text: 'メモを書いてください' }); return; }
    const num = Number(n) || (video ? Math.min(tr.items.length, lane(tr, tr.started_mode || 'focus').n || 1) : startPageOf(tr));
    try {
      await store.savePref('study_setup', withMemo(store.getState(), tr.id, { id: uuid(), n: num, t: at || 0, text: text.trim().slice(0, 100), day: t }));
      onClose(); toast({ text: 'メモを残しました。教材の「見直したい所」に出ます' });
    } catch (err) { toast({ text: err.message }); }
  };
  if (!tr) return html`<${Sheet} title="メモを残す" onClose=${onClose}><div class="blank"><p>先に教材を登録してください。</p><a class="btn primary wide" href="#/add">教材を登録する</a></div><//>`;
  return html`<${Sheet} title="メモを残す" onClose=${onClose}><form class="form" onSubmit=${save}>
    <div class="pickrow" role="group" aria-label="教材">${list.map((x) => html`<button type="button" key=${x.id} class=${'chip' + (x.id === tid ? ' on' : '')} aria-pressed=${x.id === tid} onClick=${() => pick(x.id)}>${x.name}</button>`)}</div>
    ${video ? html`<div class="two"><label>動画<select value=${n || Math.min(tr.items.length, lane(tr, tr.started_mode || 'focus').n || 1)} onChange=${(e) => setN(e.target.value)}>${tr.items.map((x, i) => html`<option key=${i} value=${i + 1}>${labelOf(tr, i + 1).text} ${shortTitle(x.title).slice(0, 18)}</option>`)}</select></label>
        <label>時間<input value=${time} onChange=${(e) => setTime(e.target.value)} placeholder="9:50" inputmode="text" /></label></div>`
      : html`<label>${WORDS[tr.id] ? '番号' : 'ページ'}<input type="text" inputmode="numeric" value=${n} placeholder=${startPageOf(tr)} onChange=${(e) => setN(e.target.value.normalize('NFKC').replace(/\D/g, '').slice(0, 4))} /></label>`}
    <label>何を見直す？<textarea rows="3" value=${text} maxlength="100" onChange=${(e) => setText(e.target.value)} placeholder="例：係数のところがあやしい"></textarea></label>
    <button class="btn primary">メモを残す</button></form><//>`;
}
