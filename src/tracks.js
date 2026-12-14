// 続きから: 教材ごとのカード。動画は「集中」と「ながら」で別々に「次はここから」を持つ
import React, { useState } from 'react';
import { html, today, daysBetween, dateShort, Fold, copyText } from './core.js';
import { Icon } from './icons.js';
import * as store from './store.js';
import { lane, shortTitle, mmss, fmtMin, countStates, colorOf } from './logic.js';
import { MODE, startTrack } from './parts.js';
import { activeSubjects, stashSubjects, bookPlace, WORDS } from './plan.js';

export const KIND = { video: '動画', book: '参考書', drill: '問題集', web: 'サイト' };

// 進んだ範囲を言葉にする
function moved(tr, l) {
  const { from_n: from, to_n: to } = l;
  if (from == null || to == null) return '';
  if (tr.kind !== 'video') return from !== to ? `${from}→${to}` : '時間だけ';
  if (to === from) return `${from}本目の途中`;
  if (to < from) return `${to}本目に戻した`;
  return from === to - 1 ? `${from}本目` : `${from}〜${to - 1}本目`;
}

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

function Lane({ tr, mode, toast, open }) {
  const p = lane(tr, mode);
  const isVideo = tr.kind === 'video' && tr.items?.length > 0;
  const copy = async () => { toast({ text: (await copyText(p.url)) ? 'リンクをコピーしました' : 'コピーできませんでした' }); };
  const label = p.finished ? '全部終わりました 🎉'
    : isVideo ? `${p.n}本目${p.t ? ` ${mmss(p.t)}` : ''} ${shortTitle(p.title)}` : shortTitle(p.title) || 'はじめから';
  return html`<div class=${'lane ' + mode}>
    <div class="lane-h"><span class="lane-tag">${mode === 'listen' ? html`<${Icon} name="ear" size=${13} />` : html`<${Icon} name="play" size=${13} />`}${MODE[mode]}</span>
      ${p.fresh && html`<span class="fine">まだ聞いていません</span>`}</div>
    <p class="track-next">${label}</p>
    <div class="btnrow">
      ${p.url && !p.finished
        ? html`<a class=${'btn small ' + (mode === 'focus' ? 'primary' : 'soft')} href=${p.url} target="_blank" rel="noopener" onClick=${() => !tr.started_at && startTrack(tr, mode, toast)}>${isVideo ? '続きから' : '開く'}</a>`
        : html`<button class=${'btn small ' + (mode === 'focus' ? 'primary' : 'soft')} onClick=${() => { if (!tr.started_at) startTrack(tr, mode, toast); open({ type: 'timer', key: tr.id }); }}>時間を測る</button>`}
      <button class="btn small" onClick=${() => open({ type: 'move', id: tr.id, mode })}>ここまで${mode === 'listen' ? '聞いた' : ''}</button>
      ${p.url && !p.finished && html`<button class="btn small" onClick=${copy}>コピー</button>`}
    </div>
  </div>`;
}

// 参考書: 章(金のフレーズは単語の番号)でどこまで来たか
function BookProg({ tr, s }) {
  const sub = s.subjects.find((x) => x.id === tr.subject_id);
  const { chapter, page } = bookPlace(tr);
  const words = WORDS[tr.id];
  const total = words || sub?.chapters.length || 0;
  if (!total) return null;
  const done = Math.min(total, Math.max(0, ((words ? page : chapter) || 1) - 1));
  return html`<div class="study-prog"><span class="bar" style=${{ '--c': colorOf(s, tr.subject_id) }}><i style=${{ width: `${(done / total) * 100}%` }}></i></span>
    <span class="fine num">${words ? `${done}/${total}語` : `${done}/${total}章 終わり`}</span></div>`;
}

