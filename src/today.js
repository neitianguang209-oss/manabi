// きょう: ①今日のノルマ ②続きから ③今週のゲージ ④カウントダウン。下に英語・今日の記録・積んでおく置き場
import React, { useState } from 'react';
import { html, today, daysBetween, uuid, lsGet, lsSet, Fold } from './core.js';
import { Icon } from './icons.js';
import * as store from './store.js';
import { entries, counted, sum, fmtMin, streak, goalOf, buckets, seriesOf, isHobby, colorOf } from './logic.js';
import { StackChart, MaterialButton, MODE, startTrack } from './parts.js';
import { activeSubjects, stashSubjects, normaOf, estimateOf, monthCompare, hm, bookPlace, WORDS } from './plan.js';
import { RecordList } from './log.js';

const nowMin = () => {
  const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()).split(':');
  return +h * 60 + +m;
};
const mdS = (d) => `${+d.slice(5, 7)}/${+d.slice(8)}`;

function Norma({ s, t, done, goal }) {
  const n = normaOf(s, t);
  const est = estimateOf(s.prefs?.study_busy, t, nowMin(), s.todo_due || 0);
  let head = `${fmtMin(goal.day)}の勉強`, note = '';
  if (n?.finished) { head = `${n.sub.name}の動画は全部終わり`; note = '過去問で仕上げ'; }
  else if (n?.unit === '本') { head = n.left ? `${n.sub.name} あと${n.left}本` : `${n.sub.name} 今日の分は達成 🎉`; note = `今日の分 ${n.done}/${n.per}本(試験の2週間前に見終わるペース)`; }
  else if (n?.unit === '章') { head = n.rest ? `${n.sub.name} 今週は${n.week}章` : `${n.sub.name} 全部の章が終わり`; note = n.rest ? `残り${n.rest}章` : '過去問で仕上げ'; }
  return html`<section class="norma" style=${{ '--c': n ? colorOf(s, n.sub.id) : 'var(--tc)' }}>
    <span class="norma-k">今日のノルマ</span>
    <h2>${head}</h2>
    ${note && html`<p>${note}</p>`}
    <div class="norma-time"><b class="num">${fmtMin(done)}</b><span>/ 目標 ${fmtMin(goal.day)}${done >= goal.day ? ' 達成 🎉' : ''}</span></div>
    <span class="norma-bar"><i style=${{ width: Math.min(100, (done / goal.day) * 100) + '%' }}></i></span>
    ${est && html`<p class="norma-est">予定から見て、このあと使えそうなのは<b class="num"> ${est.min ? fmtMin(est.min) : 'ほとんどなし'}</b>
      <span>${est.list.length ? est.list.slice(0, 3).map(([a, b, c]) => `${c} ${hm(a)}〜${hm(b)}`).join(' ・ ') : 'このあと予定なし'}</span></p>`}
  </section>`;
}

function Gauge({ done, goal }) {
  const r = 52, c = 2 * Math.PI * r, p = Math.min(1, done / goal);
  return html`<svg class="gauge" viewBox="0 0 128 128" role="img" aria-label=${`今週の目標の${Math.round((done / goal) * 100)}%`}>
    <circle cx="64" cy="64" r=${r} fill="none" stroke="var(--bg2)" stroke-width="14" />
    ${p > 0 && html`<circle cx="64" cy="64" r=${r} fill="none" stroke="var(--tc)" stroke-width="14" stroke-linecap="round" stroke-dasharray=${`${c * p} ${c}`} transform="rotate(-90 64 64)" />`}
    <text x="64" y="64" text-anchor="middle" dominant-baseline="central">${Math.round((done / goal) * 100)}%</text></svg>`;
}

