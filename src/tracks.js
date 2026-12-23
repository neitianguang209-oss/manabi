// 教材まわりの共通の部品: 進み具合・絵・始めるボタン・動画を選ぶ窓
import React, { useState } from 'react';
import { html, today, daysBetween, lsSet, Sheet } from './core.js';
import { Icon } from './icons.js';
import { getState, setSpeed, savePref } from './store.js';
import { lane, shortTitle, countStates, colorOf, forecast, lapLine, labelOf } from './logic.js';
import { ItemList } from './items.js';
import { MODE, startTrack } from './parts.js';
import { bookPlace, WORDS, stepOf, REVIEW_DAYS } from './plan.js';
import { vidOf, speedOf, SPEEDS } from './player.js';
import { howOf, setupOf, withTrackHow } from './setup.js';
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
    return { done: Math.min(meta.pages, page > 1 ? page : 0), total: meta.pages, unit: 'ページ' };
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

// 絵の URL(カレンダーの山で使う)
export function thumbSrc(s, tr) {
  const id = isVideo(tr) && vidOf(tr.items[Math.min(tr.items.length, tr.next_n || 1) - 1]?.url);
  return id ? `https://i.ytimg.com/vi/${id}/mqdefault.jpg` : coverOf(bookOf(s, tr.id));
}

// 教材の絵: 動画は「次はここ」のサムネイル、ほかは種類の絵
export function Thumb({ s, tr, mode = 'focus' }) {
  if (isVideo(tr)) {
    const p = lane(tr, mode);
    const id = vidOf(tr.items[Math.min(tr.items.length, p.n || 1) - 1]?.url);
    if (id) return html`<span class="thumb"><img src=${`https://i.ytimg.com/vi/${id}/mqdefault.jpg`} alt="" loading="lazy" /></span>`;
  }
  const cv = coverOf(bookOf(s, tr.id));
  if (cv) return html`<${CoverThumb} key=${cv.slice(-60)} s=${s} tr=${tr} src=${cv} />`;
  return html`<span class="thumb plain" style=${{ '--c': colorOf(s, tr.subject_id) }}><${Icon} name=${tr.kind === 'video' ? 'play' : tr.kind === 'web' ? 'web' : tr.kind === 'drill' ? 'pen' : 'book'} size=${22} /></span>`;
}

// 教材を開くリンク。サイトは登録したときの URL も使う
export const urlOf = (tr) => lane(tr, 'focus').url || (tr.kind === 'web' ? String(tr.source_url || '').split(/\s+/).find((x) => /^https?:\/\//.test(x)) || '' : '');

// 開く速さ(v20)。速さを選ぶとアプリの中で最初からその速さで流れる。YouTube は、向こうの速さで開く(リンクでは速さを渡せない)
export const inAppOf = (s, tr, mode) => isVideo(tr) && mode !== 'listen' && howOf(s, tr.id) === 'app' && !!vidOf(lane(tr, 'focus').url);
export function OpenSpeed({ s, tr, toast }) {
  const app = howOf(s, tr.id) === 'app', cur = speedOf(tr);
  const pick = (v) => {
    if (v) setSpeed(tr.id, v);
    if (app !== !!v || !setupOf(s).tracks?.[tr.id]?.how) savePref('study_setup', withTrackHow(s, tr.id, v ? 'app' : 'yt')).catch((e) => toast({ text: e.message }));
  };
  return html`<div class="ospeed"><p>開く速さ(倍)<small>${app ? 'アプリの中で、最初からこの速さ' : 'YouTubeでは、向こうで速さを選びます'}</small></p>
    <div role="group" aria-label="開く速さ">${SPEEDS.map((v) => html`<button key=${v} class=${app && cur === v ? 'on' : ''} aria-pressed=${app && cur === v} aria-label=${`${v}倍`} onClick=${() => pick(v)}>${v}</button>`)}<button class=${'yt' + (app ? '' : ' on')} aria-pressed=${!app} onClick=${() => pick(0)}>YouTube</button></div></div>`;
}

// 流す・始めるボタン。開き方(YouTube / アプリの中)と、動画かどうかをここで吸収する
export function PlayLink({ s, tr, mode, toast, open, cls, label, children }) {
  const m = isVideo(tr) ? mode : 'focus';
  const p = lane(tr, m);
  // 押したらすぐ測り始めて、勉強中の画面を出す(動画はその上で YouTube が開く)
  const begin = () => { lsSet('manabi:mode', m); if (!tr.started_at) startTrack(tr, m, toast); setTimeout(() => open({ type: 'timer', key: tr.id }), 0); };
  const url = isVideo(tr) ? p.url : urlOf(tr);
  if (isVideo(tr) && m !== 'listen' && howOf(s, tr.id) === 'app' && vidOf(p.url)) return html`<button class=${cls} aria-label=${label} onClick=${() => { lsSet('manabi:mode', m); open({ type: 'play', id: tr.id, mode: m }); }}>${children}</button>`;
  if (url && !p.finished) return html`<a class=${cls} aria-label=${label} href=${url} target="_blank" rel="noopener" onClick=${begin}>${children}</a>`;
  return html`<button class=${cls} aria-label=${label} onClick=${begin}>${children}</button>`;
}

const progressDone = (tr, page) => page >= (WORDS[tr.id] || bookOf(getState(), tr.id)?.pages || Infinity) + stepOf(tr);
// 「次はここ」を短く: 動画は番号、本はページ
export function placeText(tr, mode) {
  if (isVideo(tr)) { const p = lane(tr, mode); return p.finished ? '完走' : labelOf(tr, p.n || 1).text; }
  const { page } = bookPlace(tr);
  if (page && progressDone(tr, page)) return '最後まで';
  if (page) return WORDS[tr.id] ? `No.${page}` : `p.${page}`;
  return tr.next_title ? shortTitle(tr.next_title) : 'はじめ';
}

// 動画の一覧(好きな動画から流す)
export function ItemsSheet({ tr, mode, onClose, open }) {
  const p = lane(tr, mode);
  return html`<${Sheet} title="動画を選ぶ" onClose=${onClose}>
    <p class="fine">${tr.name} ・ ${MODE[mode]}</p>
    <${ItemList} tr=${tr} cur=${p.finished ? 0 : p.n || 1} onPick=${(n) => open({ type: 'item', id: tr.id, n, mode })} />
  <//>`;
}
