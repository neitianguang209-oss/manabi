// きょう(v7): ①いま勉強中(main.js) ②集中/ながらの切り替えと「続きを流す」 ③今日のノルマ ④科目(最近やった順・押すと開く) ⑤今日の記録
import React, { useState } from 'react';
import { html, today, daysBetween, lsGet, lsSet, Fold } from './core.js';
import { Icon } from './icons.js';
import * as store from './store.js';
import { entries, counted, heard, studied, sum, fmtMin, streak, goalOf, within, colorOf, lane, shortTitle, mmss, byRecent, subjectUsed, isHobby } from './logic.js';
import { activeSubjects, normaOf, estimateOf } from './plan.js';
import { RecordList } from './log.js';
import { Material, PlayLink, Thumb, isVideo, progressOf, usedLabel } from './tracks.js';
import { vidOf } from './player.js';
import { waysOf, wayToday } from './setup.js';

const nowMin = () => {
  const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()).split(':');
  return +h * 60 + +m;
};
const running = (s) => s.tracks.some((x) => x.started_at) || !!store.getTimer();

// いちばん上の「続きを流す」。最後に流した動画が出る。下の小さい動画を押すと入れ替わる
function Hero({ s, list, mode, toast, open }) {
  const [pick, setPick] = useState('');
  const tr = list.find((x) => x.id === pick) || list[0];
  if (!tr) {
    return html`<section class="hero7 none"><p>ここに、流す動画の続きが出ます</p>
      <button class="btn primary" onClick=${() => open({ type: 'track' })}><${Icon} name="plus" size=${16} />動画を足す</button></section>`;
  }
  const p = lane(tr, mode);
  const it = tr.items[Math.min(tr.items.length, p.n || 1) - 1];
  const sub = s.subjects.find((x) => x.id === tr.subject_id);
  return html`<section class="hero7" style=${{ '--c': colorOf(s, tr.subject_id) }}>
    ${p.finished
      ? html`<div class="h7-v end"><img src=${`https://i.ytimg.com/vi/${vidOf(it?.url)}/mqdefault.jpg`} alt="" /><span>全部おわりました</span></div>`
      : html`<${PlayLink} s=${s} tr=${tr} mode=${mode} toast=${toast} open=${open} cls="h7-v" label=${`${tr.name}の続きを流す`}>
        <img src=${`https://i.ytimg.com/vi/${vidOf(it?.url)}/mqdefault.jpg`} alt="" /><i class="h7-play"><${Icon} name="play" size=${30} /></i>
        ${it?.d ? html`<em class="num">${p.t ? `${mmss(p.t)} / ` : ''}${mmss(it.d)}</em>` : ''}<//>`}
    <div class="h7-t"><span class="h7-k">${sub?.name} ・ ${tr.name}</span>
      <b><span class="num">${p.finished ? tr.items.length : p.n}<small>/${tr.items.length}本目</small></span> ${shortTitle(it?.title)}</b></div>
    <div class="btnrow">
      ${p.finished ? html`<button class="btn primary" onClick=${() => open({ type: 'item', id: tr.id, n: 1, mode })}>もう一度 最初から</button>`
        : html`<${PlayLink} s=${s} tr=${tr} mode=${mode} toast=${toast} open=${open} cls="btn primary"><${Icon} name=${mode === 'listen' ? 'ear' : 'play'} size=${17} />${mode === 'listen' ? '続きを聞く' : '続きを見る'}<//>`}
      <button class="btn" onClick=${() => open({ type: 'move', id: tr.id, mode })}>まとめて記録</button></div>
    ${list.length > 1 && html`<div class="h7-list">${list.filter((x) => x.id !== tr.id).map((x) => html`<button key=${x.id} onClick=${() => setPick(x.id)}><${Thumb} s=${s} tr=${x} mode=${mode} /><span>${x.name}</span></button>`)}</div>`}
  </section>`;
}

// 今日のノルマと目標(細い帯)
function Norma({ s, t, all, goal, open }) {
  const n = normaOf(s, t);
  const day = sum(all.filter((e) => e.day === t && counted(e)));
  const ear = sum(all.filter((e) => e.day === t && heard(e)));
  const week = sum(within(all, 'week', t).filter(counted));
  const run = streak(all, t);
  const est = estimateOf(s.prefs?.study_busy, t, nowMin(), s.todo_due || 0);
  let head = '';
  if (n?.finished) head = `${n.sub.name}の動画は全部おわり。過去問で仕上げ`;
  else if (n?.unit === '本') head = n.left ? `今日は ${n.sub.name} をあと${n.left}本` : `${n.sub.name} 今日の${n.per}本は達成`;
  else if (n?.unit === '章') head = n.rest ? `${n.sub.name} 今週は${n.week}章` : `${n.sub.name} 全部の章がおわり`;
  const bar = (label, v, g) => html`<div class="gl"><span>${label}</span><span class="bar"><i style=${{ width: `${Math.min(100, (v / g) * 100)}%` }}></i></span><b class="num">${fmtMin(v)}<small> / ${fmtMin(g)}</small></b></div>`;
  return html`<section class="card goal7">
    ${head && html`<p class="g7-h" style=${{ '--c': colorOf(s, n.sub.id) }}>${head}</p>`}
    <button class="g7-b" onClick=${() => open({ type: 'goal' })} aria-label="目標を変える">${bar('今日', day, goal.day)}${bar('今週', week, goal.week)}</button>
    <p class="fine">${[ear ? `今日のながら ${fmtMin(ear)}` : '', run > 0 ? `${run}日つづけて` : '', est ? `空き ${est.min ? `約${fmtMin(est.min)}` : 'ほぼなし'}` : ''].filter(Boolean).join(' ・ ')}</p>
  </section>`;
}

// 科目の「やり方」(動画・単語・文法など)。押すとそのやり方で時間を測り始める。今日の分と目安も出す
function Ways({ s, sub, t, timerFor }) {
  const ways = waysOf(s, sub.id);
  if (!ways.length) return null;
  return html`<div class="ways" role="group" aria-label="やり方">
    ${ways.map((w) => {
      const d = wayToday(s, sub.id, w.name, t);
      const pct = w.min ? Math.min(100, (d / w.min) * 100) : d ? 100 : 0;
      return html`<button key=${w.name} class=${'way' + (w.min && d >= w.min ? ' ok' : '')} style=${{ '--p': pct + '%' }} onClick=${() => timerFor(sub, 'focus', w.name)}>
        <b>${w.name}</b><small class="num">${w.min ? `${d}/${w.min}分` : d ? `${d}分` : '測る'}</small></button>`;
    })}</div>`;
}

// 科目ひとつ: 1行にたたんでおき、押すと教材が出る。教材も最近使った順で、いちばん上だけ開いておく
function Subject({ s, sub, mode, t, toast, open, timerFor, opened, onToggle }) {
  const [mat, setMat] = useState(null);
  const all = byRecent(s, s.tracks.filter((x) => x.subject_id === sub.id));
  const list = mode === 'listen' ? byRecent(s, all.filter(isVideo), mode) : all;
  const cur = mat ?? list[0]?.id;
  const left = sub.exam_date ? daysBetween(t, sub.exam_date) : null;
  const main = all.map((tr) => progressOf(s, tr)).find(Boolean);
  const used = usedLabel(s, subjectUsed(s, sub));
  const color = colorOf(s, sub.id);
  return html`<section class=${'sub7' + (opened ? ' open' : '')} style=${{ '--tc': color, '--c': color }}>
    <button class="sub7-h" aria-expanded=${opened} onClick=${onToggle}>
      <span class="grow"><b>${sub.name}</b><span class="fine">${[used && `最後は${used}`, main && `${Math.round((main.done / main.total) * 100)}%`].filter(Boolean).join(' ・ ') || 'まだ記録なし'}</span></span>
      ${left != null && left >= 0 && html`<span class="sub7-d">${left ? html`あと<b class="num">${left}</b>日` : html`<b>今日</b>`}</span>`}<span class="chev" aria-hidden="true"></span></button>
    ${opened && html`<div class="sub7-b">
      ${mode === 'focus' && html`<${Ways} s=${s} sub=${sub} t=${t} timerFor=${timerFor} />`}
      ${list.map((tr) => html`<${Material} key=${tr.id} tr=${tr} s=${s} mode=${mode} toast=${toast} open=${open} opened=${tr.id === cur} onToggle=${() => setMat(tr.id === cur ? '' : tr.id)} />`)}
      ${!list.length && html`<p class="empty">${mode === 'listen' ? 'ながらで聞く動画がまだありません。' : '教材がまだありません。'}<br />YouTube の URL を貼ると、動画でも再生リストでも入ります。</p>`}
      <div class="btnrow sub7-f"><button class="btn small" onClick=${() => open({ type: 'track', subject_id: sub.id })}><${Icon} name="plus" size=${14} />教材・動画を足す</button>
        <button class="btn small" onClick=${() => timerFor(sub)}><${Icon} name="clock" size=${14} />時間だけ測る</button></div>
      ${sub.id === 'music' && html`<a class="link center-link" href="../hikigatari/">覚えた進行を ひきがたりで鳴らす</a>`}
    </div>`}
  </section>`;
}

export function TodayView({ s, toast, open }) {
  const t = today();
  const all = entries(s);
  const [mode, setMode] = useState(() => lsGet('manabi:mode') || 'focus');
  const [openSub, setOpenSub] = useState(null);
  // 最近やった科目が上(趣味は勉強の下)。まだやっていない科目は目標日の近い順
  const active = [...activeSubjects(s, t)].map((x) => [x, subjectUsed(s, x)])
    .sort((a, b) => isHobby(s, a[0].id) - isHobby(s, b[0].id) || b[1].localeCompare(a[1]) || (a[0].exam_date || '9').localeCompare(b[0].exam_date || '9')).map((x) => x[0]);
  const ids = new Set(active.map((x) => x.id));
  const videos = byRecent(s, s.tracks.filter((x) => isVideo(x) && ids.has(x.subject_id)), mode);
  const curSub = openSub ?? active[0]?.id;
  const chooseMode = (m) => { setMode(m); lsSet('manabi:mode', m); };
  const timerFor = (x, m = mode, way = '') => {
    if (!store.getTimer()) store.setTimer({ subject_id: x.id, at: new Date().toISOString(), mode: m, ...(way ? { way } : {}) });
    else toast({ text: 'いま測っているものを出します' });
    open({ type: 'timer', key: 'timer' });
  };
  const day = all.filter((e) => e.day === t && !e.book);
  return html`<div>
    <div class="modebar7" role="group" aria-label="見方">
      ${[['focus', '集中して', 'play'], ['listen', 'ながらで', 'ear']].map(([k, l, ic]) => html`<button key=${k} class=${mode === k ? 'on' : ''} aria-pressed=${mode === k} onClick=${() => chooseMode(k)}><${Icon} name=${ic} size=${17} />${l}</button>`)}
    </div>
    ${!running(s) && (videos.length > 0 || !s.loading) && html`<${Hero} key=${mode} s=${s} list=${videos} mode=${mode} toast=${toast} open=${open} />`}
    <${Norma} s=${s} t=${t} all=${all} goal=${goalOf(s)} open=${open} />

    <h2 class="h-sec">科目<small>最近やった順。押すと開きます</small></h2>
    <div class="subs7">${active.map((x) => html`<${Subject} key=${x.id + mode} s=${s} sub=${x} mode=${mode} t=${t} toast=${toast} open=${open} timerFor=${timerFor} opened=${x.id === curSub} onToggle=${() => setOpenSub(x.id === curSub ? '' : x.id)} />`)}</div>
    ${!active.length && html`<p class="empty">${s.loading ? '読み込み中…' : '下の「資格」から、勉強する科目を選べます。'}</p>`}

    <${Fold} id="today-rec7" title="今日の記録" count=${day.length ? fmtMin(sum(day.filter(studied))) : ''} open=${true}>
      ${day.length ? html`<${RecordList} s=${s} list=${day} open=${open} />` : html`<p class="empty">まだありません。下の「＋」からまとめて記録できます。</p>`}
    <//>
  </div>`;
}
