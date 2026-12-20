// 教材(きょうの画面)。1行にたたんでおき、押すと開く。上で選んだ見方(集中 / ながら)の続きを出す
import React, { useState } from 'react';
import { html, today, daysBetween, dateShort, Sheet } from './core.js';
import { Icon } from './icons.js';
import * as store from './store.js';
import { lane, shortTitle, mmss, fmtMin, countStates, colorOf, moved, forecast, lastUsed } from './logic.js';
import { MODE, startTrack } from './parts.js';
import { bookPlace, WORDS, REVIEW_DAYS } from './plan.js';
import { vidOf } from './player.js';
import { howOf } from './setup.js';

export const KIND = { video: '動画', book: '参考書', drill: '問題集', web: 'サイト' };
const md = (d) => `${+d.slice(5, 7)}/${+d.slice(8)}`;
export const isVideo = (tr) => tr.kind === 'video' && tr.items?.length > 0;

function AskMinutes({ tr, log, toast }) {
  const [m, setM] = useState('');
  const put = async (e) => {
    e.preventDefault();
    const n = Number(m);
    if (!Number.isInteger(n) || n < 1 || n > 1440) { toast({ text: '1〜1440 の分で入れてください' }); return; }
    try { await store.setMinutes(tr.id, log.id, n); toast({ text: `${n}分を記録しました` }); } catch (err) { toast({ text: err.message }); }
  };
  return html`<form class="askmin" onSubmit=${put}>
    <span class="grow">${dateShort(log.day)} ${log.mode === 'listen' ? 'ながら ' : ''}${moved(tr, log) || '前回の分'}。何分だった？</span>
    <input type="number" inputmode="numeric" min="1" value=${m} onChange=${(e) => setM(e.target.value)} placeholder="分" aria-label="かかった分" />
    <button class="btn small primary">入れる</button>
  </form>`;
}

// どこまで来たか: 動画は「見た / 聞いた / 身についた」、参考書は章、金のフレーズは語数
export function progressOf(s, tr) {
  const total = tr.items?.length || 0;
  if (total) {
    const c = countStates(s, tr);
    return { done: c.seen + c.mastered, total, unit: '本', c };
  }
  if (tr.kind === 'book') {
    const words = WORDS[tr.id];
    const chapters = s.subjects.find((x) => x.id === tr.subject_id)?.chapters.length || 0;
    const { chapter, page } = bookPlace(tr);
    const all = words || chapters;
    if (!all) return null;
    return { done: Math.min(all, Math.max(0, ((words ? page : chapter) || 1) - 1)), total: all, unit: words ? '語' : '章' };
  }
  return null;
}

// 進み具合の帯と、見終わる日の見込み
export function ProgLine({ s, tr, withForecast = true }) {
  const t = today();
  const p = progressOf(s, tr);
  if (!p) return null;
  const pct = Math.round((p.done / p.total) * 100);
  const w = (n) => `${(n / p.total) * 100}%`;
  const f = withForecast ? forecast(s, tr, t) : null;
  const exam = s.subjects.find((x) => x.id === tr.subject_id)?.exam_date;
  const late = f?.eta && exam && daysBetween(f.eta, exam) < REVIEW_DAYS;
  return html`<div class="prog">
    <div class="prog-top"><b class="num">${pct}<small>%</small></b><span class="fine num">${p.done}/${p.total}${p.unit}${p.unit === '章' ? ' 終わり' : ''}${p.c?.heard ? ` ・ 聞いただけ ${p.c.heard}本` : ''}</span></div>
    <span class="bar multi" style=${{ '--c': colorOf(s, tr.subject_id) }}>
      ${p.c ? html`<i class="m" style=${{ width: w(p.c.mastered) }}></i><i class="s" style=${{ width: w(p.c.seen) }}></i><i class="h" style=${{ width: w(p.c.heard) }}></i>` : html`<i class="s" style=${{ width: w(p.done) }}></i>`}</span>
    ${f && (f.rest === 0 ? html`<span class="fc ok">全部見終わりました</span>`
      : f.none ? html`<span class="fc">この2週間は集中で進んでいません(残り${f.rest}本)</span>`
      : html`<span class=${'fc' + (late ? ' late' : '')}>このペース(週${f.perWeek}本)なら <b>${f.eta.slice(0, 4) !== t.slice(0, 4) ? `${+f.eta.slice(0, 4)}年` : ''}${md(f.eta)}</b> に見終わる${exam ? (late ? ' ・ 過去問の時間が足りないかも' : ' ・ 間に合うペース') : ''}</span>`)}
  </div>`;
}