export function TrackCard({ tr, s, toast, open }) {
  const t = today();
  const total = tr.items?.length || 0;
  const c = total ? countStates(s, tr) : null;
  const logs = s.logs.filter((l) => l.track_id === tr.id);
  const ask = logs.filter((l) => l.minutes == null && l.mode !== 'listen' && l.from_n !== l.to_n && daysBetween(l.day, t) <= 3).slice(0, 2);
  const pct = (n) => (total ? `${(n / total) * 100}%` : '0%');
  return html`<div class=${'track' + (tr.started_at ? ' running' : '')}>
    <div class="track-h"><span class="tag">${KIND[tr.kind] || '動画'}</span><b class="grow">${tr.name}</b>
      <button class="link" onClick=${() => open({ type: 'track', id: tr.id })}>直す</button></div>
    ${c && html`<div class="study-prog"><span class="bar multi" style=${{ '--c': colorOf(s, tr.subject_id) }}>
        <i class="m" style=${{ width: pct(c.mastered) }}></i><i class="s" style=${{ width: pct(c.seen) }}></i><i class="h" style=${{ width: pct(c.heard) }}></i></span>
      <span class="fine num">見た ${c.seen + c.mastered}/${total}${c.heard ? ` ・ 聞いた ${c.heard}` : ''}</span></div>`}
    ${tr.kind === 'book' && html`<${BookProg} tr=${tr} s=${s} />`}
    <${Lane} tr=${tr} mode="focus" toast=${toast} open=${open} />
    ${tr.kind === 'video' && total > 0 && html`<${Lane} tr=${tr} mode="listen" toast=${toast} open=${open} />`}
    ${ask.map((l) => html`<${AskMinutes} key=${l.id} tr=${tr} log=${l} toast=${toast} />`)}
    ${logs.length > 0 && html`<${Fold} id=${'track-log-' + tr.id} title="これまで" count=${logs.length} open=${false}>
      ${logs.slice(0, 10).map((l) => html`<div class="scorerow" key=${l.id}><span>${dateShort(l.day)}</span>
        <span class="grow">${l.mode === 'listen' ? '〔ながら〕' : ''}${moved(tr, l) || '時間だけ'}${l.note ? `「${l.note}」` : ''}</span>
        <span class="fine">${l.minutes ? fmtMin(l.minutes) : '−'}</span></div>`)}
    <//>`}
  </div>`;
}

export function TracksView({ s, toast, open }) {
  const t = today();
  const groupsOf = (subs) => subs.map((sub) => ({ sub, list: s.tracks.filter((x) => x.subject_id === sub.id) })).filter((g) => g.list.length);
  const groups = groupsOf(activeSubjects(s, t));
  const stash = groupsOf(stashSubjects(s, t));
  const view = (g) => html`<div key=${g.sub.id}>
    <p class="sec-title" style=${{ '--c': colorOf(s, g.sub.id) }}>${g.sub.name}</p>
    <div class="tracks">${g.list.map((tr) => html`<${TrackCard} key=${tr.id} tr=${tr} s=${s} toast=${toast} open=${open} />`)}</div>
    ${g.sub.id === 'music' && html`<a class="btn wide soft" href="../hikigatari/">覚えた進行を ひきがたりで鳴らす</a>`}</div>`;
  return html`<div>
    ${groups.map(view)}
    ${!groups.length && html`<p class="empty">${s.loading ? '読み込み中…' : 'まだ続きカードがありません。'}</p>`}
    ${stash.length > 0 && html`<${Fold} id="stash-tracks" title="積んでおく置き場" count=${stash.length} open=${false}>${stash.map(view)}<//>`}
    <button class="btn wide" onClick=${() => open({ type: 'track' })}><${Icon} name="plus" size=${16} />続きカードを足す</button>
    <p class="fine">YouTube の再生リスト・本・過去問サイトの「次はここから」。次に見る画面のスクショを Muse か Claude に送っても進みます(聞き流しのときは「ながら」と添えてください)。</p>
  </div>`;
}
