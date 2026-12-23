// 教材(v11): 登録した教材の一覧・1つずつのくわしい画面・登録のページ
import React, { useState } from 'react';
import { html, today, dateShort, lsGet, lsSet, Fold } from './core.js';
import { Icon } from './icons.js';
import * as store from './store.js';
import { lane, colorOf, byRecent, itemState, STATE_LABEL, labelOf, lapOf, lapsDone, trackTotals, moved, fmtMin, fmtSec, about, mmss, isReplay } from './logic.js';
import { memosOf, memoUrl, withMemo, withoutMemo, howOf } from './setup.js';
import { ProgLine, PlayLink, Thumb, KIND, isVideo, progressOf, placeText } from './tracks.js';
import { Code } from './items.js';
import { activeSubjects, stashSubjects, doneSubjects, WORDS } from './plan.js';
import { KINDS, kindOf } from './study.js';
import { EditTrack } from './sheets.js';
import { BookSheet, bookOf } from './book.js';
import { AddVideo, TopicTabs, inTopic, liveTopic } from './topic.js';

export const md = (d) => dateShort(d).replace(/（.）/, '');

/* ---- 棚(読書記録の本棚と同じ形) ---- */
export function ShelfView({ s, toast, open }) {
  const t = today();
  const [kind, setKind] = useState('all');
  const [topicIn, setTopic] = useState('');
  const [look, setLookS] = useState(() => lsGet('manabi:look') || 'cover');
  const setLook = (v) => { setLookS(v); lsSet('manabi:look', v); };
  const id = decodeURIComponent((location.hash.split('/')[2] || '').split('?')[0]);
  const one = id && s.tracks.find((x) => x.id === id);
  if (one) return html`<${TrackDetail} key=${id} s=${s} tr=${one} toast=${toast} open=${open} />`;
  const groups = [...activeSubjects(s, t), ...stashSubjects(s, t), ...doneSubjects(s, t)]
    .map((sub) => [sub, byRecent(s, s.tracks.filter((x) => x.subject_id === sub.id))]).filter((x) => x[1].length);
  const every = groups.flatMap(([sub, list]) => list.map((tr) => ({ sub, tr })));
  const inKind = every.filter((x) => kindOf(x.tr) === 'video').map((x) => x.tr);
  const topic = kind === 'video' ? liveTopic(inKind, topicIn) : '';
  const fit = (x) => (kind === 'all' || kindOf(x.tr) === kind) && inTopic(x.tr, topic);
  const rows = every.filter(fit);
  const href = (tr) => `#/shelf/${encodeURIComponent(tr.id)}`;
  const pctOf = (tr) => { const p = progressOf(s, tr); return p ? Math.round((p.done / p.total) * 100) : null; };
  return html`<div>
    <div class="shelf-tabs" role="group" aria-label="種類">${[['all', 'すべて'], ...KINDS.map(([k, , l]) => [k, l])].map(([k, l]) => html`<button key=${k} class=${kind === k ? 'on' : ''} aria-pressed=${kind === k} onClick=${() => setKind(k)}>${l}<small class="num">${every.filter((x) => k === 'all' || kindOf(x.tr) === k).length}</small></button>`)}</div>
    ${kind === 'video' && html`<${TopicTabs} list=${inKind} value=${topic} onChange=${setTopic} />`}
    <div class="shelf-bar"><a class="btn small" href=${kind === 'video' ? '#/add/video' : '#/add'}><${Icon} name="plus" size=${16} />${kind === 'video' ? '動画を登録' : '教材を登録'}</a><div class="looks" role="group" aria-label="見せ方">${[['cover', '表紙'], ['list', '一覧']].map(([k, l]) => html`<button key=${k} class=${'btn small' + (look === k ? ' on' : '')} aria-pressed=${look === k} onClick=${() => setLook(k)}>${l}</button>`)}</div></div>
    ${look === 'cover' ? html`<div class="shelf-grid">${rows.map(({ sub, tr }, i) => { const p = pctOf(tr); return html`<a class="book9" key=${tr.id} href=${href(tr)}>
        <span class="book9-c"><${Thumb} s=${s} tr=${tr} />${tr.started_at ? html`<em>勉強中</em>` : ''}</span>
        <span class="board">${rows[i - 1]?.sub !== sub && html`<i>${sub.name}</i>`}</span>
        <span class="book9-t">${tr.name}</span><small class="num">${tr.topic ? `${tr.topic} ・ ` : ''}${placeText(tr, 'focus')}${p != null ? ` ・ ${p}%` : ''}</small></a>`; })}</div>`
      : groups.map(([sub, list]) => [sub, list.filter((tr) => fit({ tr }))]).filter((x) => x[1].length).map(([sub, list]) => html`<section class="sec shelf" key=${sub.id} style=${{ '--c': colorOf(s, sub.id) }}><h3><i class="key"></i>${sub.name}</h3><div class="card list">
      ${list.map((tr) => { const p = pctOf(tr); return html`<a class="mat" key=${tr.id} href=${href(tr)}>
        <${Thumb} s=${s} tr=${tr} /><span class="grow"><span class="mat-n">${tr.name}</span>
          <small class="num">${tr.topic || KIND[tr.kind] || '教材'} ・ 次は ${placeText(tr, 'focus')}</small>
          ${p != null && html`<span class="mat-bar"><span class="bar"><i style=${{ width: `${p}%` }}></i></span><small class="num">${p}%</small></span>`}</span>
        <${Icon} name="right" size=${16} /></a>`; })}</div></section>`)}
    ${!rows.length && html`<div class="blank card"><p>${s.loading ? '読み込み中…' : 'まだ教材がありません。'}</p>${!s.loading && html`<a class="btn primary wide" href="#/add">教材を登録する</a>`}</div>`}
  </div>`;
}