// 教材の絵: 動画は「次はここ」のサムネイル、ほかは種類の絵
export function Thumb({ s, tr, mode = 'focus' }) {
  if (isVideo(tr)) {
    const p = lane(tr, mode);
    const id = vidOf(tr.items[Math.min(tr.items.length, p.n || 1) - 1]?.url);
    if (id) return html`<span class="thumb"><img src=${`https://i.ytimg.com/vi/${id}/mqdefault.jpg`} alt="" loading="lazy" /></span>`;
  }
  return html`<span class="thumb plain" style=${{ '--c': colorOf(s, tr.subject_id) }}><${Icon} name=${tr.kind === 'video' ? 'play' : tr.kind === 'web' ? 'web' : tr.kind === 'drill' ? 'pen' : 'book'} size=${22} /></span>`;
}

// 流す・始めるボタン。開き方(YouTube / アプリの中)と、動画かどうかをここで吸収する
export function PlayLink({ s, tr, mode, toast, open, cls, label, children }) {
  const m = isVideo(tr) ? mode : 'focus';
  const p = lane(tr, m);
  const begin = () => { if (!tr.started_at) startTrack(tr, m, toast); };
  if (isVideo(tr) && m !== 'listen' && howOf(s, tr.id) === 'app' && vidOf(p.url)) return html`<button class=${cls} aria-label=${label} onClick=${() => open({ type: 'play', id: tr.id, mode: m })}>${children}</button>`;
  if (p.url && !p.finished) return html`<a class=${cls} aria-label=${label} href=${p.url} target="_blank" rel="noopener" onClick=${begin}>${children}</a>`;
  return html`<button class=${cls} aria-label=${label} onClick=${() => { begin(); open({ type: 'timer', key: tr.id }); }}>${children}</button>`;
}

const agoLabel = (u, t) => {
  if (!u) return '';
  if (u === '9') return 'いま';
  const d = u.length > 10 ? jstDay(u) : u;
  const n = daysBetween(d, t);
  return n <= 0 ? '今日' : n === 1 ? '昨日' : n < 14 ? `${n}日前` : md(d);
};
const jstDay = (iso) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Tokyo' }).format(new Date(iso));
export const usedLabel = (s, u) => agoLabel(u, today());

