// レポート(v7): 日・週・月・年・全部。上の3つの数字を押すと 合計 / 集中 / ながら が切り替わり、円グラフと棒グラフが変わる。
// 趣味の科目と読書は勉強の数字に入れず、下に別に出す
import React, { useState } from 'react';
import { html, today, addDays, addMonth, weekStart, dateShort, lsGet, lsSet, Fold } from './core.js';
import { Icon } from './icons.js';
import { entries, counted, heard, studied, sum, fmtMin, goalOf, buckets, within, seriesOf, colorOf, nameOf, genreOf, moved, mergeListen } from './logic.js';
import { StackChart, Donut, MODE } from './parts.js';
import { monthCompare } from './plan.js';

const Cover = ({ s, b }) => {
  const src = s.covers?.[b.id];
  return html`<span class="cover">${src ? html`<img src=${src} alt="" loading="lazy" />` : html`<${Icon} name="book" size=${18} />`}</span>`;
};

// 記録の一覧。押すと直せる。withDay のときは日ごとにまとめて、その日の合計を見出しにする
function Row({ s, e, open }) {
  const [more, setMore] = useState(false);
  const tr = e.r.track_id && s.tracks.find((x) => x.id === e.r.track_id);
  const many = e.group && e.group.length > 1;
  const log = s.logs.find((l) => l.record_id === e.r.id);
  const what = tr ? [tr.name, !many && log && moved(tr, log)].filter(Boolean).join(' ・ ') : '';
  const note = many ? '' : e.r.note || log?.note;
  const go = () => (many ? setMore(!more) : open({ type: 'record', id: e.r.id }));
  return html`<div><button class="mini" onClick=${go} aria-expanded=${many ? more : undefined}>
    <span class="swatch" style=${{ background: colorOf(s, e.key) }}></span>
    <span class="grow"><span class="ttl">${nameOf(s, e.key)}</span>
      <span class="fine"><span class=${'mtag ' + e.mode}>${MODE[e.mode]}</span>${e.hobby && html`<span class="mtag listen">趣味</span>`}${e.r.way && html`<span class="mtag way">${e.r.way}</span>`}${what || (!e.r.way ? '時間だけ' : '')}${many ? html`<span class="mtag lap">${e.group.length}回分の合計</span>` : ''}</span>
      ${note && html`<span class="fine note">「${note}」</span>`}</span>
    <span class="when num">${fmtMin(e.min)}</span></button>
    ${many && more && html`<div class="sub9">${e.group.map((x) => html`<${Row} key=${x.r.id} s=${s} e=${x} open=${open} />`)}</div>`}</div>`;
}
export function RecordList({ s, list, open, withDay }) {
  const rows = [...list].reverse();
  if (!withDay) return html`<div>${rows.map((e) => html`<${Row} key=${e.r.id} s=${s} e=${e} open=${open} />`)}</div>`;
  const days = [];
  rows.forEach((e) => { const g = days.at(-1); if (g && g.day === e.day) g.list.push(e); else days.push({ day: e.day, list: [e] }); });
  return html`<div>${days.map((g) => html`<div class="dayg" key=${g.day}><div class="dayg-h"><b>${dateShort(g.day)}</b><span class="num">${fmtMin(sum(g.list.filter(studied)))}</span></div>
    ${mergeListen(g.list).map((e) => html`<${Row} key=${e.r.id} s=${s} e=${e} open=${open} />`)}</div>`)}</div>`;
}

// 趣味・読書(勉強とは別)
function Hobby({ s, list }) {
  const subs = new Map(), books = new Map();
  list.filter((e) => e.hobby).forEach((e) => {
    if (e.book) { const b = books.get(e.book.id) || { b: e.book, min: 0 }; b.min += e.min; books.set(e.book.id, b); } else subs.set(e.key, (subs.get(e.key) || 0) + e.min);
  });
  if (!subs.size && !books.size) return null;
  const total = sum(list.filter((e) => e.hobby));
  return html`<${Fold} id="hobby7" title="趣味・読書" count=${fmtMin(total)} open=${false}>
    <p class="fine">勉強の時間には入れていません。読書は「読書記録」で測った分です(小説を除く)。</p>
    ${[...subs].map(([k, m]) => html`<div class="mini" key=${k}><span class="swatch" style=${{ background: colorOf(s, k) }}></span><span class="grow ttl">${nameOf(s, k)}</span><span class="when num">${fmtMin(m)}</span></div>`)}
    ${[...books.values()].sort((a, b) => b.min - a.min).map(({ b, min }) => html`<div class="mini" key=${b.id}><${Cover} s=${s} b=${b} /><span class="grow"><span class="ttl">${b.title}</span><span class="fine">${genreOf(b)}</span></span><span class="when num">${fmtMin(min)}</span></div>`)}
  <//>`;
}

