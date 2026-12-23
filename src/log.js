// ふりかえり(v13): まとめ / カレンダー / 記録 / 設定。読書記録のふりかえりと同じ作り。
// まとめの上の3つの数字を押すと 合計 / 集中 / ながら が切り替わり、円グラフと棒グラフが変わる。
// 趣味の科目と読書は勉強の数字に入れず、下に別に出す
import React, { useState } from 'react';
import { html, today, addDays, addMonth, weekStart, dateShort, lsGet, lsSet, Fold } from './core.js';
import { Icon } from './icons.js';
import { entries, rowsOf, recTime, counted, heard, sum, fmtMin, goalOf, buckets, within, seriesOf, colorOf, nameOf, genreOf, moved, mergeListen, streak, about, timeText, KIND_LABEL, kindOfEntry } from './logic.js';
import { StackChart, Donut, MODE } from './parts.js';
import { monthCompare } from './plan.js';
import { thumbSrc } from './tracks.js';
import { Settings } from './settings.js';

const Cover = ({ s, b }) => {
  const src = s.covers?.[b.id];
  return html`<span class="cover">${src ? html`<img src=${src} alt="" loading="lazy" />` : html`<${Icon} name="book" size=${18} />`}</span>`;
};

// 記録の一覧。押すと直せる。withDay のときは日ごとにまとめて、その日の合計を見出しにする
function Row({ s, e, open }) {
  const [more, setMore] = useState(false);
  const tr = e.r.track_id && s.tracks.find((x) => x.id === e.r.track_id);
  const many = e.group && e.group.length > 1;
  const log = e.log || s.logs.find((l) => l.record_id === e.r.id);
  const what = tr ? [tr.name, !many && log && moved(tr, log)].filter(Boolean).join(' ・ ') : '';
  const note = many ? '' : e.r.note || log?.note;
  const go = () => (many ? setMore(!more) : open({ type: 'fix', id: e.r.id, log_id: log?.id }));
  return html`<div><button class="mini" onClick=${go} aria-expanded=${many ? more : undefined}>
    <span class="swatch" style=${{ background: colorOf(s, e.key) }}></span>
    <span class="grow"><span class="ttl">${nameOf(s, e.key)}</span>
      <span class="fine">${tr && html`<span class="mtag kind">${KIND_LABEL[kindOfEntry(s, e)].split('・')[0]}</span>`}<span class=${'mtag ' + e.mode}>${MODE[e.mode]}</span>${e.hobby && html`<span class="mtag">趣味</span>`}${e.r.way && html`<span class="mtag way">${e.r.way}</span>`}${what || (!e.r.way ? '時間だけ' : '')}${many ? html`<span class="mtag lap">${e.group.length}回分の合計</span>` : ''}</span>
      ${note && html`<span class="fine note">「${note}」</span>`}</span>
    <span class="when num">${!e.min ? html`<small>時間なし</small>` : e.mode === 'listen' ? about(e.min) : recTime(e.r)}</span></button>
    ${many && more && html`<div class="sub9">${e.group.map((x) => html`<${Row} key=${x.r.id} s=${s} e=${x} open=${open} />`)}</div>`}</div>`;
}
export function RecordList({ s, list, open, withDay }) {
  const rows = [...list].reverse();
  if (!withDay) return html`<div>${rows.map((e) => html`<${Row} key=${e.r.id} s=${s} e=${e} open=${open} />`)}</div>`;
  const days = [];
  rows.forEach((e) => { const g = days.at(-1); if (g && g.day === e.day) g.list.push(e); else days.push({ day: e.day, list: [e] }); });
  return html`<div>${days.map((g) => html`<div class="dayg" key=${g.day}><div class="dayg-h"><b>${dateShort(g.day)}</b><span class="num">${timeText(g.list)}</span></div>
    <div class="card list">${mergeListen(g.list).map((e) => html`<${Row} key=${e.r.id} s=${s} e=${e} open=${open} />`)}</div></div>`)}</div>`;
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
    const k = by === 'subject' ? e.key : by === 'kind' ? `${kindOfEntry(s, e)}:${e.key}` : e.r?.track_id || `way:${e.key}:${e.r?.way || ''}`;
    m.set(k, (m.get(k) || 0) + e.min);
  });
  const rows = [...m].map(([key, min]) => {
    if (by === 'subject') return { key, min, name: nameOf(s, key), color: colorOf(s, key) };
    if (by === 'kind') { // 同じ科目は同じ色。動画はうすく、教材なしはもっとうすく
      const [k, ...x] = key.split(':'), sid = x.join(':');
      return { key, min, name: `${nameOf(s, sid)} ${KIND_LABEL[k]}`, color: k === 'book' ? colorOf(s, sid) : `color-mix(in srgb, ${colorOf(s, sid)} ${k === 'video' ? 58 : 28}%, var(--surface))` };
    }
    const tr = s.tracks.find((x) => x.id === key);
    const [, sid, way] = key.startsWith('way:') ? key.split(':') : [];
    return { key, min, name: tr?.name || (sid ? `${nameOf(s, sid)}${way ? ` ${way}` : '(教材なし)'}` : '外した教材') };
  }).sort((a, b) => b.min - a.min);
  if (by === 'track') rows.forEach((x, i) => { x.color = `var(${SLOT[i % SLOT.length]})`; });
  if (rows.length <= 7) return rows;
  return [...rows.slice(0, 6), { key: 'rest', name: `ほか${rows.length - 6}つ`, color: 'var(--ink3)', min: rows.slice(6).reduce((a, x) => a + x.min, 0) }];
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

