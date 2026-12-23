// 記録を直す(v16)。一覧・カレンダー・勉強ノートの記録を押すと開く。ページ・時間・日・メモをまとめて上書きできる。
// いまの「次はここから」がその記録で決まったものなら、サーバー(study_fix)が場所も一緒に直す
import React, { useState } from 'react';
import { html, Sheet } from './core.js';
import * as store from './store.js';
import { colorOf, nameOf, secOf, fmtSec, labelOf, shortTitle, estMinutes, roundMin, about, mmss, isReplay } from './logic.js';
import { RepsPick, TimePick, TimeAt, DayPick, PageEnd } from './record.js';
import { isVideo } from './tracks.js';
import { isPaged } from './study.js';
import { WORDS, stepOf } from './plan.js';
import { bookOf } from './book.js';
import { waysOf } from './setup.js';
import { speedOf } from './player.js';

export function FixSheet({ s, rec, log, onClose, toast }) {
  const tr = s.tracks.find((x) => x.id === (log?.track_id || rec?.track_id));
  const sid = rec?.subject_id || tr?.subject_id;
  const again = isReplay(log); // くり返した回数だけの記録(v19)。場所や時間は無い
  const [reps, setReps] = useState(log?.reps || 1);
  const paged = !!log && !!tr && isPaged(tr) && log.from_n != null;
  const video = !again && !!log && !!tr && isVideo(tr) && !!tr.items?.length && log.from_n != null && log.to_n != null;
  const total = video ? tr.items.length : 0;
  const word = !!tr && !!WORDS[tr.id], step = stepOf(tr);
  const sec0 = rec ? secOf(rec) : 0;
  const still = log && log.to_n === log.from_n; // 場所が動いていない(時間だけの)記録
  const [start, setStart] = useState(log?.from_n || 1);
  const [end, setEnd] = useState(paged && !still ? log.to_n - step : null);
  const [from, setFrom] = useState(video ? Math.min(log.from_n, total) : 1);
  const [mid, setMid] = useState(video && (!!log.t || still));
  const [last, setLast] = useState(video ? Math.max(1, Math.min(total, log.t || still ? log.to_n : log.to_n - 1)) : 1);
  const [midSec, setMidSec] = useState(log?.t || 0);
  const [sec, setSec] = useState(sec0);
  const [day, setDay] = useState(rec?.day || log?.day);
  const [mode, setMode] = useState(rec?.mode || log?.mode || 'focus');
  const [note, setNote] = useState(rec?.note || log?.note || '');
  const [way, setWay] = useState(rec?.way || '');
  const [subj, setSubj] = useState(sid);
  const [busy, setBusy] = useState(false);
  const hear = mode === 'listen' && !!tr; // ながらは時間を聞かない(目安だけ)
  const ways = tr ? [] : waysOf(s, subj);
  const long = video ? tr.items[last - 1]?.d || 0 : 0;
  const to = video ? (mid ? last : last + 1) : 0;
  const t = mid && midSec ? midSec : null;
  const moved = video && (from !== log.from_n || to !== log.to_n || t !== (log.t || null));
  const est = video && hear && (moved || !rec || rec.mode !== 'listen') ? roundMin(estMinutes(tr, from, last, { endT: mid ? midSec || long / 2 : null, speed: speedOf(tr) })) : null;
  const pagesMoved = paged && (start !== log.from_n || end !== (still ? null : log.to_n - step));
  const send = async (more, done) => {
    setBusy(true);
    try {
      const { r, undo } = await store.fixRecord({ ...(rec ? { id: rec.id } : {}), ...(log ? { log_id: log.id } : {}), ...more });
      onClose();
      const at = r.before?.moved_to;
      toast({ text: `${done}${at && tr ? `。「次はここから」も${isPaged(tr) ? `${word ? 'No.' : 'p.'}${at}` : at > total ? '全部おわり' : labelOf(tr, at).text}に直しました` : ''}`,
        undo: () => undo().then(() => toast({ text: '元に戻しました' })).catch((err) => toast({ text: err.message })) });
    } catch (err) { setBusy(false); toast({ text: err.message }); }
  };
  const save = (e) => {
    e.preventDefault();
    if (pagesMoved && end != null && end < start) { toast({ text: `今の${word ? '番号' : 'ページ'}が、読み始めより前になっています` }); return; }
    if (paged && !start) { toast({ text: `読み始めた${word ? '番号' : 'ページ'}を入れてください` }); return; }
    if (video && last < from) { toast({ text: '見終わりが、見始めより前になっています' }); return; }
    if (video && long && midSec > long && mid) { toast({ text: `止めた位置が動画の長さ(${mmss(long)})を超えています` }); return; }
    if (!hear && !sec && !log) { toast({ text: '時間を入れてください' }); return; }
    const place = pagesMoved ? { from_n: start, to_n: end == null ? start : end + step } : moved ? { from_n: from, to_n: to, t } : {};
    // 触っていない時間は送らない(秒のない昔の記録を、そのままにするため)
    const time = hear ? (est != null ? { minutes: est } : {}) : sec !== sec0 ? { secs: sec } : {};
    send({ ...place, ...time, day, mode, note: note.trim(), ...((again || (video && !mid)) && reps !== (log.reps || 1) ? { reps } : {}), ...(tr ? {} : { subject_id: subj, way: ways.some((w) => w.name === way) ? way : '' }) }, '記録を直しました');
  };
  const items = video ? tr.items.map((x, i) => html`<option key=${i} value=${i + 1}>${labelOf(tr, i + 1).text} ${shortTitle(x.title).slice(0, 22)}</option>`) : [];
  return html`<${Sheet} title="記録を直す" onClose=${onClose}><form class="fix" onSubmit=${save}>
    <p class="rec-name"><span class="swatch" style=${{ background: colorOf(s, sid) }}></span><b class="grow">${tr?.name || nameOf(s, sid)}</b></p>
    ${paged && html`<section class="rec"><${PageEnd} start=${start} end=${end} max=${WORDS[tr.id] || bookOf(s, tr.id)?.pages || 0} word=${word} onStart=${setStart} onEnd=${setEnd} /></section>`}
    ${video && html`<section class="rec form"><div class="two"><label>見始めた動画<select value=${from} onChange=${(e) => setFrom(Number(e.target.value))}>${items}</select></label>
        <label>ここまで<select value=${last} onChange=${(e) => { setLast(Number(e.target.value)); setMidSec(0); }}>${items}</select></label></div>
      <div class="seg end">${[[false, '最後まで'], [true, '途中で止めた']].map(([k, l]) => html`<button type="button" key=${l} class=${mid === k ? 'on' : ''} aria-pressed=${mid === k} onClick=${() => setMid(k)}>${l}</button>`)}</div>
      ${mid && html`<${TimeAt} key=${last} value=${midSec} max=${long} onChange=${setMidSec} />`}</section>`}
    ${again && html`<p class="pre">${labelOf(tr, log.from_n).text} ${tr.items[log.from_n - 1]?.title || ''}</p>`}
    ${(again || (video && !mid)) && html`<${RepsPick} value=${reps} onChange=${setReps} label=${again ? 'くり返した回数' : '見た回数'} />`}
    ${(video || again || !tr) && html`<div class="seg">${[['focus', '集中'], ['listen', 'ながら']].map(([k, l]) => html`<button type="button" key=${k} class=${mode === k ? 'on' : ''} aria-pressed=${mode === k} onClick=${() => setMode(k)}>${l}</button>`)}</div>`}
    ${again ? null : hear ? html`<p class="hint">ながらの時間は目安だけです${est ?? rec?.minutes ? `(${about(est ?? rec.minutes)})` : ''}。</p>`
      : html`<section class="rec"><h3>時間${rec && rec.secs == null ? html`<small>前の記録は分までです</small>` : ''}</h3><${TimePick} auto=${0} value=${sec} onChange=${(v) => setSec(v || 0)} /></section>`}
    <section class="rline"><div class="rline-h"><h3>日</h3><${DayPick} day=${day} onChange=${setDay} /></div></section>
    <div class="form">
      ${!tr && html`<label>科目<select value=${subj} onChange=${(e) => setSubj(e.target.value)}>${s.subjects.map((x) => html`<option key=${x.id} value=${x.id}>${x.name}</option>`)}</select></label>`}
      ${ways.length > 0 && html`<label>やり方<select value=${way} onChange=${(e) => setWay(e.target.value)}><option value="">なし</option>${ways.map((w) => html`<option key=${w.name} value=${w.name}>${w.name}</option>`)}</select></label>`}
      <label>メモ<input value=${note} onChange=${(e) => setNote(e.target.value)} /></label></div>
    <div class="rec-save"><button class="btn primary wide" disabled=${busy}>${busy ? '直しています…' : 'この内容に直す'}</button>
      <div class="rec-links"><button type="button" class="link danger" disabled=${busy} onClick=${() => send({ deleted: true }, '記録を消しました')}>この記録を消す</button></div></div>
  </form><//>`;
}