const shift = (unit, a, n) => (unit === 'day' ? addDays(a, n) : unit === 'week' ? addDays(a, n * 7) : unit === 'month' ? `${addMonth(a.slice(0, 7), n)}-01` : `${+a.slice(0, 4) + n}-01-01`);
const mdS = (d) => `${+d.slice(5, 7)}/${+d.slice(8)}`;
const periodLabel = (unit, a, t) => {
  if (unit === 'all') return 'はじめてから今日まで';
  if (unit === 'day') return a === t ? `今日 ${dateShort(a)}` : dateShort(a);
  if (unit === 'week') return `${weekStart(a) === weekStart(t) ? '今週 ' : ''}${mdS(weekStart(a))}〜${mdS(addDays(weekStart(a), 6))}`;
  return unit === 'month' ? `${+a.slice(0, 4)}年${+a.slice(5, 7)}月` : `${+a.slice(0, 4)}年`;
};
const PREV = { day: '前の日', week: '前の週', month: '前の月', year: '前の年' };
const SLOT = ['--s1', '--s2', '--s3', '--s4', '--s5', '--s6', '--s8'];

// 円グラフの中身: 科目ごと / 教材ごと。多いときは6つまでにして残りは「ほか」
function slices(s, list, by) {
  const m = new Map();
  list.forEach((e) => {
    const k = by === 'subject' ? e.key : e.r?.track_id || `way:${e.key}:${e.r?.way || ''}`;
    m.set(k, (m.get(k) || 0) + e.min);
  });
  const rows = [...m].map(([key, min]) => {
    if (by === 'subject') return { key, min, name: nameOf(s, key), color: colorOf(s, key) };
    const tr = s.tracks.find((x) => x.id === key);
    const [, sid, way] = key.startsWith('way:') ? key.split(':') : [];
    return { key, min, name: tr?.name || (sid ? `${nameOf(s, sid)}${way ? ` ${way}` : '(教材なし)'}` : '外した教材') };
  }).sort((a, b) => b.min - a.min);
  if (by !== 'subject') rows.forEach((x, i) => { x.color = `var(${SLOT[i % SLOT.length]})`; });
  if (rows.length <= 7) return rows;
  return [...rows.slice(0, 6), { key: 'rest', name: `ほか${rows.length - 6}つ`, color: 'var(--ink3)', min: rows.slice(6).reduce((a, x) => a + x.min, 0) }];
}