/* ---- 登録のページ ---- */
export function AddView({ s, toast, open }) {
  const [path, q] = location.hash.split('?');
  const kind = path.split('/')[2] || '';
  const qs = new URLSearchParams(q || '');
  const sid = qs.get('s') || undefined;
  const tail = sid ? `?s=${encodeURIComponent(sid)}` : '';
  const done = (id) => { location.hash = id ? `#/shelf/${encodeURIComponent(id)}` : '#/shelf'; };
  if (!s.subjects.length) return html`<div class="blank"><p>${s.loading ? '読み込み中…' : '先に、資格・科目を足してください。'}</p>${!s.loading && html`<button class="btn primary wide" onClick=${() => open({ type: 'subject' })}>資格・科目を足す</button>`}</div>`;
  if (kind === 'book') return html`<${BookSheet} page=${true} s=${s} subjectId=${sid} onClose=${done} toast=${toast} />`;
  if (kind === 'video' && !qs.get('full')) return html`<${AddVideo} s=${s} subjectId=${sid} topic0=${qs.get('t') || ''} toast=${toast} />`;
  if (kind === 'video' || kind === 'web') return html`<${EditTrack} key=${kind} page=${true} s=${s} tr=${{ kind }} subjects=${s.subjects} subjectId=${sid} onClose=${done} toast=${toast} open=${open} />`;
  return html`<div class="addlist">${[
    ['book', 'scan', '参考書・問題集', '裏のバーコードを読むか、題で探す'],
    ['video', 'play', 'YouTube の動画', 'リンクを貼って、文法・スピーキングなどに分ける'],
    ['web', 'web', 'サイト・アプリ・そのほか', '過去問サイトや単語アプリなど'],
  ].map(([k, ic, l, d]) => html`<a key=${k} href=${`#/add/${k}${tail}`}><${Icon} name=${ic} size=${26} /><span class="grow"><b>${l}</b><small>${d}</small></span><${Icon} name="right" size=${16} /></a>`)}</div>`;
}

