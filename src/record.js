// 「記録する」の窓(v7)。バイト中などに何本か一気に聞いて、あとで1回で記録するのが中心。
//  動画: 何本見たかを選ぶ → 動画の長さと速さから時間が自動で入る → 保存
//  参考書・問題集・サイト: 時間と、進んだところ(なくてもよい)
import React, { useState, useRef, useEffect } from 'react';
import { html, today, uuid, addDays, dateShort, Sheet } from './core.js';
import { Icon } from './icons.js';
import * as store from './store.js';
import { lane, shortTitle, mmss, parseTime, fmtMin, colorOf, byRecent, estMinutes, guessTo, lapOf } from './logic.js';
import { Thumb, isVideo } from './tracks.js';
import { bookPlace, WORDS, statusOf } from './plan.js';
import { getPos, clearPos, speedOf, SPEEDS } from './player.js';
import { withMemo } from './setup.js';
import { bookOf } from './book.js';

const isNum = (v, a, b) => Number.isInteger(v) && v >= a && v <= b;
// 測りっぱなしと思われる長さ(分)。これを超えたら測った時間は使わない
const limit = (mode) => (mode === 'listen' ? 600 : 180);
const measured = (tr, mode) => {
  if (!tr.started_at || (tr.started_mode || 'focus') !== mode) return 0;
  const end = tr.paused_at ? new Date(tr.paused_at).getTime() : Date.now();
  const m = Math.max(1, Math.round((end - new Date(tr.started_at).getTime()) / 60000));
  return m > limit(mode) ? 0 : m;
};

// 上の帯: どの教材の記録か(最近使った順)。押すと切り替わる
export function Switcher({ s, id, mode, open }) {
  const t = today();
  const live = new Set(s.subjects.filter((x) => statusOf(s, x, t) === 'now').map((x) => x.id));
  const list = byRecent(s, s.tracks.filter((x) => live.has(x.subject_id) || x.id === id));
  // 選んだものが右の外に隠れないように寄せる
  const box = useRef(null);
  useEffect(() => { const el = box.current, on = el && el.querySelector('.on'); if (on) el.scrollLeft = on.offsetLeft - el.offsetLeft - 16; }, [id]);
  return html`<div class="switch" ref=${box} role="group" aria-label="教材を選ぶ">
    ${list.map((tr) => html`<button type="button" key=${tr.id} class=${'sw' + (tr.id === id ? ' on' : '')} style=${{ '--c': colorOf(s, tr.subject_id) }} aria-pressed=${tr.id === id} onClick=${() => open({ type: 'move', id: tr.id, mode, pick: true })}>
      <${Thumb} s=${s} tr=${tr} mode=${mode} /><span>${tr.name}</span></button>`)}
    <button type="button" class=${'sw' + (!id ? ' on' : '')} aria-pressed=${!id} onClick=${() => open({ type: 'record', pick: true, mode })}><span class="thumb plain"><${Icon} name="clock" size=${22} /></span><span>時間だけ記録</span></button>
  </div>`;
}

// 動画の止めた位置を 分・秒 の数字で入れる(読書記録の時計と同じ考え方)。value は秒、max は動画の長さ(秒。分からなければ 0)
export function TimeAt({ value, max, onChange }) {
  const v = Math.max(0, Math.floor(value || 0));
  const cap = max > 0 ? max : 6 * 3600 - 1;
  const put = (sec) => onChange(Math.max(0, Math.min(cap, Math.round(sec) || 0)));
  const m = Math.floor(v / 60), r = v % 60;
  return html`<div class="timeat">
    <div class="timeat-in">
      <button type="button" class="step" onClick=${() => put(v - 10)} disabled=${!v} aria-label="10秒もどす">−10秒</button>
      <label class="tp-num"><input type="number" inputmode="numeric" min="0" max="999" value=${v ? m : ''} placeholder="0" onChange=${(e) => put((Number(e.target.value) || 0) * 60 + r)} aria-label="止めた位置(分)" /><span>分</span></label>
      <label class="tp-num"><input type="number" inputmode="numeric" min="0" max="59" value=${v ? r : ''} placeholder="0" onChange=${(e) => put(m * 60 + Math.min(59, Math.max(0, Number(e.target.value) || 0)))} aria-label="止めた位置(秒)" /><span>秒</span></label>
      <button type="button" class="step" onClick=${() => put(v + 10)} aria-label="10秒すすめる">＋10秒</button>
    </div>
    <p class="tp-note">${v ? html`<b>${mmss(v)}</b> のところまで` : '分と秒を数字で入れてください'}${max ? ` ・ この動画は ${mmss(max)}` : ''}</p>
    <div class="chips wrap">${[60, 300, 600, 900, 1200].filter((x) => !max || x < max).map((x) => html`<button type="button" key=${x} class="chip" onClick=${() => put(v + x)}>＋${x / 60}分</button>`)}</div>
  </div>`;
}

