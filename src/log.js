// 記録: 週・月・年のグラフ、科目ごとの合計、続いた日のカレンダー、本の学び、記録の一覧
import React, { useState } from 'react';
import { html, today, addDays, addMonth, weekStart, dateShort, Fold, Bar } from './core.js';
import { Icon } from './icons.js';
import * as store from './store.js';
import { entries, counted, sum, fmtMin, streak, goalOf, buckets, seriesOf, colorOf, nameOf, isHobby, learns, genreOf, autoLearn, moved } from './logic.js';
import { StackChart, MODE } from './parts.js';

export const Cover = ({ s, b }) => {
  const src = s.covers?.[b.id];
  return html`<span class="cover">${src ? html`<img src=${src} alt="" loading="lazy" />` : html`<${Icon} name="book" size=${18} />`}</span>`;
};

// 記録の一覧。続きカードの分は「どの教材の何本目まで」も出す。押すと直せる。本は読書記録の分(ここでは直さない)
// withDay のときは日ごとにまとめて、その日の合計を見出しにする
function Row({ s, e, open }) {
  const tr = e.r?.track_id && s.tracks.find((x) => x.id === e.r.track_id);
  const log = e.r && s.logs.find((l) => l.record_id === e.r.id);
  const what = tr ? [tr.name, log && moved(tr, log)].filter(Boolean).join(' ・ ') : '';
  const note = e.r?.note || log?.note;
  const body = html`
    ${e.book ? html`<${Cover} s=${s} b=${e.book} />` : html`<span class="swatch" style=${{ background: colorOf(s, e.key) }}></span>`}
    <span class="grow"><span class="ttl">${e.book ? e.book.title : nameOf(s, e.key)}</span>
      <span class="fine">${e.book ? `本の学び(${genreOf(e.book)})` : html`<span class=${'mtag ' + e.mode}>${MODE[e.mode]}</span>${e.r?.way && html`<span class="mtag way">${e.r.way}</span>`}${what || (e.r.kind === 'daily' && !tr && !e.r.way ? '教材なし' : '')}`}</span>
      ${note && html`<span class="fine note">「${note}」</span>`}</span>
    <span class=${'when num' + (e.mode === 'listen' ? ' listen' : '')}>${fmtMin(e.min)}</span>`;
  return e.r
    ? html`<button class="mini" onClick=${() => open({ type: 'record', id: e.r.id })}>${body}</button>`
    : html`<div class="mini">${body}</div>`;
}
export function RecordList({ s, list, open, withDay }) {
  const rows = [...list].reverse();
  if (!withDay) return html`<div>${rows.map((e, i) => html`<${Row} key=${e.r?.id || e.book.id + e.day + i} s=${s} e=${e} open=${open} />`)}</div>`;
  const days = [];
  rows.forEach((e) => { const g = days.at(-1); if (g && g.day === e.day) g.list.push(e); else days.push({ day: e.day, list: [e] }); });
  return html`<div>${days.map((g) => {
    const study = sum(g.list.filter(counted)), heard = sum(g.list.filter((e) => !counted(e)));
    return html`<div class="dayg" key=${g.day}><div class="dayg-h"><b>${dateShort(g.day)}</b><span class="num">${fmtMin(study)}</span>${heard > 0 && html`<span class="fine">聞いた ${fmtMin(heard)}</span>`}</div>
      ${g.list.map((e, i) => html`<${Row} key=${e.r?.id || e.book.id + e.day + i} s=${s} e=${e} open=${open} />`)}</div>`;
  })}</div>`;
}

function Heatmap({ list, t, goal }) {
  const start = addDays(weekStart(t), -17 * 7);
  const days = Array.from({ length: 18 * 7 }, (_, i) => addDays(start, i));
  const by = new Map();
  list.filter(counted).forEach((e) => by.set(e.day, (by.get(e.day) || 0) + e.min));
  const level = (m) => (!m ? 0 : m >= goal ? 4 : m >= goal / 2 ? 3 : m >= goal / 4 ? 2 : 1);
  return html`<div class="kheat" role="img" aria-label=${`この18週で${days.filter((d) => by.has(d)).length}日勉強しました`}>
    ${days.map((d) => html`<span key=${d} class=${`l${d > t ? 'x' : level(by.get(d))}${d === t ? ' today' : ''}`} title=${`${dateShort(d)} ${fmtMin(by.get(d) || 0)}`}></span>`)}</div>`;
}