/* ---- 1つの教材 ---- */
// 動画1本 = 1マス。章ごとに並べる
function ItemMap({ s, sub, tr, open }) {
  const groups = [];
  (tr.items || []).forEach((it) => {
    const id = it.chapter_id || '';
    let g = groups.at(-1);
    if (!g || g.id !== id) { g = { id, name: sub?.chapters?.find((c) => c.id === id)?.name || '動画', items: [] }; groups.push(g); }
    g.items.push(it);
  });
  const current = tr.items.find((it) => it.n === tr.next_n)?.chapter_id || '';
  return html`<div>${groups.map((g, i) => {
    const done = g.items.filter((it) => ['seen', 'mastered'].includes(itemState(s, tr, it))).length;
    return html`<${Fold} key=${g.id + i} id=${`map-${tr.id}-${g.id || i}`} title=${g.name} count=${`${done}/${g.items.length}`} open=${g.id === current}>
      <div class="masus">${g.items.map((it) => {
        const st = itemState(s, tr, it), c = labelOf(tr, it.n);
        return html`<button key=${it.n} class=${`masu num st-${st}${it.n === tr.next_n ? ' here' : ''}${it.n === tr.listen_n ? ' earhere' : ''}`} onClick=${() => open({ type: 'item', id: tr.id, n: it.n })} aria-label=${`${c.text} ${STATE_LABEL[st]}`}>${c.letter ? c.text : c.no}</button>`;
      })}</div><//>`;
  })}</div>`;
}

// 見直しメモ1件: 押すとその動画のその時間から開く(アプリで流す設定の教材はアプリの中で)
export function MemoRow({ s, m, tr, toast, open }) {
  const it = (tr.items || []).find((x) => x.n === m.n);
  const url = memoUrl(it?.url, m.t);
  const where = isVideo(tr) ? labelOf(tr, m.n).text : `${WORDS[tr.id] ? 'No.' : 'p.'}${m.n}`;
  const del = () => store.savePref('study_setup', withoutMemo(s, tr.id, m.id)).then(() => toast({ text: 'メモを消しました', undo: () => store.savePref('study_setup', withMemo(store.getState(), tr.id, m)).catch((err) => toast({ text: err.message })) })).catch((err) => toast({ text: err.message }));
  return html`<div class="memo"><span class="grow"><b class="num">${where}${m.t ? ` ${mmss(m.t)}` : ''}</b>${m.text || '(ひとことなし)'}<small>${md(m.day)}</small></span>
    ${isVideo(tr) && howOf(s, tr.id) === 'app'
      ? html`<button class="btn small" onClick=${() => open({ type: 'play', id: tr.id, mode: 'focus', n: m.n, t: m.t })}>開く</button>`
      : url && html`<a class="btn small" href=${url} target="_blank" rel="noopener">開く</a>`}
    <button class="iconbtn" onClick=${del} aria-label="メモを消す"><${Icon} name="x" size=${16} /></button></div>`;
}

// 周回の振り返り: 何周目か・見終わった周はいつからいつまで何時間かけたか
function Laps({ tr }) {
  const rows = ['focus', 'listen'].flatMap((m) => [
    { m, lap: lapOf(tr, m), now: true },
    ...lapsDone(tr, m).map((x) => ({ m, lap: x.lap, x })),
  ]).filter((r) => (r.now ? r.lap > 1 || lapsDone(tr, r.m).length > 0 : true));
  if (!rows.length) return null;
  const total = tr.items?.length || 0;
  return html`<${Fold} id=${'laps-' + tr.id} title="周回" count=${`${lapOf(tr, 'focus')}周目`} open=${true}>
    <ol class="laps9">${rows.map((r) => html`<li key=${r.m + r.lap + (r.now ? 'n' : 'd')}>
      <span class="mtag">${r.m === 'listen' ? 'ながら' : '集中'}</span><b class="num">${r.lap}周目</b>
      ${r.now ? html`<span class="now num">いま ${Math.min(total, (r.m === 'listen' ? tr.listen_n ?? tr.next_n : tr.next_n) || 1)}/${total}本目</span>`
        : html`<span class="fine num">${r.x.start ? `${md(r.x.start)}〜` : ''}${md(r.x.end)}${r.x.minutes ? ` ・ ${r.m === 'listen' ? about(r.x.minutes) : fmtMin(r.x.minutes)}` : ''}</span>`}</li>`)}</ol>
    <p class="fine">最後の動画まで記録すると、自動で次の周の最初に戻ります。</p>
  <//>`;
}

// 勉強ノート: いつ・どこからどこまで・何分・メモ。「ながら」は1日ぶんを1つにまとめる
function Notebook({ s, tr, open }) {
  const recs = new Map(s.records.map((r) => [r.id, r]));
  // 消した記録の分は出さない
  const logs = s.logs.filter((l) => l.track_id === tr.id && (!l.record_id || recs.has(l.record_id))).map((l) => ({ ...l, minutes: recs.get(l.record_id)?.minutes ?? l.minutes, secs: recs.get(l.record_id)?.secs ?? l.secs }));
  if (!logs.length) return null;
  const days = [];
  logs.forEach((l) => { const g = days.find((x) => x.day === l.day); if (g) g.list.push(l); else days.push({ day: l.day, list: [l] }); });
  days.sort((a, b) => b.day.localeCompare(a.day));
  const fold = (list) => {
    const out = [], hear = list.filter((l) => l.mode === 'listen' && !isReplay(l));
    let done = false;
    list.forEach((l) => {
      if (l.mode !== 'listen' || isReplay(l) || hear.length < 2) { out.push(l); return; }
      if (done) return; done = true;
      const last = hear.reduce((a, b) => ((b.to_n ?? 0) > (a.to_n ?? 0) || ((b.to_n === a.to_n) && (b.t || 0) > (a.t || 0)) ? b : a));
      const from = Math.min(...hear.map((x) => x.from_n ?? Infinity));
      out.push({ ...l, from_n: Number.isFinite(from) ? from : l.from_n, to_n: last.to_n, t: last.t, minutes: hear.reduce((a, x) => a + (x.minutes || 0), 0), note: hear.map((x) => x.note).filter(Boolean).join(' / '), count: hear.length });
    });
    return out;
  };
  const laps = (tr.laps || []).length > 0 || (tr.lap || 1) > 1;
  return html`<${Fold} id=${'note-' + tr.id} title="勉強ノート" count=${`${days.length}日`} open=${true}>
    <ol class="nb">${days.slice(0, 30).map((g) => html`<li key=${g.day}><span class="nb-d num">${md(g.day)}</span><div class="grow">
      ${fold(g.list).map((l) => html`<${l.count ? 'p' : 'button'} class="nb-r" key=${l.id} onClick=${l.count ? undefined : () => open({ type: 'fix', id: l.record_id, log_id: l.id })}><span class="mtag">${l.mode === 'listen' ? 'ながら' : '集中'}</span>${moved(tr, l) || '時間だけ'}<small class="num">${[l.minutes ? (l.mode === 'listen' ? about(l.minutes) : l.secs != null ? fmtSec(l.secs) : fmtMin(l.minutes)) : '', laps || (l.lap || 1) > 1 ? `${l.lap || 1}周目` : '', l.count ? `${l.count}回分` : ''].filter(Boolean).join(' ・ ')}</small>
        ${l.note && html`<span class="nb-note">${l.note}</span>`}<//>`)}</div></li>`)}</ol>
  <//>`;
}

