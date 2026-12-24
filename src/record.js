// 「記録する」の窓(v11)。バイト中などに何本か一気に聞いて、あとで1回で記録するのが中心。
//  動画: どこまで見たかを番号(A02 など)で選ぶ → 途中で止めたなら 分・秒 → 保存。時間は概算が自動で入り、直すことも無しにすることもできる
//  参考書・問題集・サイト: 進んだところと時間(どちらかだけでもよい)
import React, { useState, useRef, useEffect } from 'react';
import { html, today, uuid, addDays, dateShort, Sheet } from './core.js';
import { Icon } from './icons.js';
import * as store from './store.js';
import { rowsOf, fmtSec, mergeListen, lane, shortTitle, mmss, parseTime, colorOf, byRecent, estMinutes, guessTo, lapOf, labelOf, spanText, roundMin, about } from './logic.js';
import { ItemList } from './items.js';
import { Thumb, isVideo } from './tracks.js';
import { bookPlace, WORDS, stepOf, statusOf } from './plan.js';
import { getPos, clearPos, speedOf, SPEEDS } from './player.js';
import { withMemo } from './setup.js';
import { bookOf } from './book.js';
import { RecordList } from './log.js';
import { KINDS, kindOf, isPaged, startPageOf, setStartPage } from './study.js';

const isNum = (v, a, b) => Number.isInteger(v) && v >= a && v <= b;
// 測りっぱなしと思われる長さ(分)。これを超えたら測った時間は使わない
const limit = (mode) => (mode === 'listen' ? 600 : 180);
// 測った秒数。at は窓を開いた時刻(入力している間に増えないように、そこで止める)
const rawSec = (tr, mode, at) => {
  if (!tr.started_at || (tr.started_mode || 'focus') !== mode) return 0;
  const end = tr.paused_at ? new Date(tr.paused_at).getTime() : at;
  return Math.min(86400, Math.max(1, Math.round((end - new Date(tr.started_at).getTime()) / 1000)));
};
const measured = (tr, mode, at) => { const x = rawSec(tr, mode, at); return x > limit(mode) * 60 ? 0 : x; };
// 測りっぱなしかもしれない長さのときは、黙って捨てずに聞く
const LongAsk = ({ tr, mode, at, value, onUse }) => { const x = rawSec(tr, mode, at); return x > limit(mode) * 60 && value == null ? html`<p class="hint">${fmtSec(x)}測っています。止め忘れかもしれないので、まだ入れていません。<button type="button" class="link" onClick=${() => onUse(x)}>${fmtSec(x)}をそのまま入れる</button></p>` : null; };

// どの教材の記録か。先に 参考書・問題 / 動画 / 教材なし を選ぶと、その教材だけが並ぶ(最近使った順)
export function Switcher({ s, id, mode, day, open }) {
  const t = today();
  const live = new Set(s.subjects.filter((x) => statusOf(s, x, t) === 'now').map((x) => x.id));
  const list = byRecent(s, s.tracks.filter((x) => live.has(x.subject_id) || x.id === id));
  const cur = list.find((x) => x.id === id);
  const kind = cur ? kindOf(cur) : 'none';
  const go = (tr) => open(tr ? { type: 'move', id: tr.id, mode: isVideo(tr) ? mode : 'focus', pick: true, day } : { type: 'record', pick: true, mode, day });
  // 選んだものが右の外に隠れないように寄せる
  const box = useRef(null);
  useEffect(() => { const el = box.current, on = el && el.querySelector('.on'); if (on) el.scrollLeft = on.offsetLeft - el.offsetLeft - 16; }, [id]);
  const shown = list.filter((x) => kindOf(x) === kind);
  return html`<div class="kinds three" role="group" aria-label="何の記録か">${[...KINDS, ['none', 'clock', '教材なし']].map(([k, ic, l]) => { const first = list.find((x) => kindOf(x) === k); return html`<button type="button" key=${k} class=${kind === k ? 'on' : ''} aria-pressed=${kind === k} disabled=${k !== 'none' && !first} onClick=${() => k !== kind && go(k === 'none' ? null : first)}><${Icon} name=${ic} size=${20} /><span>${l}</span></button>`; })}</div>
  ${shown.length > 0 && html`<div class="switch" ref=${box} role="group" aria-label="教材を選ぶ">
    ${shown.map((tr) => html`<button type="button" key=${tr.id} class=${'sw' + (tr.id === id ? ' on' : '')} aria-pressed=${tr.id === id} onClick=${() => go(tr)}>
      <${Thumb} s=${s} tr=${tr} mode=${mode} /><span>${tr.name}</span></button>`)}</div>`}`;
}

