// きょう(v11): 「次の1つ」を特大の番号で出し、ほかの教材は下に1行ずつ。押すと上に入れ替わる。
//  ①今日の時間(1行) ②科目 ③次の1つ(集中 / ながら の場所は別) ④ほかの教材 ⑤今日の記録
import React, { useState } from 'react';
import { html, today, dateJa, daysBetween, lsGet, lsSet, lsJson } from './core.js';
import { Icon } from './icons.js';
import * as store from './store.js';
import { entries, counted, heard, sum, fmtMin, streak, goalOf, colorOf, lane, shortTitle, mmss, byRecent, subjectUsed, isHobby, sectionOf, labelOf, mergeListen, lapsDone } from './logic.js';
import { activeSubjects, normaOf, bookPlace } from './plan.js';
import { RecordList } from './log.js';
import { PlayLink, Thumb, isVideo, progressOf, KIND, placeText } from './tracks.js';
import { Code } from './items.js';
import { waysOf, wayToday } from './setup.js';
import { bookOf } from './book.js';

// 今日の時間(読書記録の通帳と同じ形のカード)
function DayLine({ s, all, t, open }) {
  const goal = goalOf(s).day;
  const day = sum(all.filter((e) => e.day === t && counted(e)));
  const ear = sum(all.filter((e) => e.day === t && heard(e)));
  const run = streak(all, t);
  return html`<button class="bank" onClick=${() => open({ type: 'goal' })} aria-label="今日の目標を変える">
    <span class="bank-k"><span>今日の勉強</span><span class="num">目標 ${fmtMin(goal)}</span></span>
    <b class="bank-n num">${fmtMin(day)}</b>
    <span class="bank-bar"><i style=${{ width: `${Math.min(100, (day / Math.max(1, goal)) * 100)}%` }}></i></span>
    <span class="bank-s num">${[day >= goal ? '目標達成' : `あと${fmtMin(goal - day)}`, ear ? `ながら ${fmtMin(ear)}` : '', run > 1 ? `${run}日つづけて` : ''].filter(Boolean).join(' ・ ')}</span></button>`;
}

// 残り日数。決めていなければ、ここから決められる
export function Left({ sub, t, open }) {
  const left = sub.exam_date ? daysBetween(t, sub.exam_date) : null;
  const go = () => open({ type: 'exam', id: sub.id });
  if (left == null || left < 0) return html`<button class="left9 none" onClick=${go}>${left == null ? '目標日を決める' : '目標日を決め直す'}</button>`;
  return html`<button class="left9" onClick=${go} aria-label=${`目標日まであと${left}日。押すと変えられます`}>${left ? html`<span>あと</span><b class="num">${left}</b><span>日</span>` : html`<b>今日</b>`}</button>`;
}