function TrackDetail({ s, tr, toast, open }) {
  const sub = s.subjects.find((x) => x.id === tr.subject_id);
  const video = isVideo(tr);
  const tot = trackTotals(s, tr, today());
  const memos = [...memosOf(s, tr.id)].sort((a, b) => b.day.localeCompare(a.day));
  const lanes = video ? [['focus', '集中', '見る'], ['listen', 'ながら', '聞く']] : [['focus', '次はここから', tr.kind === 'web' ? '開く' : '始める']];
  return html`<div class="detail" style=${{ '--c': colorOf(s, tr.subject_id) }}>
    <div class="det-h"><div class="grow"><small>${sub?.name || ''} ・ ${tr.topic || KIND[tr.kind] || '教材'}</small><h2>${tr.name}</h2></div>${!video && html`<button class="covbtn" onClick=${() => open({ type: 'cover', id: tr.id })} aria-label="表紙の画像を入れる・変える"><${Thumb} s=${s} tr=${tr} /><small>${bookOf(s, tr.id)?.cover ? '画像を変える' : '画像を入れる'}</small></button>`}</div>
    ${lanes.map(([m, l, go]) => { const p = lane(tr, m); return html`<div class="det-lane" key=${m}><span class="grow"><small>${l}${p.t ? ` ・ ${mmss(p.t)}から` : ''}</small>${video ? (p.finished ? html`<b class="code">完走</b>` : html`<${Code} tr=${tr} n=${p.n || 1} />`) : html`<b class="code num">${placeText(tr, m)}</b>`}</span>
      ${tr.started_at ? (tr.started_mode || 'focus') === m && html`<button class="btn small primary" onClick=${() => open({ type: 'timer', key: tr.id })}>勉強中</button>` : !p.finished && html`<${PlayLink} s=${s} tr=${tr} mode=${m} toast=${toast} open=${open} cls="btn small primary">${go}<//>`}
      <button class="btn small" onClick=${() => open({ type: 'move', id: tr.id, mode: m })}>記録する</button></div>`; })}
    <${ProgLine} s=${s} tr=${tr} />
    ${tot.n > 0 && html`<p class="fine num">これまで ${[tot.focus ? `集中 ${fmtMin(tot.focus)}` : '', tot.listen ? `ながら ${about(tot.listen)}` : ''].filter(Boolean).join(' ・ ')}</p>`}
    ${video && html`<section class="sec"><h3>進み具合</h3><div class="legend states"><span class="leg"><i class="masu st-none"></i>まだ</span><span class="leg"><i class="masu st-heard"></i>聞いただけ</span><span class="leg"><i class="masu st-seen"></i>集中で見た</span><span class="leg"><i class="masu st-mastered"></i>身についた</span></div>
      <${ItemMap} s=${s} sub=${sub} tr=${tr} open=${open} /></section>`}
    ${memos.length > 0 && html`<${Fold} id=${'memo-' + tr.id} title="見直したい場面" count=${memos.length} open=${true}>${memos.slice(0, 40).map((m) => html`<${MemoRow} key=${m.id} s=${s} m=${m} tr=${tr} toast=${toast} open=${open} />`)}<//>`}
    <${Laps} tr=${tr} />
    <${Notebook} s=${s} tr=${tr} open=${open} />
    <button class="btn wide" onClick=${() => open({ type: 'track', id: tr.id })}>${video ? '動画を足す・分類や設定を直す' : '名前・ページ数などを直す'}</button>
  </div>`;
}