// カレンダー(月): 科目の色の点と、目標に届いた日の花まる。日を押すとその日のレポートへ
function Calendar({ s, all, anchor, t, goal, onDay }) {
  const ym = anchor.slice(0, 7);
  const first = `${ym}-01`;
  const lead = (new Date(`${first}T00:00:00Z`).getUTCDay() + 6) % 7; // 月曜はじまり
  const days = [];
  for (let d = first; d.slice(0, 7) === ym; d = addDays(d, 1)) days.push(d);
  const by = new Map();
  all.filter((e) => e.day.startsWith(ym) && studied(e)).forEach((e) => { const x = by.get(e.day) || { min: 0, focus: 0, keys: new Map() }; x.min += e.min; if (counted(e)) x.focus += e.min; x.keys.set(e.key, (x.keys.get(e.key) || 0) + e.min); by.set(e.day, x); });
  return html`<div class="cal8"><div class="cal8-w">${['月', '火', '水', '木', '金', '土', '日'].map((w) => html`<span key=${w}>${w}</span>`)}</div>
    <div class="cal8-g">${Array.from({ length: lead }, (_, i) => html`<span key=${'p' + i}></span>`)}
      ${days.map((d) => {
        const x = by.get(d);
        const ok = x && x.focus >= goal.day;
        return html`<button key=${d} class=${'cal8-d' + (d === t ? ' today' : '') + (ok ? ' ok' : '') + (d > t ? ' future' : '')} disabled=${d > t} onClick=${() => onDay(d)} aria-label=${`${+d.slice(8)}日 ${x ? fmtMin(Math.round(x.min)) : '記録なし'}`}>
          <b class="num">${+d.slice(8)}</b>
          <span class="cal8-dots">${x ? [...x.keys].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([k]) => html`<i key=${k} style=${{ background: colorOf(s, k) }}></i>`) : ''}</span>
          ${x && html`<small class="num">${x.min >= 60 ? `${Math.floor(x.min / 60)}h${Math.round(x.min % 60) ? Math.round(x.min % 60) : ''}` : `${Math.round(x.min)}m`}</small>`}</button>`;
      })}</div>
    <p class="fine">花まるは、集中の時間が1日の目標(${fmtMin(goal.day)})に届いた日。</p></div>`;
}

// 1日平均・いちばんやった日
function Stats({ list, unit, anchor, t }) {
  const days = new Map();
  list.forEach((e) => days.set(e.day, (days.get(e.day) || 0) + e.min));
  if (!days.size) return null;
  const best = [...days].sort((a, b) => b[1] - a[1])[0];
  const total = [...days.values()].reduce((a, b) => a + b, 0);
  const span = unit === 'week' ? 7 : unit === 'month' ? (anchor.slice(0, 7) === t.slice(0, 7) ? +t.slice(8) : +addDays(`${addMonth(anchor.slice(0, 7), 1)}-01`, -1).slice(8)) : unit === 'year' ? Math.max(1, Math.round((Math.min(Date.parse(t), Date.parse(`${anchor.slice(0, 4)}-12-31`)) - Date.parse(`${anchor.slice(0, 4)}-01-01`)) / 864e5) + 1) : days.size;
  return html`<div class="stats8"><div><span>1日平均</span><b class="num">${fmtMin(Math.round(total / span))}</b></div>
    <div><span>やった日</span><b class="num">${days.size}<small>日</small></b></div>
    <div><span>いちばん多い日</span><b class="num">${fmtMin(Math.round(best[1]))}</b><small>${dateShort(best[0])}</small></div></div>`;
}