// その日にもう記録してあるもの。押すと直せる
export function DayRecords({ s, day, open }) {
  const list = mergeListen(rowsOf(s).filter((e) => e.day === day));
  if (!list.length) return null;
  return html`<section class="rec"><h3>${day === today() ? '今日' : dateShort(day)}に記録したもの<small>押すと直せます</small></h3><div class="card list"><${RecordList} s=${s} list=${list} open=${open} /></div></section>`;
}

// 動画の止めた位置を 分・秒 の数字で入れる。value は秒、max は動画の長さ(秒。分からなければ 0)
export function TimeAt({ value, max, onChange }) {
  const v = Math.max(0, Math.floor(value || 0));
  const [m, setM] = useState(v ? String(Math.floor(v / 60)) : '');
  const [r, setR] = useState(v ? String(v % 60) : '');
  const digits = (x) => x.normalize('NFKC').replace(/\D/g, '').slice(0, 3);
  const put = (a, b) => { setM(a); setR(b); onChange((Number(a) || 0) * 60 + (Number(b) || 0)); };
  const add = (d) => { const x = Math.max(0, max ? Math.min(max, v + d) : v + d); put(String(Math.floor(x / 60)), String(x % 60)); };
  const over = max > 0 && v > max;
  return html`<div class="timeat">
    <div class="timeat-in">
      <label><input type="text" inputmode="numeric" pattern="[0-9]*" value=${m} placeholder="0" onFocus=${(e) => e.target.select()} onChange=${(e) => put(digits(e.target.value), r)} aria-label="止めた位置(分)" /><span>分</span></label>
      <label><input type="text" inputmode="numeric" pattern="[0-9]*" value=${r} placeholder="00" onFocus=${(e) => e.target.select()} onChange=${(e) => put(m, digits(e.target.value).slice(0, 2))} aria-label="止めた位置(秒)" /><span>秒</span></label>
      <div class="timeat-s"><button type="button" onClick=${() => add(-10)} disabled=${!v} aria-label="10秒もどす">−10秒</button><button type="button" onClick=${() => add(10)} aria-label="10秒すすめる">＋10秒</button></div>
    </div>
    <p class=${'fine' + (over ? ' err' : '')}>${over ? `動画の長さ(${mmss(max)})を超えています` : max ? `全部で ${mmss(max)}。空のままでも記録できます` : '空のままでも記録できます'}</p>
  </div>`;
}