// 次の1つ
function Next({ s, sub, tr, mode, setMode, t, toast, open }) {
  const video = isVideo(tr);
  const m = video ? mode : 'focus';
  const p = lane(tr, m);
  const c = { '--c': colorOf(s, sub.id) };
  const detail = html`<a class="next-name" href=${`#/shelf/${encodeURIComponent(tr.id)}`}><span>${tr.name}</span><${Icon} name="right" size=${14} /></a>`;
  const record = html`<button class="btn" onClick=${() => open({ type: 'move', id: tr.id, mode: m })}>記録する</button>`;
  if (!video) {
    const meta = bookOf(s, tr.id);
    const { chapter, page } = bookPlace(tr);
    const ch = chapter && s.subjects.find((x) => x.id === tr.subject_id)?.chapters?.[chapter - 1]?.name;
    const pr = progressOf(s, tr);
    return html`<section class="next" style=${c}>${detail}
      <div class="next-b"><div class="grow">
        <p class="next-k">次はここから</p>
        <b class="code big num">${page ? html`<span class="sm">p.</span>${page}` : html`<span class="word">${tr.next_title ? shortTitle(tr.next_title) : 'はじめから'}</span>`}</b>
        ${(ch || meta?.pages) && html`<p class="next-m num">${[ch, meta?.pages ? `全${meta.pages}ページ` : ''].filter(Boolean).join(' ・ ')}</p>`}</div>
        <${Thumb} s=${s} tr=${tr} /></div>
      ${pr && html`<span class="bar"><i style=${{ width: `${(pr.done / pr.total) * 100}%` }}></i></span>`}
      <div class="next-go"><${PlayLink} s=${s} tr=${tr} mode="focus" toast=${toast} open=${open} cls="btn primary">${p.url ? '開いて時間を測る' : '時間を測って始める'}<//>${record}</div>
    </section>`;
  }
  const total = tr.items.length;
  const n = p.finished ? total : p.n || 1;
  const sec = sectionOf(s, tr, n);
  const nm = normaOf(s, t);
  const norma = m === 'focus' && nm?.unit === '本' && nm.sub.id === sub.id && nm.left ? `今日はあと${nm.left}本` : '';
  const where = [sec ? `${sec.chapter || sec.letter} ${sec.at}/${sec.of}` : '', `全体 ${n}/${total}本目`, p.lap > 1 || lapsDone(tr, m).length ? `${p.lap}周目` : ''].filter(Boolean).join(' ・ ');
  return html`<section class="next" style=${c}>${detail}
    <div class="lanes" role="group" aria-label="見方">${[['focus', '集中'], ['listen', 'ながら']].map(([k, l]) => { const q = lane(tr, k); return html`<button key=${k} class=${m === k ? 'on' : ''} aria-pressed=${m === k} onClick=${() => setMode(k)}><span>${l}</span><b class="num">${q.finished ? '完走' : labelOf(tr, q.n || 1).text}</b></button>`; })}</div>
    <div class="next-b"><div class="grow">
      <p class="next-k">${p.finished ? '全部見終わりました' : m === 'listen' ? '次に聞く動画' : '次に見る動画'}${norma && !p.finished ? html`<mark>${norma}</mark>` : ''}</p>
      ${p.finished ? html`<b class="code big"><span class="word">${p.lap}周目 完走</span></b>` : html`<${Code} tr=${tr} n=${n} big=${true} />`}</div>
      <${Thumb} s=${s} tr=${tr} mode=${m} /></div>
    ${!p.finished && html`<p class="next-t">${shortTitle(p.title)}</p>`}
    <p class="next-m num">${where}${p.t ? html` ・ <b>${mmss(p.t)}から</b>` : ''}</p>
    <div class="next-go">${p.finished
      ? html`<button class="btn primary" onClick=${() => store.newLap(tr.id, m).then((r) => toast({ text: `${r.lap}周目の${labelOf(tr, 1).text}からです` })).catch((err) => toast({ text: err.message }))}>${p.lap + 1}周目を始める</button>`
      : html`<${PlayLink} s=${s} tr=${tr} mode=${m} toast=${toast} open=${open} cls="btn primary">${labelOf(tr, n).text}を${p.t ? `${mmss(p.t)}から` : ''}${m === 'listen' ? '聞く' : '見る'}<//>`}${record}</div>
    <button class="link next-l" onClick=${() => open({ type: 'items', id: tr.id, mode: m })}>ほかの動画を選ぶ</button>
  </section>`;
}

// 参考書・問題でやるか、動画を見るか。先にこれを選ぶ
const WAYKIND = [['book', 'book', '参考書・問題'], ['video', 'play', '動画']];
const kindOf = (tr) => (tr.kind === 'video' ? 'video' : 'book');

// 科目の「やり方」(動画・単語・文法など)。押すとそのやり方で時間を測る
function Ways({ s, sub, t, timerFor }) {
  const ways = waysOf(s, sub.id);
  return html`<div class="ways">
    ${ways.map((w) => {
      const d = wayToday(s, sub.id, w.name, t);
      return html`<button key=${w.name} class=${w.min && d >= w.min ? 'ok' : ''} onClick=${() => timerFor(sub, w.name)}><b>${w.name}</b><small class="num">${w.min ? `${d}/${w.min}分` : d ? `${d}分` : '測る'}</small></button>`;
    })}
    <button onClick=${() => timerFor(sub)}><b>${ways.length ? 'そのほか' : '教材なしで時間を測る'}</b>${ways.length ? html`<small>測る</small>` : html`<${Icon} name="right" size=${16} />`}</button></div>`;
}

export function TodayView({ s, toast, open }) {
  const t = today();
  const all = entries(s);
  // 最近やった科目が左(趣味は右)。まだやっていない科目は目標日の近い順
  const active = [...activeSubjects(s, t)].map((x) => [x, subjectUsed(s, x)])
    .sort((a, b) => isHobby(s, a[0].id) - isHobby(s, b[0].id) || b[1].localeCompare(a[1]) || (a[0].exam_date || '9').localeCompare(b[0].exam_date || '9')).map((x) => x[0]);
  const [pick, setPick] = useState(() => lsGet('manabi:sub'));
  const [chosen, setChosen] = useState(''); // 下の一覧から上に出した教材
  const [mode, setModeS] = useState(() => lsGet('manabi:mode') || 'focus');
  const setMode = (m) => { setModeS(m); lsSet('manabi:mode', m); };
  const cur = active.find((x) => x.id === pick) || active[0];
  const choose = (id) => { setPick(id); setChosen(''); lsSet('manabi:sub', id); };
  const timerFor = (x, way = '') => {
    if (!store.getTimer()) store.setTimer({ subject_id: x.id, at: new Date().toISOString(), mode: 'focus', ...(way ? { way } : {}) });
    else toast({ text: 'いま測っているものを出します' });
    open({ type: 'timer', key: 'timer' });
  };
  const [kinds, setKinds] = useState(() => lsJson('manabi:kind', {}));
  const every = cur ? byRecent(s, s.tracks.filter((x) => x.subject_id === cur.id && !x.started_at)) : [];
  const has = new Set(every.map(kindOf));
  const kind = cur && has.has(kinds[cur.id]) ? kinds[cur.id] : every[0] ? kindOf(every[0]) : 'book';
  const setKind = (k) => { const next = { ...kinds, [cur.id]: k }; setKinds(next); setChosen(''); lsSet('manabi:kind', JSON.stringify(next)); };
  const mats = every.filter((x) => kindOf(x) === kind);
  const main = mats.find((x) => x.id === chosen) || mats[0];
  const rest = mats.filter((x) => x !== main);
  const day = all.filter((e) => e.day === t && e.r);
  return html`<div class="today">
    <${DayLine} s=${s} all=${all} t=${t} open=${open} />
    ${active.length > 1 && html`<div class="subs" role="tablist" aria-label="科目">${active.map((x) => html`<button key=${x.id} role="tab" aria-selected=${x.id === cur.id} class=${x.id === cur.id ? 'on' : ''} onClick=${() => choose(x.id)}>${x.name}</button>`)}</div>`}
    ${cur && html`<div class="sub-h"><h2><a href=${`#/progress/${encodeURIComponent(cur.id)}`}>${active.length > 1 && cur.exam_date ? html`<small>目標日</small> ${dateJa(cur.exam_date)}` : cur.name}</a></h2>${(cur.exam_date || !isHobby(s, cur.id)) && html`<${Left} sub=${cur} t=${t} open=${open} />`}</div>`}
    ${has.size > 1 && html`<div class="kinds" role="group" aria-label="何でやる">${WAYKIND.map(([k, ic, l]) => html`<button key=${k} class=${kind === k ? 'on' : ''} aria-pressed=${kind === k} onClick=${() => setKind(k)}><${Icon} name=${ic} size=${20} /><span>${l}</span></button>`)}</div>`}
    ${main && html`<${Next} key=${main.id} s=${s} sub=${cur} tr=${main} mode=${mode} setMode=${setMode} t=${t} toast=${toast} open=${open} />`}
    ${cur && !main && !s.tracks.some((x) => x.subject_id === cur.id) && html`<div class="blank"><p>まだ教材がありません。</p><a class="btn primary wide" href=${`#/add?s=${encodeURIComponent(cur.id)}`}>教材を登録する</a></div>`}
    ${cur && html`<section class="sec">${rest.length > 0 && html`<h3>ほかの教材</h3>`}
      ${rest.map((tr) => html`<button class="mat" key=${tr.id} onClick=${() => { setChosen(tr.id); window.scrollTo({ top: 0, behavior: 'smooth' }); }}>
        <b class="mat-p num">${placeText(tr, mode)}</b><span class="grow"><span class="mat-n">${tr.name}</span><small>${KIND[tr.kind] || '教材'}</small></span><${Icon} name="right" size=${16} /></button>`)}
      <${Ways} s=${s} sub=${cur} t=${t} timerFor=${timerFor} /></section>`}
    ${cur?.id === 'music' && html`<a class="link" href="../hikigatari/">覚えた進行を ひきがたりで鳴らす</a>`}
    ${!active.length && html`<div class="blank"><p>${s.loading ? '読み込み中…' : '勉強する科目がまだありません。'}</p>${!s.loading && html`<a class="btn primary wide" href="#/progress">資格・科目を選ぶ</a>`}</div>`}
    ${day.length > 0 && html`<section class="sec"><h3>今日の記録</h3><${RecordList} s=${s} list=${mergeListen(day)} open=${open} /></section>`}
  </div>`;
}