export function TimePick({ auto, note, value, onChange }) {
  const v = value ?? auto ?? 0;
  const put = (n) => onChange(Math.max(0, Math.min(1440, n)));
  return html`<div class="timepick">
    <div class="tp-main"><button type="button" class="step" onClick=${() => put(v - 5)} disabled=${!v} aria-label="5分へらす">−5</button>
      <label class="tp-num"><input type="number" inputmode="numeric" min="0" max="1440" value=${v || ''} placeholder="0" onChange=${(e) => put(Math.round(Number(e.target.value) || 0))} aria-label="かかった時間(分)" /><span>分</span></label>
      <button type="button" class="step" onClick=${() => put(v + 5)} aria-label="5分ふやす">＋5</button></div>
    <p class="tp-note">${v >= 60 ? html`<b>${fmtMin(v)}</b> ` : ''}${value == null ? note || '' : auto ? html`<button type="button" class="link" onClick=${() => onChange(null)}>自動の${fmtMin(auto)}に戻す</button>` : ''}</p>
    <div class="chips wrap">${[15, 30, 60, 90, 120, 180, 300].map((m) => html`<button type="button" key=${m} class=${'chip' + (v === m ? ' on' : '')} onClick=${() => put(m)}>${m === 90 ? '1時間半' : fmtMin(m)}</button>`)}</div>
  </div>`;
}

export function DayPick({ day, onChange }) {
  const t = today(), y = addDays(t, -1);
  const other = day !== t && day !== y;
  return html`<div class="chips wrap" role="group" aria-label="いつ">
    ${[[t, '今日'], [y, '昨日']].map(([d, l]) => html`<button type="button" key=${d} class=${'chip' + (day === d ? ' on' : '')} aria-pressed=${day === d} onClick=${() => onChange(d)}>${l}</button>`)}
    <label class=${'chip date' + (other ? ' on' : '')}>${other ? dateShort(day) : 'ほかの日'}<input type="date" max=${t} value=${day} onChange=${(e) => e.target.value && onChange(e.target.value)} /></label>
  </div>`;
}

// プレーヤーで見ていた場所・測った時間・いまの「次はここ」から、最初に入れておく範囲を決める
function firstGuess(tr, mode, pos) {
  const total = tr.items.length;
  const st = lane(tr, mode);
  const from = st.finished ? 1 : Math.min(st.n || 1, total);
  const p = pos || getPos(tr, mode);
  if (p && p.n >= from && p.n <= total) {
    if (p.done) return { from, to: p.n, mid: '', why: 'player' };
    if ((p.t || 0) >= 5) return { from, to: p.n, mid: mmss(Math.floor(p.t)), why: 'player' };
    if (p.n > from) return { from, to: p.n - 1, mid: '', why: 'player' };
  }
  const min = measured(tr, mode);
  const to = min ? guessTo(tr, from, min, { startT: st.t, speed: speedOf(tr) }) : from;
  return { from, to, mid: '', why: to > from ? 'time' : '' };
}

function Name({ s, tr, onSwitch }) {
  return html`<p class="rec-name"><span class="swatch" style=${{ background: colorOf(s, tr.subject_id) }}></span><b class="grow">${tr.name}</b><button class="link" onClick=${onSwitch}>ほかの教材</button></p>`;
}