// 時間・分・秒で入れる(v16)。auto・value は秒。value が null のときは自動の時間
export function TimePick({ auto, note, value, onChange }) {
  const v = value ?? auto ?? 0;
  const split = (x) => (x ? [Math.floor(x / 3600), Math.floor(x / 60) % 60, x % 60].map((n, i, a) => (n || (i && a.slice(0, i).some(Boolean)) ? String(n) : '')) : ['', '', '']);
  const total = (t) => Math.min(86400, (Number(t[0]) || 0) * 3600 + (Number(t[1]) || 0) * 60 + (Number(t[2]) || 0));
  const [txt, setTxt] = useState(() => split(v));
  // ボタンなど外から変わったときだけ数字を入れ直す(打っている途中の「75分」は消さない)
  const shown = total(txt) === v ? txt : split(v);
  const type = (i) => (e) => { const t = [...shown]; t[i] = e.target.value.normalize('NFKC').replace(/\D/g, '').slice(0, 3); setTxt(t); onChange(total(t)); };
  const put = (n) => { const x = Math.max(0, Math.min(86400, n)); setTxt(split(x)); onChange(x); };
  return html`<div class="timepick">
    <div class="hms">${['時間', '分', '秒'].map((l, i) => html`<label key=${l}><input type="text" inputmode="numeric" pattern="[0-9]*" value=${shown[i]} placeholder="0" onFocus=${(e) => e.target.select()} onChange=${type(i)} onBlur=${() => setTxt(split(v))} aria-label=${`かかった時間(${l})`} /><span>${l}</span></label>`)}</div>
    <p class="tp-note">${value == null ? note || '' : auto && value !== auto ? html`<button type="button" class="link" onClick=${() => { setTxt(split(auto)); onChange(null); }}>測った${fmtSec(auto)}に戻す</button>` : ''}</p>
    <div class="chips wrap">${[[-300, '−5分'], [-60, '−1分'], [60, '＋1分'], [300, '＋5分'], [900, '＋15分']].map(([d, l]) => html`<button type="button" key=${d} class="chip" disabled=${d < 0 && !v} onClick=${() => put(v + d)}>${l}</button>`)}</div>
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

// 時間の1行(v11)。概算を自動で入れておき、目立たせない。「直す」で数字、「入れない」で時間なし
function TimeLine({ auto, note, value, onChange, none, onNone }) {
  const [edit, setEdit] = useState(false);
  const v = value ?? auto ?? 0;
  return html`<section class="rline"><div class="rline-h"><h3>時間</h3>
      <span class="grow num">${none ? '入れない' : v ? `${fmtSec(v)}` : 'なし'}${!none && value == null && note ? html`<small>${note}</small>` : ''}</span>
      ${!none && html`<button type="button" class="link" aria-expanded=${edit} onClick=${() => setEdit(!edit)}>${edit ? '閉じる' : v ? '直す' : '入れる'}</button>`}
      ${onNone && (none || v > 0) && html`<button type="button" class="link" onClick=${() => { onNone(!none); setEdit(false); }}>${none ? '時間も入れる' : '時間なしにする'}</button>`}</div>
    ${edit && !none && html`<div class="rline-b"><${TimePick} auto=${auto} value=${value} onChange=${onChange} /></div>`}
  </section>`;
}
const DayLine = ({ day, onChange }) => html`<section class="rline"><div class="rline-h"><h3>日</h3><${DayPick} day=${day} onChange=${onChange} /></div></section>`;

// プレーヤーで見ていた場所・測った時間・いまの「次はここ」から、最初に入れておく範囲を決める
function firstGuess(tr, mode, pos, at) {
  const total = tr.items.length;
  const st = lane(tr, mode);
  const next = st.finished ? 1 : Math.min(st.n || 1, total);
  const p = pos || getPos(tr, mode);
  // アプリの中で「どの動画から流したか」が分かっていれば、そこから(飛ばして選んだ・前の動画を見直したとき。v21)
  const from = !p?.from ? next : pos || p.back ? Math.min(p.from, p.n) : Math.max(next, Math.min(p.from, p.n));
  if (p && p.n >= from && p.n <= total) {
    if (p.done) return { from, to: p.n, mid: '', why: 'player' };
    if ((p.t || 0) >= 5) return { from, to: p.n, mid: mmss(Math.floor(p.t)), why: 'player' };
    if (p.n > from) return { from, to: p.n - 1, mid: '', why: 'player' };
  }
  // 測った時間と動画の長さから予想するのは ながら だけ(集中は自分で選ぶ)
  const min = mode === 'listen' ? measured(tr, mode, at) / 60 : 0;
  const to = min ? guessTo(tr, from, min, { startT: st.t, speed: speedOf(tr) }) : from;
  return { from, to, mid: '', why: to > from ? 'time' : '' };
}

function Name({ s, tr, onSwitch }) {
  return html`<p class="rec-name"><span class="swatch" style=${{ background: colorOf(s, tr.subject_id) }}></span><b class="grow">${tr.name}</b><button class="link" onClick=${onSwitch}>ほかの教材</button></p>`;
}

// 同じ動画をくり返した回数(v19)。触らなければ1回
export const RepsPick = ({ value, onChange, label }) => html`<div class="reps"><span>${label}<small>くり返したときだけ</small></span><button type="button" class="step" disabled=${value <= 1} onClick=${() => onChange(value - 1)} aria-label="1回へらす">−</button><b class="num">${value}回</b><button type="button" class="step" disabled=${value >= 99} onClick=${() => onChange(value + 1)} aria-label="1回ふやす">＋</button></div>`;

function VideoMove({ s, tr, mode, pos, pick, back, end, day0, onClose, toast, open }) {
  const items = tr.items, total = items.length;
  const [m, setM] = useState(mode || tr.started_mode || 'focus');
  const [at] = useState(Date.now);
  const [g, setG] = useState(() => firstGuess(tr, m, pos, at));
  const { from, to } = g;
  const [mid, setMid] = useState(!!g.mid); // 最後の動画は途中で止めた
  const [midSec, setMidSec] = useState(() => parseTime(g.mid) || 0); // 止めた位置(秒)
  const [noTime, setNoTime] = useState(false); // 時間は記録せず、進んだ場所だけ残す
  const [min, setMin] = useState(null); // null = 自動の時間
  const [day, setDay] = useState(day0 || today());
  const [startPick, setStartPick] = useState(false); // 一覧で見始めを選んでいるとき
  const [note, setNote] = useState('');
  const [memo, setMemo] = useState({ n: 0, time: '', text: '' });
  const [reps, setReps] = useState(1); // 同じ範囲をくり返した回数(v19)
  const [busy, setBusy] = useState(false);
  const st = lane(tr, m);
  const base = st.finished ? total + 1 : Math.min(st.n || 1, total);
  const startT = from === base ? st.t : 0;
  const sec = mid ? midSec : null;
  const long = items[to - 1]?.d || 0;
  const speed = speedOf(tr);
  // 集中は測った時間(秒まで)だけ。ながらは時間を測らない・聞かない。ふりかえり用に、動画の長さからの目安(分)だけ残す
  const auto = m === 'focus' && day === today() ? measured(tr, m, at) : 0;
  const times = mid ? 1 : reps;
  const est = m === 'listen' ? roundMin((estMinutes(tr, from, to, { startT, endT: mid ? sec || long / 2 : null, speed }) || 0) * times || null) : null;
  const time = m === 'listen' ? { minutes: est ?? 0 } : { secs: noTime ? 0 : min ?? auto };
  const lap = lapOf(tr, m);
  const n = mid ? to : to + 1; // 次はここ
  const wrap = !mid && n > total; // 最後まで見る = 次の周へ
  const count = to - from + 1;
  const review = m === 'focus' && n < base;
  const label = (k) => labelOf(tr, k).text;
  // 保存したあとに「ここから」になる場所。一覧の札と保存ボタンの上に、同じものを出す
  const after = review ? base : wrap ? 1 : n;
  const afterText = after > total ? '全部おわり' : `${label(after)}${!review && mid && sec ? ` の ${mmss(sec)}` : ''} から`;
  const tagOf = (k) => {
    if (startPick) return '';
    if (k === to) return mid ? '途中まで' : 'ここまで';
    if (!review && !mid && k === after) return '次回ここから';
    return k < base ? (m === 'listen' ? '聞いた' : '見た') : '';
  };
  const clear = () => { setMid(false); setMidSec(0); setMin(null); setReps(1); };
  const setMode = (k) => { const x = firstGuess(tr, k, null, at); setM(k); setG(x); clear(); setMid(!!x.mid); setMidSec(parseTime(x.mid) || 0); setStartPick(false); };
  const setTo = (k) => { setG({ from: Math.min(from, k), to: Math.max(1, Math.min(total, k)), why: '' }); clear(); };
  const choose = (k) => {
    if (!startPick) { setTo(k); return; }
    setG({ from: k, to: Math.max(k, to), why: '' }); clear(); setStartPick(false);
  };
  const what = mid ? `${count > 1 ? `${spanText(tr, from, to - 1)}と、` : ''}${label(to)}の${sec ? `${mmss(sec)}まで` : '途中まで'}` : `${spanText(tr, from, to)}${reps > 1 ? `を${reps}回ぶん` : ''}`;
  const save = async () => {
    const hasMemo = memo.text.trim() || memo.time.trim();
    const ms = hasMemo ? parseTime(memo.time) : null;
    if (ms === undefined) { toast({ text: 'メモの時間は 9:50 のように入れてください' }); return; }
    if (mid && long && sec > long) { toast({ text: `止めた位置が動画の長さ(${mmss(long)})を超えています` }); return; }
    setBusy(true);
    try {
      const mv = await store.bulkMove({ id: tr.id, mode: m, from, next_n: n, ...(mid && sec ? { t: sec } : {}), ...time, ...(times > 1 ? { reps: times } : {}), day, note: note.trim() });
      if (hasMemo) await store.savePref('study_setup', withMemo(store.getState(), tr.id, { id: uuid(), n: memo.n || to, t: ms || 0, text: memo.text.trim().slice(0, 100), day }));
      clearPos(tr.id, m);
      onClose();
      const next = mv.review ? '見直しなので、次の場所はそのまま'
        : mv.r?.lapped ? `${lap}周目を見終わりました。次は${mv.r.lap}周目の${label(1)}から`
        : `次は${n > total ? '全部おわり' : `${label(n)}${mid && sec ? ` ${mmss(sec)}` : ''}から`}`;
      toast({ text: `${what}${!mid && reps > 1 ? '' : 'を'}記録しました。${next}`,
        ...(mv.undo ? { undo: () => mv.undo().then(() => toast({ text: '取り消しました' })).catch((err) => toast({ text: err.message })) } : {}) });
    } catch (err) { setBusy(false); toast({ text: err.message }); }
  };
  const quit = async () => { try { await store.stopTrack(tr.id, 0); clearPos(tr.id, m); onClose(); toast({ text: '記録しないでやめました' }); } catch (err) { toast({ text: err.message }); } };
  // 時間だけ残す(見た場所は動かさない)
  const timeOnly = async () => { setBusy(true); try { await store.stopTrack(tr.id, time.secs, { day, mode: 'focus', note: note.trim() }); clearPos(tr.id, m); onClose(); toast({ text: `${fmtSec(time.secs)}を記録しました。次の場所はそのまま` }); } catch (err) { setBusy(false); toast({ text: err.message }); } };
  // 終わったときは「どこまで見た」を先に出し、見方の切り替えは下に置く
  const modeSeg = html`<div class="seg">${[['focus', '集中して見た'], ['listen', 'ながらで聞いた']].map(([k, l]) => html`<button type="button" key=${k} class=${m === k ? 'on' : ''} aria-pressed=${m === k} onClick=${() => k !== m && setMode(k)}>${l}</button>`)}</div>`;
  return html`<${Sheet} title=${back || end ? `どこまで${m === 'listen' ? '聞いた' : '見た'}？` : '記録する'} onClose=${onClose}>
    ${pick ? html`<${Switcher} s=${s} id=${tr.id} mode=${m} day=${day0} open=${open} />` : html`<${Name} s=${s} tr=${tr} onSwitch=${() => open({ type: 'move', id: tr.id, mode: m, pick: true })} />`}
    ${!end && modeSeg}

    <section class="rec">
      <h3>${startPick ? '見始めの動画を選ぶ' : m === 'listen' ? 'ここまで聞いた' : 'ここまで見た'}${!startPick && g.why && html`<small>${g.why === 'player' ? '見ていた場所を入れました' : '測った時間から予想しました'}</small>`}</h3>
      <div class="range">
        <button type="button" class="step" disabled=${count <= 1} onClick=${() => setTo(to - 1)} aria-label="1本へらす">−</button>
        <div class=${'range-c' + (count > 1 && (label(from) + label(to)).length > 8 ? ' long' : '')}><b class="num">${count > 1 ? html`${label(from)}<i>から</i>${label(to)}` : label(to)}</b>
          <small>${count}本 ・ <button type="button" class="link" onClick=${() => setStartPick(!startPick)}>${startPick ? 'やめる' : '見始めを変える'}</button></small></div>
        <button type="button" class="step" disabled=${to >= total} onClick=${() => setTo(to + 1)} aria-label="1本ふやす">＋</button></div>
      <${ItemList} key=${m} tr=${tr} from=${from} to=${to} cur=${st.finished ? 0 : base} focus=${startPick ? from : to} tag=${tagOf} onPick=${choose} />
      <div class="seg end" role="group" aria-label=${`${label(to)}の終わり方`}>${[[false, `${label(to)}は最後まで`], [true, '途中で止めた']].map(([k, l]) => html`<button type="button" key=${l} class=${mid === k ? 'on' : ''} aria-pressed=${mid === k} onClick=${() => setMid(k)}>${l}</button>`)}</div>
      ${mid && html`<${TimeAt} key=${`${m}${to}`} value=${midSec} max=${long} onChange=${setMidSec} />`}
      ${!mid && !pos?.looped && html`<${RepsPick} value=${reps} onChange=${setReps} label=${m === 'listen' ? '聞いた回数' : '見た回数'} />`}
      ${pos?.looped > 0 && html`<p class="hint">くり返した${pos.looped}回ぶんは、もう数えてあります。</p>`}
      ${wrap && html`<p class="hint">これで <b>${lap}周目</b> を見終わります。次は${lap + 1}周目の${label(1)}から。</p>`}
      ${st.finished && html`<p class="hint">全部見終わっているので、${label(1)}から記録すると<b>${lap + 1}周目</b>になります。</p>`}
      ${review && html`<p class="hint">前の動画の見直しとして記録します。「次はここ」は動きません。</p>`}
    </section>

    ${m === 'listen' ? est && html`<details class="rline memo-in"><summary><span>時間は入れなくて大丈夫<small>ふりかえりに「${about(est)}」と目安だけ出ます(${speed}倍速で計算)</small></span></summary><div class="form"><div class="spd" role="group" aria-label="見た速さ"><span>見た速さ</span>${SPEEDS.map((v) => html`<button type="button" key=${v} class=${speed === v ? 'on' : ''} aria-pressed=${speed === v} onClick=${() => { store.setSpeed(tr.id, v); setMin(null); }}>${v}倍</button>`)}</div></div></details>`
      : html`<${LongAsk} tr=${tr} mode=${m} at=${at} value=${min} onUse=${setMin} /><${TimeLine} auto=${auto} note=${auto ? '測った時間' : ''} value=${min} onChange=${setMin} none=${noTime} onNone=${setNoTime} />`}
    ${end && modeSeg}
    <${DayLine} day=${day} onChange=${setDay} />
    <details class="rline memo-in"><summary>メモ・見直したい場面</summary><div class="form">
      <label>ひとこと<input value=${note} onChange=${(e) => setNote(e.target.value)} placeholder="例：係数のところがあやしい" /></label>
      <div class="two"><label>見直したい動画<select value=${memo.n || to} onChange=${(e) => setMemo({ ...memo, n: Number(e.target.value) })}>${items.slice(from - 1, to).map((x, i) => html`<option key=${from + i} value=${from + i}>${label(from + i)} ${shortTitle(x.title).slice(0, 20)}</option>`)}</select></label>
        <label>時間<input value=${memo.time} onChange=${(e) => setMemo({ ...memo, time: e.target.value })} placeholder="9:50" /></label></div>
      <label>何を見直す？<input value=${memo.text} onChange=${(e) => setMemo({ ...memo, text: e.target.value })} /></label></div></details>
    ${!end && html`<${DayRecords} s=${s} day=${day} open=${open} />`}

    <div class="rec-save">
      <p class="next-note">次回は <b>${afterText}</b></p>
      <button class="btn primary wide" disabled=${busy} onClick=${save}>${busy ? '記録しています…' : `${what}${!mid && reps > 1 ? '' : mid ? 'を' : 'までを'}記録する`}</button>
      ${tr.started_at && html`<div class="rec-links"><button class="link" onClick=${pos ? () => open({ type: 'play', id: tr.id, mode: mode || m, n: pos.n, t: pos.t, from: pos.from, home: pos.home }) : onClose}>${m === 'listen' ? 'まだ聞いている' : 'まだ見ている'}</button>${end && time.secs > 0 && html`<button class="link" disabled=${busy} onClick=${timeOnly}>時間だけ記録</button>`}<button class="link" onClick=${quit}>記録せずにやめる</button></div>`}
    </div>
  <//>`;
}

