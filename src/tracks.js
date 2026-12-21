// 教材(きょうの画面)。1行にたたんでおき、押すと開く。上で選んだ見方(集中 / ながら)の続きを出す
import React, { useState } from 'react';
import { html, today, daysBetween, dateShort, Sheet } from './core.js';
import { Icon } from './icons.js';
import * as store from './store.js';
import { lane, shortTitle, mmss, fmtMin, countStates, colorOf, moved, forecast, lastUsed, lapLine } from './logic.js';
import { MODE, startTrack } from './parts.js';
import { bookPlace, WORDS, REVIEW_DAYS } from './plan.js';
import { vidOf } from './player.js';
import { howOf } from './setup.js';
import { bookOf, coverOf } from './book.js';

export const KIND = { video: '動画', book: '参考書', drill: '問題集', web: 'サイト' };
const md = (d) => `${+d.slice(5, 7)}/${+d.slice(8)}`;
export const isVideo = (tr) => tr.kind === 'video' && tr.items?.length > 0;

// どこまで来たか: 動画は「見た / 聞いた / 身についた」、参考書は章、金のフレーズは語数
export function progressOf(s, tr) {
  const total = tr.items?.length || 0;
  if (total) {
    const c = countStates(s, tr);
    return { done: c.seen + c.mastered, total, unit: '本', c };
  }
  const meta = bookOf(s, tr.id);
  if (meta?.pages && tr.kind !== 'web' && !WORDS[tr.id]) {
    const { page } = bookPlace(tr);
    return { done: Math.min(meta.pages, Math.max(0, (page || 1) - 1)), total: meta.pages, unit: 'ページ' };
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
    ${lapLine(tr) && html`<span class="fc lapline">${lapLine(tr)}</span>`}
    ${f && (f.rest === 0 ? html`<span class="fc ok">全部見終わりました</span>`
      : f.none ? html`<span class="fc">この2週間は集中で進んでいません(残り${f.rest}本)</span>`
      : html`<span class=${'fc' + (late ? ' late' : '')}>このペース(週${f.perWeek}本)なら <b>${f.eta.slice(0, 4) !== t.slice(0, 4) ? `${+f.eta.slice(0, 4)}年` : ''}${md(f.eta)}</b> に見終わる${exam ? (late ? ' ・ 過去問の時間が足りないかも' : ' ・ 間に合うペース') : ''}</span>`)}
  </div>`;
}

// 表紙(読めなければ本の絵にもどす)
function CoverThumb({ s, tr, src }) {
  const [bad, setBad] = useState(false);
  if (bad) return html`<span class="thumb plain book" style=${{ '--c': colorOf(s, tr.subject_id) }}><${Icon} name="book" size=${22} /></span>`;
  return html`<span class="thumb book"><img src=${src} alt="" loading="lazy" onError=${() => setBad(true)} /></span>`;
}

// 教材の絵: 動画は「次はここ」のサムネイル、ほかは種類の絵
export function Thumb({ s, tr, mode = 'focus' }) {
  if (isVideo(tr)) {
    const p = lane(tr, mode);
    const id = vidOf(tr.items[Math.min(tr.items.length, p.n || 1) - 1]?.url);
    if (id) return html`<span class="thumb"><img src=${`https://i.ytimg.com/vi/${id}/mqdefault.jpg`} alt="" loading="lazy" /></span>`;
  }
  const cv = coverOf(bookOf(s, tr.id));
  if (cv) return html`<${CoverThumb} s=${s} tr=${tr} src=${cv} />`;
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