function VideoMove({ s, tr, mode, pos, pick, back, onClose, toast, open }) {
  const items = tr.items, total = items.length;
  const [m, setM] = useState(mode || tr.started_mode || 'focus');
  const [g, setG] = useState(() => firstGuess(tr, m, pos));
  const { from, to } = g;
  const [mid, setMid] = useState(!!g.mid); // 最後の本は途中で止めた
  const [midSec, setMidSec] = useState(() => parseTime(g.mid) || 0); // 止めた位置(秒)
  const [noTime, setNoTime] = useState(false); // 時間は記録せず、進んだ場所だけ残す
  const [min, setMin] = useState(null); // null = 自動の時間
  const [day, setDay] = useState(today());
  const [target, setTarget] = useState(''); // 一覧を開いているとき: from / to
  const [note, setNote] = useState('');
  const [memo, setMemo] = useState({ n: 0, time: '', text: '' });
  const [busy, setBusy] = useState(false);
  const st = lane(tr, m);
  const base = st.finished ? total + 1 : Math.min(st.n || 1, total);
  const startT = from === base ? st.t : 0;
  const sec = mid ? midSec : null;
  const speed = speedOf(tr);
  const raw = day === today() ? measured(tr, m) : 0;
  const est = estMinutes(tr, from, to, { startT, endT: mid ? sec || 0 : null, speed });
  // 測り始めるのを忘れて途中で押したときなど、動画の長さの4割にも届かなければ測った時間は使わない
  const got = est && raw < est * 0.4 ? 0 : raw;
  const auto = got || est;
  const minutes = noTime ? 0 : min ?? auto ?? 0;
  const lap = lapOf(tr, m);
  const n = mid ? to : to + 1; // 次はここ
  const wrap = !mid && n > total; // 最後まで見る = 次の周へ
  const count = to - from + 1;
  const review = m === 'focus' && n < base;
  const title = (k) => shortTitle(items[k - 1]?.title);
  const setMode = (k) => { const x = firstGuess(tr, k, null); setM(k); setG(x); setMid(!!x.mid); setMidSec(parseTime(x.mid) || 0); setMin(null); setTarget(''); };
  const setCount = (c) => { setG({ from, to: Math.min(total, Math.max(from, from + c - 1)), why: '' }); setMid(false); };
  const pickOne = (k) => {
    if (target === 'from') setG({ from: k, to: Math.min(total, k + (to - from)), why: '' });
    else setG({ from: Math.min(from, k), to: k, why: '' });
    setMid(false); setTarget('');
  };
  const what = mid && count === 1 ? `${to}本目の${sec ? mmss(sec) : '途中'}まで` : mid ? `${count}本(${to}本目は${sec ? `${mmss(sec)}まで` : '途中まで'})` : `${count}本`;
  const save = async () => {
    const hasMemo = memo.text.trim() || memo.time.trim();
    const ms = hasMemo ? parseTime(memo.time) : null;
    if (ms === undefined) { toast({ text: 'メモの時間は 9:50 のように入れてください' }); return; }
    setBusy(true);
    try {
      const mv = await store.bulkMove({ id: tr.id, mode: m, from, next_n: n, ...(mid && sec ? { t: sec } : {}), minutes, day, note: note.trim() });
      if (hasMemo) await store.savePref('study_setup', withMemo(store.getState(), tr.id, { id: uuid(), n: memo.n || to, t: ms || 0, text: memo.text.trim().slice(0, 100), day }));
      clearPos(tr.id, m);
      onClose();
      const lapped = mv.r?.lapped;
      const next = mv.review ? `見直しなので、次の場所はそのまま`
        : lapped ? `${lap}周目を見終わりました！次は${mv.r.lap}周目の1本目から`
        : `次は${n > total ? '全部おわり' : `${n}本目${mid && sec ? ` ${mmss(sec)}` : ''}から`}`;
      toast({ text: `${what}${minutes ? `・${fmtMin(minutes)}` : ''}を記録しました${noTime ? '(時間なし)' : ''}。${next}`,
        ...(mv.undo ? { undo: () => mv.undo().then(() => toast({ text: '取り消しました' })).catch((err) => toast({ text: err.message })) } : {}) });
    } catch (err) { setBusy(false); toast({ text: err.message }); }
  };
  const quit = async () => { try { await store.stopTrack(tr.id, 0); clearPos(tr.id, m); onClose(); toast({ text: '記録しないでやめました' }); } catch (err) { toast({ text: err.message }); } };
  const left = total - from + 1;
  const counts = [1, 2, 3, 5, 10, 15, 20, 30].filter((c) => c < left);
  const sel = target === 'from' ? from : to;
  // 一覧を開いたとき、いま選んでいる本のところまで送る
  const scroll = (el) => { if (el && el.dataset.at !== target) { el.dataset.at = target; const on = el.querySelector('.on'); if (on) el.scrollTop = on.offsetTop - el.offsetTop - 60; } };
  const box = (k, label, no) => html`<button type="button" class=${'rbox' + (target === k ? ' on' : '')} aria-expanded=${target === k} onClick=${() => setTarget(target === k ? '' : k)}>
    <small>${label}</small><b class="num">${no}<i>本目</i></b><span>${title(no)}</span></button>`;
  return html`<${Sheet} title=${back ? 'どこまで進んだ？' : '記録する'} onClose=${onClose}>
    ${pick ? html`<${Switcher} s=${s} id=${tr.id} mode=${m} open=${open} />` : html`<${Name} s=${s} tr=${tr} onSwitch=${() => open({ type: 'move', id: tr.id, mode: m, pick: true })} />`}
    <div class="seg">${[['focus', '集中して見た', 'play'], ['listen', 'ながらで聞いた', 'ear']].map(([k, l, ic]) => html`<button type="button" key=${k} class=${m === k ? 'on' : ''} aria-pressed=${m === k} onClick=${() => k !== m && setMode(k)}><${Icon} name=${ic} size=${16} />${l}</button>`)}</div>

    <section class="rec">
      <h3>何本進んだ？${g.why && html`<small>${g.why === 'player' ? '見ていた場所を入れました' : '測った時間から予想しました'}</small>`}</h3>
      <div class="cnt"><button type="button" class="step" disabled=${count <= 1} onClick=${() => setCount(count - 1)} aria-label="1本へらす">−</button>
        <b class="num">${count}<small>本</small></b>
        <button type="button" class="step" disabled=${to >= total} onClick=${() => setCount(count + 1)} aria-label="1本ふやす">＋</button></div>
      ${left > 1 && html`<div class="chips wrap">${counts.map((c) => html`<button type="button" key=${c} class=${'chip' + (count === c ? ' on' : '')} onClick=${() => setCount(c)}>${c}本</button>`)}<button type="button" class=${'chip' + (count === left ? ' on' : '')} onClick=${() => setCount(left)}>最後まで</button></div>`}
      <div class="rboxes">${box('from', 'ここから', from)}<${Icon} name="right" size=${18} />${box('to', mid ? 'ここの途中まで' : 'ここまで', to)}</div>
      ${target && html`<p class="fine">${target === 'from' ? '見始めた動画' : '最後に見た動画'}を選んでください</p>
        <div class="picklist mv-list" ref=${scroll}>${items.map((it) => html`<button type="button" key=${it.n} class=${'pick' + (it.n === sel ? ' on' : '') + (it.n >= from && it.n <= to ? ' span' : '')} onClick=${() => pickOne(it.n)}>
          <span class="num">${it.n}</span><span class="grow">${shortTitle(it.title)}</span>${it.d && html`<span class="len num">${mmss(it.d)}</span>`}</button>`)}</div>`}
      <div class="midrow"><label class="check"><input type="checkbox" checked=${mid} onChange=${(e) => setMid(e.target.checked)} /><span>${to}本目は途中で止めた</span></label></div>
      ${mid && html`<${TimeAt} value=${midSec} max=${items[to - 1]?.d || 0} onChange=${setMidSec} />`}
      ${wrap && html`<p class="fine lap-hint">最後まで見たので、記録すると <b>${lap}周目 完走</b>。次は <b>${lap + 1}周目</b>の1本目に戻ります。</p>`}
      ${st.finished && html`<p class="fine lap-hint">全部見終わっているので、1本目から記録すると <b>${lap + 1}周目</b>になります。</p>`}
    </section>

    <section class="rec">
      <h3>どれくらい？</h3>
      <label class="check notime"><input type="checkbox" checked=${noTime} onChange=${(e) => setNoTime(e.target.checked)} /><span>時間は記録しない(進んだ場所だけ残す)</span></label>
      ${noTime ? html`<p class="fine">勉強時間には数えません。場所と、何周目かだけが残ります。</p>`
        : html`<${TimePick} auto=${auto} note=${got ? '測った時間' : est ? `動画の長さから(${speed}倍速)` : '分からなければ 0 のままで大丈夫'} value=${min} onChange=${setMin} />`}
      ${!noTime && !got && est && html`<div class="spd" role="group" aria-label="速さ"><span>速さ</span>${SPEEDS.map((v) => html`<button type="button" key=${v} class=${speed === v ? 'on' : ''} aria-pressed=${speed === v} onClick=${() => { store.setSpeed(tr.id, v); setMin(null); }}>${v}倍</button>`)}</div>`}
    </section>

    <section class="rec"><h3>いつ？</h3><${DayPick} day=${day} onChange=${setDay} /></section>

    <details class="back-memo"><summary>メモを残す(なくてよい)</summary><div class="back-memo-b">
      <label>ひとこと<input value=${note} onChange=${(e) => setNote(e.target.value)} placeholder="例：バイト中。係数のところがあやしい" /></label>
      <p class="fine">見直したい場面を入れておくと、あとでその場面から開けます</p>
      <div class="two"><label>どの動画<select value=${memo.n || to} onChange=${(e) => setMemo({ ...memo, n: Number(e.target.value) })}>${items.slice(from - 1, to).map((x) => html`<option key=${x.n} value=${x.n}>${x.n}本目 ${shortTitle(x.title).slice(0, 20)}</option>`)}</select></label>
        <label>時間<input value=${memo.time} onChange=${(e) => setMemo({ ...memo, time: e.target.value })} placeholder="9:50" /></label></div>
      <label>何を見直す？<input value=${memo.text} onChange=${(e) => setMemo({ ...memo, text: e.target.value })} /></label></div></details>

    <div class="rec-save">
      ${review && html`<p class="fine">前の動画の見直しとして記録します。「次はここ」は動きません。</p>`}
      <button class="btn primary" disabled=${busy} onClick=${save}>${what}${minutes ? `・${fmtMin(minutes)}` : ''}${noTime ? 'の場所だけ' : ''}を記録する</button>
      ${tr.started_at && html`<div class="rec-links"><button class="link" onClick=${onClose}>まだ見ている</button><button class="link" onClick=${quit}>記録しないでやめる</button></div>`}
    </div>
  <//>`;
}