function English({ s, week, toast, open }) {
  const tr = s.tracks.find((x) => x.id === 'toeic-kinfure');
  if (!tr) return null;
  const min = sum(week.flatMap((b) => b.list.filter((e) => counted(e) && e.key === tr.subject_id)));
  const words = WORDS[tr.id];
  const done = Math.min(words, Math.max(0, (bookPlace(tr).page || 1) - 1));
  return html`<section class="card" style=${{ '--tc': colorOf(s, tr.subject_id) }}>
    <h3><span class="dot"></span>英語：金のフレーズ</h3>
    <div class="eng"><div><span>進み具合</span><b class="num">${done}<small>/${words}語</small></b></div><div><span>今週の英語</span><b class="num">${fmtMin(min)}</b></div></div>
    <span class="bar thick" style=${{ '--c': colorOf(s, tr.subject_id) }}><i style=${{ width: `${(done / words) * 100}%` }}></i></span>
    <div class="btnrow">
      <button class="btn small primary" onClick=${() => { if (!tr.started_at) startTrack(tr, 'focus', toast); open({ type: 'timer', key: tr.id }); }}>時間を測る</button>
      <button class="btn small" onClick=${() => open({ type: 'move', id: tr.id, mode: 'focus' })}>ここまで覚えた</button>
    </div>
  </section>`;
}

