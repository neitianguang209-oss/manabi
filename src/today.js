// きょう: 今日の勉強時間・今週・試験まで・いまから勉強・今日の記録
import React, { useState } from 'react';
import { html, today, daysBetween, uuid, lsGet, lsSet } from './core.js';
import { Icon } from './icons.js';
import * as store from './store.js';
import { entries, counted, sum, fmtMin, streak, goalOf, buckets, seriesOf, isHobby, colorOf, nameOf } from './logic.js';
import { StackChart, Countdown, MaterialButton, MODE } from './parts.js';
import { RecordList } from './log.js';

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
  const [pick, setPick] = useState(() => lsGet('manabi:pick') || '');
  const [mode, setMode] = useState(() => lsGet('manabi:mode') || 'focus');
  const sub = s.subjects.find((x) => x.id === pick) || s.subjects[0];
  const tracks = sub ? s.tracks.filter((x) => x.subject_id === sub.id) : [];
  const exams = s.subjects.filter((x) => x.exam_date && daysBetween(t, x.exam_date) >= 0);
  const choose = (id) => { setPick(id); lsSet('manabi:pick', id); };
  const chooseMode = (m) => { setMode(m); lsSet('manabi:mode', m); };
  const startTimer = () => {
    if (store.getTimer()) { toast({ text: 'いま測っているものを先に終わらせてください' }); return; }
    store.setTimer({ subject_id: sub.id, at: new Date().toISOString(), mode });
  };
  const add = async (minutes) => {
    const r = { id: uuid(), subject_id: sub.id, kind: 'daily', day: t, minutes, mode };
    try {
      await store.record(r);
      toast({ text: `${sub.name}に${minutes}分(${MODE[mode]})を記録しました`, undo: () => store.record({ ...r, deleted: true }).catch((err) => toast({ text: err.message })) });
    } catch (err) { toast({ text: err.message }); }
  };
  return html`<div>
    <section class="card mhero">
      <div class="hero-row">
        <div class="grow"><span class="fine">今日の勉強</span>
          <b class="hero-num num">${fmtMin(done)}</b>
          <span class="fine">目標 ${fmtMin(goal.day)}${done >= goal.day ? ' 達成 🎉' : ` ・ あと ${fmtMin(goal.day - done)}`}</span></div>
        <div class="pie" style=${{ '--p': Math.min(100, (done / goal.day) * 100) + '%' }} role="img" aria-label="今日の目標の達成率"><span class="num">${Math.min(999, Math.round((done / goal.day) * 100))}<small>%</small></span></div>
      </div>
      <div class="hero-sub">
        <span><b class="num">${run}</b>日つづけて</span>
        <span>今週 <b class="num">${fmtMin(weekMin)}</b> / ${fmtMin(goal.week)}</span>
        ${listened > 0 && html`<span class="listen-note"><${Icon} name="ear" size=${14} />聞いた ${fmtMin(listened)}(時間に入れない)</span>`}
      </div>
    </section>

    ${exams.length > 0 && html`<div class="exams">${exams.map((x) => html`<div class="exam" key=${x.id} style=${{ '--c': colorOf(s, x.id) }}>
      <span class="name">${x.name}</span><${Countdown} sub=${x} t=${t} daysBetween=${daysBetween} /></div>`)}</div>`}

    ${sub && html`<section class="card chooser">
      <h2>いまから勉強</h2>
      <div class="chips wrap" role="group" aria-label="科目">${s.subjects.map((x) => html`<button key=${x.id} class=${'chip' + (x.id === sub.id ? ' on' : '')} aria-pressed=${x.id === sub.id} onClick=${() => choose(x.id)}>${x.name}</button>`)}</div>
      <div class="seg" role="group" aria-label="見方">${[['focus', '集中して'], ['listen', 'ながらで']].map(([k, l]) => html`<button key=${k} class=${mode === k ? 'on' : ''} aria-pressed=${mode === k} onClick=${() => chooseMode(k)}>${l}</button>`)}</div>
      ${mode === 'listen' && html`<p class="fine">ながらの分は「聞いた時間」に入り、勉強時間や習得には数えません。</p>`}
      <div class="how">${tracks.map((tr) => html`<${MaterialButton} key=${tr.id} tr=${tr} mode=${mode} toast=${toast} open=${open} />`)}
        <button class="howbtn" onClick=${startTimer}><${Icon} name="flag" size=${18} /><span class="grow"><b>時間を測る</b><span class="fine">教材を決めずに</span></span></button></div>
      <div class="chips wrap">${[15, 30, 60].map((m) => html`<button key=${m} class="chip" onClick=${() => add(m)}>＋${fmtMin(m)}やった</button>`)}
        <button class="chip" onClick=${() => open({ type: 'record', subject_id: sub.id })}>日付・分を入れる</button></div>
    </section>`}

    <section class="card"><h3><span class="dot"></span>今週</h3>
      <${StackChart} data=${week} series=${seriesOf(s)} height=${100} />
      ${hobby > 0 && html`<p class="fine">うち趣味の学び(音楽理論・本など) ${fmtMin(hobby)}</p>`}
    </section>

    <section class="card"><h3><span class="dot"></span>今日の記録</h3>
      ${day.length ? html`<${RecordList} s=${s} list=${day} open=${open} />` : html`<p class="empty">まだありません。上の「いまから勉強」から始められます。</p>`}
    </section>
  </div>`;
}