export function LogView({ s, open }) {
  const t = today();
  const [unit, setUnitS] = useState(() => lsGet('manabi:unit') || 'week');
  const [anchor, setAnchor] = useState(t);
  const [kind, setKind] = useState('all'); // all=合計 / focus=集中 / listen=ながら
  const [by, setBy] = useState('subject');
  const setUnit = (u) => { setUnitS(u); lsSet('manabi:unit', u); setAnchor(t); };
  const all = entries(s);
  const list = within(all, unit, anchor);
  const ok = kind === 'focus' ? counted : kind === 'listen' ? heard : studied;
  const shown = list.filter(ok);
  const total = sum(shown);
  const prev = unit === 'all' ? 0 : sum(within(all, unit, shift(unit, anchor, -1)).filter(ok));
  const rows = slices(s, shown, by);
  const goal = goalOf(s);
  const focus = sum(list.filter(counted)), ear = sum(list.filter(heard));
  const data = unit === 'day' || unit === 'all' ? null : buckets(all, unit, anchor).map((b) => ({ ...b, list: b.list.filter(ok) }));
  const cmp = unit === 'month' && kind === 'focus' ? monthCompare(s, t) : null;
  const rec = list.filter((e) => e.r && (e.hobby ? kind === 'all' : ok(e)));
  return html`<div>
    <div class="seg top-seg" role="group" aria-label="期間">${[['day', '日'], ['week', '週'], ['month', '月'], ['year', '年'], ['all', '全部']].map(([k, l]) => html`<button key=${k} class=${unit === k ? 'on' : ''} aria-pressed=${unit === k} onClick=${() => setUnit(k)}>${l}</button>`)}</div>
    <section class="card rep">
      <div class="pnav"><button class="iconbtn flip" disabled=${unit === 'all'} onClick=${() => setAnchor(shift(unit, anchor, -1))} aria-label="前へ"><${Icon} name="right" /></button>
        <b class="grow">${periodLabel(unit, anchor, t)}</b>
        <button class="iconbtn" disabled=${unit === 'all' || shift(unit, anchor, 1) > t} onClick=${() => setAnchor(shift(unit, anchor, 1))} aria-label="次へ"><${Icon} name="right" /></button></div>
      <div class="tiles" role="group" aria-label="数えるもの">${[['all', '合計', focus + ear], ['focus', '集中', focus], ['listen', 'ながら', ear]].map(([k, l, m]) => html`<button key=${k} class=${kind === k ? 'on' : ''} aria-pressed=${kind === k} onClick=${() => setKind(k)}><span>${l}</span><b class="num">${fmtMin(m)}</b></button>`)}</div>
      ${unit !== 'all' && (total > 0 || prev > 0) && html`<p class="fine center">${PREV[unit]}より <b class="num">${total >= prev ? '＋' : '−'}${fmtMin(Math.abs(total - prev))}</b></p>`}

      <div class="donut-wrap"><${Donut} rows=${rows} total=${Math.max(1, rows.reduce((a, x) => a + x.min, 0))} center=${total >= 60 ? `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}` : `${total}分`} sub=${total >= 60 ? '時間' : total ? '' : '記録なし'} />
        <div class="donut-l">${rows.map((x) => html`<div key=${x.key}><i style=${{ background: x.color }}></i><span>${x.name}</span><b class="num">${Math.round((x.min / Math.max(1, total)) * 100)}%</b><small class="num">${fmtMin(x.min)}</small></div>`)}
          ${!rows.length && html`<p class="fine">この期間の記録はまだありません。</p>`}</div></div>
      <div class="chips center-chips" role="group" aria-label="分け方">${[['subject', '科目ごと'], ['track', '教材ごと']].map(([k, l]) => html`<button key=${k} class=${'chip' + (by === k ? ' on' : '')} aria-pressed=${by === k} onClick=${() => setBy(k)}>${l}</button>`)}</div>
    </section>

    ${unit === 'month' && html`<section class="card"><h3><span class="dot"></span>カレンダー</h3><${Calendar} s=${s} all=${all} anchor=${anchor} t=${t} goal=${goal} onDay=${(d) => { setUnitS('day'); setAnchor(d); window.scrollTo(0, 0); }} /></section>`}
    ${unit !== 'day' && html`<${Stats} list=${shown} unit=${unit} anchor=${anchor} t=${t} />`}
    ${data && html`<section class="card"><h3><span class="dot"></span>${unit === 'year' ? '月ごと' : '日ごと'}</h3><${StackChart} data=${data} series=${seriesOf(s)} />
      ${unit === 'week' && html`<button class="g7-b" onClick=${() => open({ type: 'goal' })} aria-label="目標を変える"><div class="gl"><span>目標</span><span class="bar"><i style=${{ width: `${Math.min(100, (focus / goal.week) * 100)}%` }}></i></span><b class="num">${fmtMin(focus)}<small> / ${fmtMin(goal.week)}</small></b></div></button><p class="fine">目標に数えるのは「集中」だけです。</p>`}
      ${cmp?.ready && html`<p class="fine">直近30日 ${fmtMin(cmp.now)} ／ その前の30日 ${fmtMin(cmp.before)}</p>`}</section>`}

    <section class="card"><h3><span class="dot"></span>やったこと
      <button class="link more-link" onClick=${() => open({ type: 'new' })}>記録を足す</button></h3>
      ${rec.length ? html`<${RecordList} s=${s} list=${rec.slice(-60)} open=${open} withDay=${true} />` : html`<p class="empty">この期間の記録はありません。</p>`}
      ${rec.length > 60 && html`<p class="fine">新しい60件を出しています。</p>`}
    </section>
    <${Hobby} s=${s} list=${list} />
  </div>`;
}