// ページの入れ方(v16)。読書記録と同じ並び: 左=読み始めたページ、右=今のページ(終わりのページ)。＋は今のページに足す
// end は空なら null
export function PageEnd({ start, end, max, word, note, onStart, onEnd }) {
  const u = word ? '語' : 'ページ', w = word ? '番号' : 'ページ', p = word ? 'No.' : 'p.';
  const num = (e) => { const x = e.target.value.normalize('NFKC').replace(/\D/g, '').slice(0, 4); return x ? Math.min(max || 3000, Number(x)) : null; };
  const add = (n) => onEnd(Math.max(0, Math.min(max || 3000, (end ?? Math.max(0, start - (word ? 1 : 0))) + n)));
  const count = end != null && start ? end - start + (word ? 1 : 0) : 0;
  const box = (l, v, on, main) => html`<label class=${main ? 'pg-now' : ''}><span>${l}</span><span class="pg-in">${p}<input type="text" inputmode="numeric" pattern="[0-9]*" value=${v ?? ''} placeholder=${main ? '' : '1'} onFocus=${(e) => e.target.select()} onChange=${(e) => on(num(e))} aria-label=${l} /></span></label>`;
  return html`<div class="pageend">
    <h3>どこまで進んだ？${note && html`<small class="num">${note}</small>`}</h3>
    <div class="pg-two">${box(word ? '始めた番号' : '読み始めたページ', start || null, (v) => onStart(v || 0))}${box(`今の${w}`, end, onEnd, true)}</div>
    <div class="pg-add" role="group" aria-label="足す">${[1, 3, 5, 10, 30].map((n) => html`<button type="button" key=${n} class="chip" onClick=${() => add(n)}>＋${n}</button>`)}</div>
    <div class="pg-add minus" role="group" aria-label="へらす">${[1, 5].map((n) => html`<button type="button" key=${n} class="chip" disabled=${end == null} onClick=${() => add(-n)}>−${n}</button>`)}${max ? html`<button type="button" class="chip wide" onClick=${() => onEnd(max)}>最後まで</button>` : ''}</div>
    <p class="pg-n num">${count > 0 ? html`<b>${count}</b>${u}進んだ` : `今の${w}を入れると、進んだ${u}数が出ます`}${count >= 100 ? html`<small>多めです。打ちまちがいがないか見てください</small>` : ''}</p>
  </div>`;
}