// 教材1つ。たたんだ1行を押すと開く(いちばん最近使ったものは初めから開いている)
export function Material({ tr, s, mode, toast, open, opened, onToggle }) {
  const t = today();
  const video = isVideo(tr);
  const m = video ? mode : 'focus';
  const p = lane(tr, m);
  const running = !!tr.started_at;
  const logs = s.logs.filter((l) => l.track_id === tr.id);
  const ask = logs.filter((l) => l.minutes == null && l.from_n !== l.to_n && daysBetween(l.day, t) <= 3).slice(0, 2);
  const last = logs[0];
  const todayN = logs.filter((l) => l.day === t && (l.mode === 'listen') === (m === 'listen')).reduce((a, l) => a + Math.max(0, (l.to_n || 0) - (l.from_n || 0)), 0);
  const used = agoLabel(lastUsed(s, tr), t);
  const where = p.finished ? '全部おわり' : video ? `${p.n}本目から${p.t ? ` ${mmss(p.t)}` : ''}` : shortTitle(p.title) ? `${shortTitle(p.title)}から` : 'はじめから';
  return html`<div class=${'mat' + (opened ? ' open' : '') + (running ? ' running' : '')}>
    <button class="mat-top" aria-expanded=${opened} onClick=${onToggle}><${Thumb} s=${s} tr=${tr} mode=${m} />
      <span class="grow"><b>${tr.name}</b><span class="fine">${KIND[tr.kind] || '動画'} ・ ${where}${used ? ` ・ ${used}` : ''}</span></span><span class="chev" aria-hidden="true"></span></button>
    ${opened && html`<div class="mat-b">
      ${video && !p.finished && html`<p class="mat-title">${shortTitle(p.title)}${m === 'listen' && p.fresh ? '(まだ聞いていません)' : ''}</p>`}
      <${ProgLine} s=${s} tr=${tr} />
      ${running ? html`<p class="mat-run">${MODE[tr.started_mode || 'focus']}で測っています(いちばん上のカードで止められます)</p>`
        : html`<div class="btnrow">
          ${p.finished
            ? html`<button class="btn" onClick=${() => open({ type: 'item', id: tr.id, n: 1, mode: m })}>もう一度 最初から</button>`
            : html`<${PlayLink} s=${s} tr=${tr} mode=${m} toast=${toast} open=${open} cls="btn primary"><${Icon} name=${!video ? 'flag' : m === 'listen' ? 'ear' : 'play'} size=${16} />${!video ? (p.url ? '開いて始める' : '測って始める') : m === 'listen' ? '続きを聞く' : '続きを見る'}<//>`}
          <button class="btn" onClick=${() => open({ type: 'move', id: tr.id, mode: m })}>${video ? 'まとめて記録' : '記録する'}</button></div>`}
      ${ask.map((l) => html`<${AskMinutes} key=${l.id} tr=${tr} log=${l} toast=${toast} />`)}
      ${last && html`<p class="mat-last">前回 ${dateShort(last.day)} ${last.mode === 'listen' ? 'ながら ' : ''}${moved(tr, last) || ''}${last.minutes ? ` ${fmtMin(last.minutes)}` : ''}${last.note ? `「${last.note}」` : ''}${todayN > 0 ? ` ・ 今日 ${todayN}本` : ''}</p>`}
      <div class="mat-links">${video && html`<button class="link" onClick=${() => open({ type: 'items', id: tr.id, mode: m })}>動画の一覧から選ぶ</button>`}
        <button class="link" onClick=${() => open({ type: 'track', id: tr.id })}>${video ? '動画を足す・直す' : '直す'}</button></div>
    </div>`}
  </div>`;
}

// 動画の一覧(好きな動画から流す)
export function ItemsSheet({ s, tr, mode, onClose, open }) {
  const cur = lane(tr, mode).n || 1;
  const scroll = (el) => { if (el && !el.dataset.at) { el.dataset.at = 1; const on = el.querySelector('.on'); if (on) el.scrollTop = on.offsetTop - el.offsetTop - 60; } };
  return html`<${Sheet} title=${tr.name} onClose=${onClose}>
    <div class="picklist tall" ref=${scroll}>${tr.items.map((it) => html`<button key=${it.n} class=${'pick vid' + (it.n === cur ? ' on' : '')} onClick=${() => open({ type: 'item', id: tr.id, n: it.n, mode })}>
      <span class="thumb s"><img src=${`https://i.ytimg.com/vi/${vidOf(it.url)}/default.jpg`} alt="" loading="lazy" /></span>
      <span class="grow"><b class="num">${it.n}本目</b>${it.n === cur ? html`<small class="pl-tag">次はここ</small>` : ''}<span>${shortTitle(it.title)}</span></span>${it.d && html`<span class="len num">${mmss(it.d)}</span>`}</button>`)}</div>
  <//>`;
}