// 目標: 外の輪=今週、内の輪=今日(読書記録の「今月の目標」と同じ形)。数えるのは集中だけ
function Goal({ s, all, t, open }) {
  const g = goalOf(s), mine = all.filter(counted);
  const day = sum(mine.filter((e) => e.day === t)), week = sum(within(mine, 'week', t));
  const left = Math.max(0, g.week - week);
  const ring = (r, v, c) => { const len = 2 * Math.PI * r; return html`<circle cx="60" cy="60" r=${r} fill="none" stroke=${c} stroke-opacity=".18" stroke-width="12" /><circle cx="60" cy="60" r=${r} fill="none" stroke=${c} stroke-width="12" stroke-linecap="round" stroke-dasharray=${`${v ? len * Math.min(1, v) : 0} ${len * 2}`} opacity=${v ? 1 : 0} transform="rotate(-90 60 60)" />`; };
  const line = (c, k, v, goal) => html`<div class="goal-line"><i style=${{ background: c }}></i><span>${k}</span><em>${v >= goal ? '達成！' : `あと${fmtMin(goal - v)}`}</em><b class="num">${fmtMin(v)}<small> / ${fmtMin(goal)}</small></b></div>`;
  return html`<${Tint} title="今週の目標" c="#E5A052" right=${html`<button class="link" onClick=${() => open({ type: 'goal' })}>目標を変える</button>`}>
    <div class="goal-card"><div class="goal-box"><svg viewBox="0 0 120 120" aria-hidden="true">${ring(50, week / g.week, '#E5A052')}${ring(35, day / g.day, '#66BA84')}</svg><div class="goal-c">${left ? html`<small>あと</small><b class="num">${left >= 60 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : left}</b><small>${left >= 60 ? '時間' : '分'}</small>` : html`<b>達成</b>`}</div></div>
      <div class="grow">${line('#E5A052', '今週', week, g.week)}${line('#66BA84', '今日', day, g.day)}<p class="fine">数えるのは「集中」だけです</p></div></div><//>`;
}
const Tint = ({ title, c, right, children }) => html`<section class="sumsec" style=${{ '--c': c }}><div class="sum-h"><h3>${title}</h3>${right}</div><div class="card tint">${children}</div></section>`;