export function TodayView({ s, toast, open }) {
  const t = today();
  const all = entries(s);
  const day = all.filter((e) => e.day === t);
  const done = sum(day.filter(counted));
  const listened = sum(day.filter((e) => !counted(e)));
  const goal = goalOf(s);
  const week = buckets(all, 'week', t);
  const weekMin = sum(week.flatMap((b) => b.list.filter(counted)));
  const hobby = sum(week.flatMap((b) => b.list.filter((e) => counted(e) && isHobby(s, e.key))));
  const run = streak(all, t);
  const cmp = monthCompare(s, t);
  const active = activeSubjects(s, t);
  const stash = stashSubjects(s, t);
  const [pick, setPick] = useState(() => lsGet('manabi:pick') || '');
  const [mode, setMode] = useState(() => lsGet('manabi:mode') || 'focus');
  const sub = active.find((x) => x.id === pick) || active[0];
  const tracks = sub ? s.tracks.filter((x) => x.subject_id === sub.id) : [];
  const exams = active.filter((x) => x.exam_date && daysBetween(t, x.exam_date) >= 0).sort((a, b) => a.exam_date.localeCompare(b.exam_date));
  const choose = (id) => { setPick(id); lsSet('manabi:pick', id); };
  const chooseMode = (m) => { setMode(m); lsSet('manabi:mode', m); };
  const startTimer = () => {
    if (!store.getTimer()) store.setTimer({ subject_id: sub.id, at: new Date().toISOString(), mode });
    else toast({ text: 'いま測っているものを出します' });
    open({ type: 'timer', key: 'timer' });
  };
  const add = async (minutes) => {
    const r = { id: uuid(), subject_id: sub.id, kind: 'daily', day: t, minutes, mode };
    try {
      await store.record(r);
      toast({ text: `${sub.name}に${minutes}分(${MODE[mode]})を記録しました`, undo: () => store.record({ ...r, deleted: true }).catch((err) => toast({ text: err.message })) });
    } catch (err) { toast({ text: err.message }); }
  };
  return html`<div>
    <${Norma} s=${s} t=${t} done=${done} goal=${goal} />
    ${listened > 0 && html`<p class="listen-note"><${Icon} name="ear" size=${14} />今日 聞いた ${fmtMin(listened)}(勉強時間には入れない)</p>`}

    ${sub && html`<section class="card chooser" style=${{ '--tc': colorOf(s, sub.id) }}>
      <h3><span class="dot"></span>続きから</h3>
      <div class="chips wrap" role="group" aria-label="科目">${active.map((x) => html`<button key=${x.id} class=${'chip' + (x.id === sub.id ? ' on' : '')} style=${{ '--tc': colorOf(s, x.id) }} aria-pressed=${x.id === sub.id} onClick=${() => choose(x.id)}>${x.name}</button>`)}</div>
      <div class="seg" role="group" aria-label="見方">${[['focus', '集中して'], ['listen', 'ながらで']].map(([k, l]) => html`<button key=${k} class=${mode === k ? 'on' : ''} aria-pressed=${mode === k} onClick=${() => chooseMode(k)}>${l}</button>`)}</div>
      ${mode === 'listen' && html`<p class="fine">ながらの分は「聞いた時間」に入り、勉強時間や習得には数えません。</p>`}
      <div class="how">${tracks.map((tr) => html`<${MaterialButton} key=${tr.id} tr=${tr} mode=${mode} toast=${toast} open=${open} />`)}
        <button class="howbtn" onClick=${startTimer}><${Icon} name="flag" size=${18} /><span class="grow"><b>時間を測る</b><span class="fine">教材を決めずに</span></span></button></div>
      <div class="chips wrap">${[15, 30, 60].map((m) => html`<button key=${m} class="chip" onClick=${() => add(m)}>＋${fmtMin(m)}やった</button>`)}
        <button class="chip" onClick=${() => open({ type: 'record', subject_id: sub.id })}>日付・分を入れる</button></div>
    </section>`}

    <section class="card"><h3><span class="dot"></span>今週の目標</h3>
      <div class="week-g"><${Gauge} done=${weekMin} goal=${goal.week} />
        <div class="grow"><b class="hero-num num">${fmtMin(weekMin)}</b><span class="fine">目標 ${fmtMin(goal.week)}${weekMin >= goal.week ? ' 達成 🎉' : ` ・ あと ${fmtMin(goal.week - weekMin)}`}</span>
          <span class="fine">${run}日つづけて</span></div></div>
      <div class="vs">${cmp.ready
        ? html`<span>1か月前の自分より</span><b class=${'num ' + (cmp.now >= cmp.before ? 'up' : 'down')}>${cmp.now >= cmp.before ? '＋' : '−'}${fmtMin(Math.abs(cmp.now - cmp.before))}</b><span class="fine">直近30日 ${fmtMin(cmp.now)} ／ その前の30日 ${fmtMin(cmp.before)}</span>`
        : html`<span class="fine">1か月前の自分との比較は、${cmp.from ? `${mdS(cmp.from)}から` : '記録がたまると'}出ます(直近30日 ${fmtMin(cmp.now)})</span>`}</div>
      <${StackChart} data=${week} series=${seriesOf(s)} height=${90} />
      ${hobby > 0 && html`<p class="fine">うち趣味の学び(音楽理論・本など) ${fmtMin(hobby)}</p>`}
    </section>

    ${exams.length > 0 && html`<div class="exams">${exams.map((x) => { const left = daysBetween(t, x.exam_date); return html`<div class="exam" key=${x.id} style=${{ '--c': colorOf(s, x.id) }}>
      <span class="name">${x.name}まで</span><b class="num">${left || '今日'}<small>${left ? '日' : ''}</small></b><span class="date">${mdS(x.exam_date)} 受検</span></div>`; })}</div>`}

    <${English} s=${s} week=${week} toast=${toast} open=${open} />

    <section class="card"><h3><span class="dot"></span>今日の記録</h3>
      ${day.length ? html`<${RecordList} s=${s} list=${day} open=${open} />` : html`<p class="empty">まだありません。上の「続きから」で始められます。</p>`}
    </section>

    ${stash.length > 0 && html`<${Fold} id="stash-today" title="積んでおく置き場" count=${stash.length} open=${false}>
      ${stash.map((x) => html`<button class="mini" key=${x.id} onClick=${() => open({ type: 'subject', id: x.id })}><span class="swatch" style=${{ background: colorOf(s, x.id) }}></span>
        <span class="grow"><span class="ttl">${x.name}</span><span class="fine">${x.start_date ? `${mdS(x.start_date)}から` : 'いつか'}${x.exam_date ? ` ・ 目標 ${mdS(x.exam_date)}` : ''}</span></span></button>`)}
    <//>`}
  </div>`;
}
