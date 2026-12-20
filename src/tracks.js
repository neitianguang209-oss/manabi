// 教材のカード(きょうの画面の「続きから」)。上で選んだ見方(集中 / ながら)の「次はここから」を1つだけ出す
import React, { useState } from 'react';
import { html, today, daysBetween, dateShort, copyText } from './core.js';
import { Icon } from './icons.js';
import * as store from './store.js';
import { lane, shortTitle, mmss, fmtMin, countStates, colorOf, moved, forecast } from './logic.js';
import { MODE, startTrack } from './parts.js';
import { bookPlace, WORDS, REVIEW_DAYS } from './plan.js';
import { spanOf, speedOf, nextSpeed, vidOf } from './player.js';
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
    <span class="grow">${dateShort(log.day)} ${moved(tr, log) || '前回の分'}。何分だった？</span>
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

export function Material({ tr, s, mode, toast, open }) {
  const t = today();
  const video = isVideo(tr);
  const m = video ? mode : 'focus';
  const p = lane(tr, m);
  const running = !!tr.started_at;
  const logs = s.logs.filter((l) => l.track_id === tr.id);
  const ask = logs.filter((l) => l.minutes == null && l.mode !== 'listen' && l.from_n !== l.to_n && daysBetween(l.day, t) <= 3).slice(0, 2);
  const last = logs[0];
  const copy = async () => { toast({ text: (await copyText(p.url)) ? 'リンクをコピーしました' : 'コピーできませんでした' }); };
  const begin = () => { if (!running) startTrack(tr, m, toast); };
  const where = p.finished ? '全部終わりました'
    : video ? html`<b class="num">${p.n}本目</b>${p.t ? html`<span class="num"> ${mmss(p.t)}〜</span>` : ''}<span class="ttl">${shortTitle(p.title)}</span>`
      : html`<span class="ttl">${shortTitle(p.title) || 'はじめから'}</span>`;
  // 今日この教材で進んだ本数(記録したぶん)と、プレーヤーで見ていた場所(まだ記録していないぶん)
  const todayN = logs.filter((l) => l.day === t && (l.mode === 'listen') === (m === 'listen')).reduce((a, l) => a + Math.max(0, (l.to_n || 0) - (l.from_n || 0)), 0);
  const span = video ? spanOf(tr, m) : null;
  const rate = speedOf(tr);
  const app = howOf(s, tr.id) === 'app';
  const play = () => open({ type: 'play', id: tr.id, mode: m });
  const canPlay = video && !p.finished && vidOf(lane(tr, m).url || tr.items.find((x) => x.n === p.n)?.url);
  const yt = html`<${Icon} name=${m === 'listen' ? 'ear' : 'play'} size=${15} />`;
  return html`<div class=${'mat' + (running ? ' running' : '') + (m === 'listen' ? ' listen' : '')}>
    <div class="mat-h"><span class="tag">${KIND[tr.kind] || '動画'}</span><b class="grow">${tr.name}</b>
      <button class="link" onClick=${() => open({ type: 'track', id: tr.id })}>直す</button></div>
    <${ProgLine} s=${s} tr=${tr} />
    <div class="mat-next"><span class="mat-k">${m === 'listen' ? html`<${Icon} name="ear" size=${13} />ながらの次` : html`<${Icon} name="play" size=${13} />次はここから`}${m === 'listen' && p.fresh ? '(まだ聞いていません)' : ''}
        ${todayN > 0 && html`<span class="mat-today">今日 ${todayN}本 済</span>`}</span>
      <p>${where}</p>
      ${span?.now && html`<p class="mat-span">この端末で <b>${span.now}</b> まで見ています(まだ記録していません)</p>`}</div>
    ${running
      ? html`<div class="btnrow">
        ${canPlay && (app
          ? html`<button class="btn primary" onClick=${play}>${yt}動画にもどる</button>`
          : html`<a class="btn primary" href=${p.url} target="_blank" rel="noopener">${yt}YouTubeを開き直す</a>`)}
        <p class="mat-run grow">${MODE[tr.started_mode || 'focus']}で測っています(上のカードで止められます)</p></div>`
      : canPlay
        ? html`<div class="btnrow">
          ${app && m !== 'listen'
            ? html`<button class="btn primary" onClick=${play}>${yt}${span?.now ? '見ていた所から' : '続きから見る'}</button>
              <button class="btn speed" onClick=${() => store.setSpeed(tr.id, nextSpeed(rate))} aria-label=${`速さ ${rate}倍。押すと変わります`}><small>速さ</small><b class="num">${rate}</b></button>`
            : html`<a class="btn primary" href=${p.url} target="_blank" rel="noopener" onClick=${begin}>${yt}${m === 'listen' ? 'YouTubeで聞く' : 'YouTubeで続きから'}</a>`}
        </div>
        <div class="btnrow sub">
          <button class="btn" onClick=${() => open({ type: 'move', id: tr.id, mode: m })}>${m === 'listen' ? 'ここまで聞いた' : 'ここまで見た'}</button>
          ${app && m !== 'listen'
            ? html`<a class="btn" href=${p.url} target="_blank" rel="noopener" onClick=${begin}>YouTubeで開く</a>`
            : html`<button class="btn" onClick=${play}>アプリで流す</button>`}
        </div>`
        : html`<div class="btnrow">
        ${p.url && !p.finished
          ? html`<a class="btn primary" href=${p.url} target="_blank" rel="noopener" onClick=${begin}><${Icon} name="play" size=${15} />${video ? '続きから見る' : '開いて始める'}</a>`
          : html`<button class="btn primary" onClick=${() => { begin(); open({ type: 'timer', key: tr.id }); }}><${Icon} name="flag" size=${15} />時間を測って始める</button>`}
        <button class="btn" onClick=${() => open({ type: 'move', id: tr.id, mode: m })}>${m === 'listen' ? 'ここまで聞いた' : video ? 'ここまで見た' : 'ここまで進んだ'}</button>
        ${p.url && !p.finished && html`<button class="btn small icon" onClick=${copy} aria-label="リンクをコピー"><${Icon} name="copy" size=${16} /></button>`}
      </div>`}
    ${ask.map((l) => html`<${AskMinutes} key=${l.id} tr=${tr} log=${l} toast=${toast} />`)}
    ${last && html`<p class="mat-last">前回 ${dateShort(last.day)} ${last.mode === 'listen' ? '(ながら)' : ''}${moved(tr, last) || '時間だけ'}${last.minutes ? ` ・ ${fmtMin(last.minutes)}` : ''}${last.note ? ` ・「${last.note}」` : ''}</p>`}
  </div>`;
}