// ページをタップで進める(参考書・問題集)。text は「次はここ」のページ(空なら動かさない)。+1・+3・+5・+10 をタップで足せる
export function PagePick({ base, max, text, onChange }) {
  const v = text ? Number(text) : base || 0;
  const put = (n) => onChange(String(Math.max(1, Math.min(max, Math.round(n || 0)))));
  const moved = base && text && v !== base ? v - base : 0;
  return html`<div class="timepick pagepick">
    <div class="tp-main"><button type="button" class="step" onClick=${() => put(v - 1)} disabled=${v <= 1} aria-label="1ページもどす">−1</button>
      <label class="tp-num"><span>p.</span><input type="number" inputmode="numeric" min="1" max=${max} value=${v || ''} placeholder=${base || '1'} onChange=${(e) => (e.target.value ? put(Number(e.target.value)) : onChange(''))} aria-label="次に読むページ" /></label>
      <button type="button" class="step" onClick=${() => put(v + 1)} aria-label="1ページ進める">＋1</button></div>
    <p class="tp-note">${moved > 0 ? html`<b>p.${base} → p.${v}</b>(${moved}ページ進んだ) ` : base ? `いまは p.${base} ` : ''}${text && v !== base ? html`<button type="button" class="link" onClick=${() => onChange('')}>${base ? `p.${base} に戻す` : 'ページを入れない'}</button>` : ''}</p>
    <div class="chips wrap" role="group" aria-label="ページを足す">${[1, 3, 5, 10, 20].map((n) => html`<button type="button" key=${n} class="chip" onClick=${() => put((v || base || 0) + n)}>＋${n}ページ</button>`)}</div>
  </div>`;
}