function Books({ s, toast }) {
  const books = [...(s.books || [])].map((b) => ({ ...b, min: Math.round(Object.values(b.days || {}).reduce((a, m) => a + Number(m), 0)) })).sort((a, b) => b.min - a.min);
  if (!books.length) return null;
  const on = books.filter((b) => learns(s, b));
  const genres = new Map();
  on.forEach((b) => genres.set(genreOf(b), (genres.get(genreOf(b)) || 0) + b.min));
  const max = Math.max(1, ...genres.values());
  const flip = (b) => {
    const next = { ...(s.prefs.study_books || {}) };
    const want = !learns(s, b);
    if (want === autoLearn(b)) delete next[b.id]; else next[b.id] = want;
    store.savePref('study_books', next).then(() => store.load()).catch((err) => toast({ text: err.message }));
  };
  const row = (b) => html`<div class="mini" key=${b.id}><${Cover} s=${s} b=${b} />
    <span class="grow"><span class="ttl">${b.title}</span><span class="fine">${genreOf(b)} ・ ${fmtMin(b.min)}</span></span>
    <button class=${'chip' + (learns(s, b) ? ' on' : '')} aria-pressed=${learns(s, b)} onClick=${() => flip(b)}>${learns(s, b) ? '✓ 学び' : '入れる'}</button></div>`;
  return html`<section class="card"><h3><span class="dot" style=${{ background: 'var(--s7)' }}></span>本の学び</h3>
    <p class="muted">読書記録で測った時間のうち、教養・ノンフィクション・新書は「趣味の学び」として勉強時間に足します。読書記録は読むだけで書き換えません。</p>
    ${[...genres].sort((a, b) => b[1] - a[1]).map(([g, m]) => html`<div class="genre" key=${g}><span>${g}</span><${Bar} n=${m} d=${max} color="var(--s7)" /><span class="num fine">${fmtMin(m)}</span></div>`)}
    <${Fold} id="books-on" title="学びに数えている本" count=${on.length} open=${false}>${on.map(row)}<//>
    ${books.length > on.length && html`<${Fold} id="books-off" title="数えていない本(小説など)" count=${books.length - on.length} open=${false}>${books.filter((b) => !learns(s, b)).map(row)}<//>`}
  </section>`;
}

const shift = (unit, a, n) => (unit === 'week' ? addDays(a, n * 7) : unit === 'month' ? `${addMonth(a.slice(0, 7), n)}-01` : `${+a.slice(0, 4) + n}-01-01`);
const periodLabel = (unit, a) => (unit === 'week' ? `${+weekStart(a).slice(5, 7)}/${+weekStart(a).slice(8)}〜${+addDays(weekStart(a), 6).slice(5, 7)}/${+addDays(weekStart(a), 6).slice(8)}` : unit === 'month' ? `${+a.slice(0, 4)}年${+a.slice(5, 7)}月` : `${+a.slice(0, 4)}年`);

export function LogView({ s, toast, open }) {
  const t = today();
  const [unit, setUnit] = useState('week');
  const [anchor, setAnchor] = useState(t);
  const all = entries(s);
  const data = buckets(all, unit, anchor);
  const list = data.flatMap((b) => b.list);
  const total = sum(list.filter(counted));
  const listened = sum(list.filter((e) => !counted(e)));
  const prev = sum(buckets(all, unit, shift(unit, anchor, -1)).flatMap((b) => b.list.filter(counted)));
  const series = seriesOf(s);
  const rows = series.map((x) => ({ ...x, min: sum(list.filter((e) => counted(e) && e.key === x.key)) })).filter((x) => x.min).sort((a, b) => b.min - a.min);
  const cert = sum(list.filter((e) => counted(e) && !isHobby(s, e.key)));
  const goal = goalOf(s);
  return html`<div>
    <div class="seg" role="group" aria-label="期間">${[['week', '週'], ['month', '月'], ['year', '年']].map(([k, l]) => html`<button key=${k} class=${unit === k ? 'on' : ''} aria-pressed=${unit === k} onClick=${() => { setUnit(k); setAnchor(t); }}>${l}</button>`)}</div>
    <section class="card">
      <div class="pnav"><button class="iconbtn flip" onClick=${() => setAnchor(shift(unit, anchor, -1))} aria-label="前へ"><${Icon} name="right" /></button>
        <div class="grow"><span class="fine">${periodLabel(unit, anchor)}</span><b class="hero-num num">${fmtMin(total)}</b>
          <span class="fine">${prev ? `ひとつ前より ${total >= prev ? '＋' : '−'}${fmtMin(Math.abs(total - prev))}` : ''}${listened ? ` ・ 聞いた ${fmtMin(listened)}(別)` : ''}</span></div>
        <button class="iconbtn" disabled=${shift(unit, anchor, 1) > t} onClick=${() => setAnchor(shift(unit, anchor, 1))} aria-label="次へ"><${Icon} name="right" /></button></div>
      <${StackChart} data=${data} series=${series} />
      ${rows.length > 0 && html`<div class="totals">${rows.map((x) => html`<div class="genre" key=${x.key}><span>${x.name}</span><${Bar} n=${x.min} d=${rows[0].min} color=${x.color} /><span class="num fine">${fmtMin(x.min)}</span></div>`)}
        <p class="fine">資格・英語 ${fmtMin(cert)} ／ 趣味の学び ${fmtMin(total - cert)}</p></div>`}
    </section>
    <section class="card"><h3><span class="dot"></span>続いた日 <small class="num">${streak(all, t)}日</small>
      <button class="link more-link" onClick=${() => open({ type: 'goal' })}>目標を変える</button></h3>
      <${Heatmap} list=${all} t=${t} goal=${goal.day} />
      <p class="fine">濃いほど長く勉強した日(いちばん濃い色は1日の目標 ${fmtMin(goal.day)} 以上)</p>
    </section>
    <${Books} s=${s} toast=${toast} />
    <section class="card"><h3><span class="dot"></span>この期間にやったこと
      <button class="link more-link" onClick=${() => open({ type: 'record' })}>足す</button></h3>
      ${list.length ? html`<${RecordList} s=${s} list=${list.slice(-60)} open=${open} withDay=${true} />` : html`<p class="empty">この期間の記録はありません。</p>`}
      ${list.length > 60 && html`<p class="fine">新しい60件を出しています。</p>`}
    </section>
  </div>`;
}