// つづけた日数(集中した日)
function Streak({ all, t }) {
  const days = [...new Set(all.filter(counted).map((e) => e.day))].sort();
  let best = 0, n = 0;
  days.forEach((d, i) => { n = i && addDays(days[i - 1], 1) === d ? n + 1 : 1; best = Math.max(best, n); });
  return html`<${Tint} title="つづけた日数" c="#66BA84"><div class="streak">${[['いま', streak(all, t)], ['いちばん長く', best], ['勉強した日', days.length]].map(([k, v]) => html`<div key=${k}><b class="num">${v}<small>日</small></b><span>${k}</span></div>`)}</div><//>`;
}

/* ---- まとめ ---- */
function Summary({ s, open }) {
  const t = today();
  const [unit, setUnitS] = useState(() => lsGet('manabi:unit') || 'week');
  const [anchor, setAnchor] = useState(t);
  const [kind, setKind] = useState('focus'); // focus=勉強時間(集中) / video=そのうち動画 / book=そのうち参考書・問題 / listen=ながら(目安)
  const [by, setBy] = useState('kind');
  const setUnit = (u) => { setUnitS(u); lsSet('manabi:unit', u); setAnchor(t); };
  const all = entries(s);
  const list = within(all, unit, anchor);
  const OK = { focus: counted, video: (e) => counted(e) && kindOfEntry(s, e) === 'video', book: (e) => counted(e) && kindOfEntry(s, e) === 'book', listen: heard };
  const hearing = kind === 'listen', ft = hearing ? about : fmtMin;
  const ok = OK[kind];
  const shown = list.filter(ok);
  const total = sum(shown);
  const before = unit === 'all' ? [] : within(all, unit, shift(unit, anchor, -1));
  const rows = slices(s, shown, by);
  const data = unit === 'day' || unit === 'all' ? null : buckets(all, unit, anchor).map((b) => ({ ...b, list: b.list.filter(ok) }));
  const cmp = unit === 'month' && kind === 'focus' ? monthCompare(s, t) : null;
  const days = new Set(list.filter(counted).map((e) => e.day)).size;
  const top = slices(s, list.filter(counted), 'kind')[0];
  const all3 = sum(list.filter(counted)), ear = sum(list.filter(heard));
  const now = anchor === t && unit !== 'all';
  const word = !all3 ? (ear ? `ながらで${about(ear)}聞きました。` : 'この期間の記録はまだありません。') : unit === 'day' ? `${fmtMin(all3)}勉強しました。いちばんは${top.name}です。` : `${days}日で${fmtMin(all3)}勉強しました。いちばんは${top.name}の${fmtMin(top.min)}です。`;
  return html`<div class="sum">
    <div class="pills" role="group" aria-label="期間">${[['day', '日'], ['week', '週'], ['month', '月'], ['year', '年'], ['all', '全体']].map(([k, l]) => html`<button key=${k} class=${unit === k ? 'on' : ''} aria-pressed=${unit === k} onClick=${() => setUnit(k)}>${l}</button>`)}</div>
    <div class="pnav"><button class="iconbtn flip" disabled=${unit === 'all'} onClick=${() => setAnchor(shift(unit, anchor, -1))} aria-label="前へ"><${Icon} name="right" /></button>
      <b class="grow">${periodLabel(unit, anchor, t)}</b>
      <button class="iconbtn" disabled=${unit === 'all' || shift(unit, anchor, 1) > t} onClick=${() => setAnchor(shift(unit, anchor, 1))} aria-label="次へ"><${Icon} name="right" /></button></div>
    <div class="ctiles" role="group" aria-label="数えるもの">${[['focus', '勉強時間', '#66BA84'], ['book', '参考書・問題', '#E5A052'], ['video', '動画', '#D9798B'], ['listen', 'ながら(目安)', '#6296BF']].map(([k, l, c]) => { const m = sum(list.filter(OK[k])), d = m - sum(before.filter(OK[k])); return html`<button key=${k} style=${{ '--c': c }} class=${kind === k ? 'on' : ''} aria-pressed=${kind === k} onClick=${() => setKind(k)}><span>${l}</span><b class="num">${k === 'listen' && m ? html`<small>約</small>` : ''}${big(m)}</b><small class="num">${unit === 'all' ? '' : d ? `${PREV[unit]}より${d > 0 ? '＋' : '−'}${fmtMin(Math.abs(d))}` : `${PREV[unit]}と同じ`}</small></button>`; })}</div>
    <p class="wordcard">${word}</p>
    ${(now || unit === 'all') && html`<${Goal} s=${s} all=${all} t=${t} open=${open} />`}
    <${Tint} title=${kind === 'focus' ? '何をやったか' : `何をやったか(${{ video: '動画', book: '参考書・問題', listen: 'ながら' }[kind]})`} c="#6296BF">
      <div class="donut-wrap"><${Donut} rows=${rows} total=${Math.max(1, rows.reduce((a, x) => a + x.min, 0))} center=${total >= 60 ? `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}` : `${total}分`} sub=${total >= 60 ? '時間' : total ? '' : '記録なし'} />
        <div class="donut-l">${rows.map((x) => html`<div key=${x.key}><i style=${{ background: x.color }}></i><span>${x.name}</span><b class="num">${Math.round((x.min / Math.max(1, total)) * 100)}%</b><small class="num">${ft(x.min)}</small></div>`)}
          ${!rows.length && html`<p class="fine">この期間の記録はまだありません。</p>`}</div></div>
      <div class="chips center-chips" role="group" aria-label="分け方">${[['kind', '動画と参考書'], ['subject', '科目ごと'], ['track', '教材ごと']].map(([k, l]) => html`<button key=${k} class=${'chip' + (by === k ? ' on' : '')} aria-pressed=${by === k} onClick=${() => setBy(k)}>${l}</button>`)}</div><//>
    ${data && html`<${Tint} title=${unit === 'year' ? '月ごと' : '日ごと'} c="#AC8BCF"><${StackChart} data=${data} series=${seriesOf(s)} />
      ${unit !== 'day' && html`<${Stats} list=${shown} unit=${unit} anchor=${anchor} t=${t} />`}
      ${cmp?.ready && html`<p class="fine">直近30日 ${fmtMin(cmp.now)} ／ その前の30日 ${fmtMin(cmp.before)}</p>`}<//>`}
    ${(now || unit === 'all') && html`<${Streak} all=${all} t=${t} />`}
    <${Hobby} s=${s} list=${list} />
  </div>`;
}
const big = (m) => (m >= 60 ? html`${Math.floor(m / 60)}<small>時間</small>${m % 60 ? html`${m % 60}<small>分</small>` : ''}` : html`${m}<small>分</small>`);

/* ---- カレンダー: その日に使った教材の絵の山(読書記録と同じ) ---- */
function Pile({ s, list }) {
  const m = new Map();
  list.forEach((e) => { const k = e.r?.track_id || `s:${e.key}`; const x = m.get(k) || { e, min: 0 }; x.min += e.min; m.set(k, x); });
  const rows = [...m.values()].sort((a, b) => b.min - a.min).slice(0, 4);
  return html`<span class="cal-pile">${rows.map(({ e }, i) => {
    const tr = e.r?.track_id && s.tracks.find((x) => x.id === e.r.track_id), src = tr && thumbSrc(s, tr);
    return html`<i key=${i} class=${'d' + i} style=${{ zIndex: 9 - i, backgroundColor: colorOf(s, e.key), ...(src ? { backgroundImage: `url("${src}")` } : {}) }}>${src ? '' : nameOf(s, e.key).slice(0, 1)}</i>`;
  })}</span>`;
}
function CalendarTab({ s, open }) {
  const t = today();
  const [ym, setYm] = useState(t.slice(0, 7));
  const [pick, setPick] = useState(t);
  const goal = goalOf(s).day;
  const all = entries(s), rows = rowsOf(s);
  const lead = new Date(`${ym}-01T00:00:00Z`).getUTCDay(); // 日曜はじまり
  const days = [];
  for (let d = `${ym}-01`; d.slice(0, 7) === ym; d = addDays(d, 1)) days.push(d);
  const of = (d) => all.filter((e) => e.day === d && e.r);
  const move = (n) => { const x = addMonth(ym, n); setYm(x); setPick(x === t.slice(0, 7) ? t : ''); };
  const monthly = timeText(all.filter((e) => e.day.startsWith(ym)));
  const list = pick ? rows.filter((e) => e.day === pick) : [];
  return html`<div>
    <div class="pnav"><button class="iconbtn flip" onClick=${() => move(-1)} aria-label="前の月"><${Icon} name="right" /></button><b class="grow">${+ym.slice(0, 4)}年${+ym.slice(5)}月<small class="num">${monthly}</small></b><button class="iconbtn" disabled=${addMonth(ym, 1) > t.slice(0, 7)} onClick=${() => move(1)} aria-label="次の月"><${Icon} name="right" /></button></div>
    <div class="cal2"><div class="cal-dow">${[...'日月火水木金土'].map((w) => html`<div key=${w}>${w}</div>`)}</div>
      <div class="cal-grid">${Array.from({ length: lead }, (_, i) => html`<span class="cal-cell" key=${'p' + i}></span>`)}
        ${days.map((d) => { const l = of(d), m = sum(l.filter(counted)), ear = sum(l.filter(heard)), ok = m >= goal; return html`<button key=${d} class=${'cal-cell' + (d === t ? ' today' : '') + (d === pick ? ' pick' : '')} disabled=${d > t} onClick=${() => setPick(d)} aria-label=${`${+d.slice(8)}日 ${m || ear ? timeText(l) : '記録なし'}${ok ? ' 目標達成' : ''}`}>
          <span class="n num">${+d.slice(8)}</span>${l.length > 0 && html`<${Pile} s=${s} list=${l} />`}${m > 0 && html`<small class=${'num' + (ok ? ' ok' : '')}>${m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}` : `${m}分`}</small>`}${!m && ear > 0 && html`<small>ながら</small>`}</button>`; })}</div></div>
    <p class="fine">緑の時間は、集中が1日の目標(${fmtMin(goal)})に届いた日です。</p>
    ${pick && html`<section class="sec"><h3>${dateShort(pick)}${list.length ? html`<small class="num">${timeText(list)}</small>` : ''}</h3>
      ${list.length ? html`<div class="card list"><${RecordList} s=${s} list=${mergeListen(list)} open=${open} /></div>` : html`<p class="empty">この日の記録はありません。</p>`}
      <button class="btn wide" onClick=${() => open({ type: 'new', day: pick })}><${Icon} name="pen" size=${18} />この日の記録をする</button></section>`}
  </div>`;
}

/* ---- やったことの一覧 ---- */
function ListTab({ s, open }) {
  const [n, setN] = useState(60);
  const rec = rowsOf(s);
  return html`<div>${rec.length ? html`<${RecordList} s=${s} list=${rec.slice(-n)} open=${open} withDay=${true} />` : html`<div class="blank card"><p>記録はまだありません。</p></div>`}
    ${rec.length > n && html`<button class="btn wide" onClick=${() => setN(n + 60)}>もっと前を見る</button>`}</div>`;
}

const LTABS = [['', 'まとめ'], ['cal', 'カレンダー'], ['list', '記録'], ['set', '設定']];
export function LogView({ s, open, toast }) {
  const h = location.hash.split('/');
  const sub = h[1] === 'settings' ? 'set' : LTABS.some((x) => x[0] === h[2]) ? h[2] : '';
  return html`<div class="logview"><nav class="rec-tabs" aria-label="ふりかえり">${LTABS.map(([k, l]) => html`<a key=${k} href=${`#/log${k ? `/${k}` : ''}`} class=${sub === k ? 'on' : ''} aria-current=${sub === k ? 'page' : null}>${l}</a>`)}</nav>
    ${sub === 'cal' ? html`<${CalendarTab} s=${s} open=${open} />` : sub === 'list' ? html`<${ListTab} s=${s} open=${open} />` : sub === 'set' ? html`<${Settings} s=${s} open=${open} toast=${toast} />` : html`<${Summary} s=${s} open=${open} />`}</div>`;
}