function BookMove({ s, tr, pick, onClose, toast, open }) {
  const words = WORDS[tr.id];
  const chapters = tr.kind === 'book' && !words ? s.subjects.find((x) => x.id === tr.subject_id)?.chapters || [] : [];
  const place = bookPlace(tr);
  const maxPage = bookOf(s, tr.id)?.pages || 3000;
  const paged = !words && tr.kind !== 'web';
  const [ch, setCh] = useState(place.chapter || 0);
  const [text, setText] = useState('');
  const [min, setMin] = useState(null);
  const [day, setDay] = useState(today());
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const auto = day === today() ? measured(tr, 'focus') : 0;
  const minutes = min ?? auto;
  const save = async () => {
    const x = text.trim();
    const span = paged && place.page && /^\d+$/.test(x) && Number(x) > place.page ? `p.${place.page}${Number(x) - 1 > place.page ? `〜${Number(x) - 1}` : ''}を読んだ` : '';
    const memo = [span, note.trim()].filter(Boolean).join(' ');
    const a = { id: tr.id, mode: 'focus', minutes, day, note: memo };
    let move = false;
    if (words && x) {
      if (!isNum(Number(x), 1, words + 1)) { toast({ text: `単語の番号を 1〜${words} で入れてください` }); return; }
      a.next_page = Number(x); a.next_title = `No.${x}`; move = true;
    } else if (chapters.length && (x || (ch && ch !== place.chapter))) {
      if (x && !/^\d+$/.test(x)) { toast({ text: 'ページは数字で入れてください' }); return; }
      const c = chapters[ch - 1];
      a.next_title = !ch ? `p.${x}` : c ? `${ch}章 ${c.name}${x ? ` p.${x}` : ''}` : `${ch}章 (全部読んだ)`;
      if (x) a.next_page = Number(x);
      move = true;
    } else if (!words && !chapters.length && x) {
      if (/^\d+$/.test(x)) a.next_page = Number(x); else if (/^https?:\/\//.test(x)) a.next_url = x; else a.next_title = x;
      move = true;
    }
    if (!move && !minutes) { toast({ text: '時間か、進んだところを入れてください' }); return; }
    setBusy(true);
    try {
      if (move) {
        const { r } = await store.moveTrack(a);
        // 参考書は、前の章までに「読んだ」を付ける
        for (const c of ch > 1 ? chapters.slice(0, ch - 1) : []) {
          if (!s.marks.some((k) => k.subject_id === tr.subject_id && k.chapter_id === c.id && k.read_on)) await store.mark(tr.subject_id, c.id, 'read', true);
        }
        toast({ text: `${minutes ? `${fmtMin(minutes)}を記録しました。` : ''}次は「${r.next_title || ''}」から` });
      } else {
        await store.stopTrack(tr.id, minutes, { day, mode: 'focus', note: memo });
        toast({ text: `${tr.name}を${fmtMin(minutes)}記録しました` });
      }
      onClose();
    } catch (err) { setBusy(false); toast({ text: err.message }); }
  };
  const quit = async () => { try { await store.stopTrack(tr.id, 0); onClose(); toast({ text: '記録しないでやめました' }); } catch (err) { toast({ text: err.message }); } };
  return html`<${Sheet} title="記録する" onClose=${onClose}>
    ${pick ? html`<${Switcher} s=${s} id=${tr.id} mode="focus" open=${open} />` : html`<${Name} s=${s} tr=${tr} onSwitch=${() => open({ type: 'move', id: tr.id, pick: true })} />`}
    <section class="rec"><h3>どれくらい？</h3><${TimePick} auto=${auto} note=${auto ? '測った時間' : ''} value=${min} onChange=${setMin} /></section>
    <section class="rec"><h3>次はどこから？<small>なくてよい${tr.next_title ? ` ・ いまは ${shortTitle(tr.next_title)}` : ''}</small></h3>
      ${chapters.length > 0 && html`<div class="chips wrap">${[...chapters.map((c, i) => [i + 1, `${i + 1}. ${c.name}`]), [chapters.length + 1, '全部読んだ']].map(([i, l]) => html`<button type="button" key=${i} class=${'chip' + (ch === i ? ' on' : '')} aria-pressed=${ch === i} onClick=${() => setCh(i)}>${l}</button>`)}</div>`}
      ${paged ? html`<${PagePick} base=${place.page} max=${maxPage} text=${text} onChange=${setText} />` : html`<input value=${text} inputmode=${words || chapters.length ? 'numeric' : 'text'} onChange=${(e) => setText(e.target.value)} placeholder=${words ? '次に覚える単語の番号(例：121)' : chapters.length ? '次のページ(例：45)' : '次のページ・回・リンク(例：121)'} aria-label="次のところ" />`}</section>
    <section class="rec"><h3>いつ？</h3><${DayPick} day=${day} onChange=${setDay} /></section>
    <section class="rec"><h3>メモ<small>なくてよい</small></h3><input value=${note} onChange=${(e) => setNote(e.target.value)} placeholder="例：3章の例題をもう一度" aria-label="メモ" /></section>
    <div class="rec-save"><button class="btn primary" disabled=${busy} onClick=${save}>${minutes ? `${fmtMin(minutes)}を` : ''}記録する</button>
      ${tr.started_at && html`<div class="rec-links"><button class="link" onClick=${onClose}>まだやっている</button><button class="link" onClick=${quit}>記録しないでやめる</button></div>`}</div>
  <//>`;
}

export const MoveSheet = (p) => (isVideo(p.tr) ? html`<${VideoMove} ...${p} />` : html`<${BookMove} ...${p} />`);