function BookMove({ s, tr, pick, end: ending, day0, onClose, toast, open }) {
  const words = WORDS[tr.id];
  const paged = isPaged(tr);
  const chapters = tr.kind === 'book' && !words ? s.subjects.find((x) => x.id === tr.subject_id)?.chapters || [] : [];
  const place = bookPlace(tr);
  const max = words || bookOf(s, tr.id)?.pages || 0;
  const [at] = useState(Date.now);
  const [start, setStart] = useState(() => startPageOf(tr)); // 今回読み始めたページ
  const step = stepOf(tr); // ページは0(335まで読んだら次も335から)、単語の番号は1
  const base = start - step;
  const [endIn, setEnd] = useState(null); // 今のページ(空なら null)
  const end = endIn ?? base;
  const [ch, setCh] = useState(place.chapter || 0);
  const [text, setText] = useState(''); // サイトなど、ページで数えないもの
  const [min, setMin] = useState(null);
  const [day, setDay] = useState(day0 || today());
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const auto = day === today() ? measured(tr, 'focus', at) : 0;
  const secs = min ?? auto;
  const P = words ? 'No.' : 'p.';
  // 前のページにもどって読み直したときは、次の場所を動かさない
  const review = paged && place.page && start < place.page && end > base && end + step <= place.page;
  const turned = paged && endIn != null && !review && (end !== base || end + step !== (place.page || 1));
  const next = turned ? Math.max(1, end + step) : place.page || 0;
  const back = turned && end < base; // 前回より前を入れた=場所の直し(読んだ量は0)
  const afterText = !paged ? (text.trim() || (tr.next_title ? shortTitle(tr.next_title) : '')) : max && next >= max + step ? '最後まで終わり' : next ? `${P}${next} から` : '';
  const save = async () => {
    const x = text.trim();
    const span = paged && end > base ? `${end - base}${words ? '語' : 'ページ'}進んだ(${P}${start}${end > start ? `〜${end}` : ''})` : '';
    if (paged && !start) { toast({ text: `読み始めた${words ? '番号' : 'ページ'}を入れてください` }); return; }
    const memo = note.trim();
    const a = { id: tr.id, mode: 'focus', secs, day, note: memo, ...(turned && end >= base ? { from_n: start } : {}) };
    let move = false;
    if (paged) {
      const c = chapters[ch - 1];
      if (turned || (ch && ch !== place.chapter)) {
        const at = next ? `${P}${next}` : '';
        a.next_title = !ch ? at : c ? `${ch}章 ${c.name}${at ? ` ${at}` : ''}` : `${ch}章 (全部読んだ)`;
        if (next) a.next_page = next;
        move = true;
      }
    } else if (x) {
      if (/^\d+$/.test(x)) a.next_page = Number(x); else if (/^https?:\/\//.test(x)) a.next_url = x; else a.next_title = x;
      move = true;
    }
    if (!move && !secs && !review) { toast({ text: '時間か、進んだところを入れてください' }); return; }
    setBusy(true);
    try {
      if (move) {
        await store.moveTrack(a);
        // 参考書は、前の章までに「読んだ」を付ける
        for (const c of ch > 1 ? chapters.slice(0, ch - 1) : []) {
          if (!s.marks.some((k) => k.subject_id === tr.subject_id && k.chapter_id === c.id && k.read_on)) await store.mark(tr.subject_id, c.id, 'read', true);
        }
        toast({ text: `${[span, secs ? fmtSec(secs) : ''].filter(Boolean).join('・') || '場所'}を記録しました。${afterText ? `次は${afterText}` : ''}` });
      } else {
        await store.stopTrack(tr.id, secs, { day, mode: 'focus', note: memo, ...(review ? { from_n: start, to_n: end + step } : {}) });
        toast({ text: `${[span, secs ? fmtSec(secs) : ''].filter(Boolean).join('・')}を記録しました${review ? '。読み直しなので、次の場所はそのまま' : ''}` });
      }
      setStartPage(tr, null);
      onClose();
    } catch (err) { setBusy(false); toast({ text: err.message }); }
  };
  const quit = async () => { try { await store.stopTrack(tr.id, 0); setStartPage(tr, null); onClose(); toast({ text: '記録しないでやめました' }); } catch (err) { toast({ text: err.message }); } };
  return html`<${Sheet} title=${ending ? '勉強終了' : '記録する'} onClose=${onClose}>
    ${pick ? html`<${Switcher} s=${s} id=${tr.id} mode="focus" day=${day0} open=${open} />` : html`<${Name} s=${s} tr=${tr} onSwitch=${() => open({ type: 'move', id: tr.id, pick: true })} />`}
    <section class="rec">
      ${paged ? html`<${PageEnd} start=${start} end=${endIn} max=${max} word=${!!words} note=${`前回は ${place.page > 1 ? `${P}${place.page - step} まで` : 'はじめ'}${max ? ` ・ 全${max}${words ? '語' : 'ページ'}` : ''}`} onStart=${setStart} onEnd=${setEnd} />`
        : html`<h3>次はどこから？${tr.next_title ? html`<small>いまは ${shortTitle(tr.next_title)}</small>` : ''}</h3><input value=${text} onChange=${(e) => setText(e.target.value)} placeholder="次の回・ページ・リンク(例：第5回)" aria-label="次のところ" />`}
      ${chapters.length > 0 && html`<label class="chsel">章<select value=${ch} onChange=${(e) => setCh(Number(e.target.value))}><option value="0">選ばない</option>${[...chapters.map((c, i) => [i + 1, `${i + 1}. ${c.name.replace(/^\d+[.．、\s]*/, '')}`]), [chapters.length + 1, '全部読んだ']].map(([i, l]) => html`<option key=${i} value=${i}>${l}</option>`)}</select></label>`}
      ${review && html`<p class="hint">前のページの読み直しとして記録します。「次はここから」は動きません。</p>`}
      ${back && html`<p class="hint">読み始めより前の${words ? '番号' : 'ページ'}です。「次はここから」を${P}${next}に戻します。</p>`}</section>
    <${LongAsk} tr=${tr} mode="focus" at=${at} value=${min} onUse=${setMin} />
    ${auto ? html`<${TimeLine} auto=${auto} note="測った時間" value=${min} onChange=${setMin} />` : html`<section class="rec"><h3>時間<small>なくてもよい</small></h3><${TimePick} auto=${0} value=${min} onChange=${setMin} /></section>`}
    <${DayLine} day=${day} onChange=${setDay} />
    <details class="rline memo-in"><summary>メモ</summary><div class="form"><input value=${note} onChange=${(e) => setNote(e.target.value)} placeholder="例：3章の例題をもう一度" aria-label="メモ" /></div></details>
    ${!ending && html`<${DayRecords} s=${s} day=${day} open=${open} />`}
    <div class="rec-save">${afterText && html`<p class="next-note">次回は <b>${afterText}</b></p>`}<button class="btn primary wide" disabled=${busy} onClick=${save}>${busy ? '記録しています…' : `${[paged && end > base ? `${end - base}${words ? '語' : 'ページ進んだ'}` : '', secs ? fmtSec(secs) : ''].filter(Boolean).join('・')}${(paged && end > base) || secs ? 'を記録する' : back ? '場所を戻す' : '記録する'}`}</button>
      ${tr.started_at && html`<div class="rec-links"><button class="link" onClick=${onClose}>まだやっている</button><button class="link" onClick=${quit}>記録せずにやめる</button></div>`}</div>
  <//>`;
}

export const MoveSheet = (p) => (isVideo(p.tr) ? html`<${VideoMove} ...${p} />` : html`<${BookMove} ...${p} />`);
