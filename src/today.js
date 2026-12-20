// きょう(v4: 「きょう」と「続きから」を1つに): ①いま勉強中(測っているとき) ②今日のノルマ ③集中/ながらの切り替え
// ④科目ごとの続きから ⑤教材なしで記録 ⑥今週 ⑦今日の記録 ⑧積んでおく置き場
import React, { useState } from 'react';
import { html, today, daysBetween, uuid, lsGet, lsSet, Fold } from './core.js';
import { Icon } from './icons.js';
import * as store from './store.js';
import { entries, counted, sum, fmtMin, streak, goalOf, buckets, seriesOf, isHobby, colorOf, lane, shortTitle } from './logic.js';
import { StackChart, MODE, startTrack } from './parts.js';
import { activeSubjects, stashSubjects, normaOf, estimateOf, monthCompare, hm } from './plan.js';
import { RecordList } from './log.js';
import { Material, isVideo } from './tracks.js';
import { speedOf, vidOf } from './player.js';
import { howOf, waysOf, wayToday } from './setup.js';

const nowMin = () => {
  const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Tokyo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()).split(':');
  return +h * 60 + +m;
};
const mdS = (d) => `${+d.slice(5, 7)}/${+d.slice(8)}`;
const running = (s) => s.tracks.some((x) => x.started_at) || !!store.getTimer();

// 今日のノルマ。何もしていないときは、ノルマの教材をすぐ始めるボタンも出す
function Norma({ s, t, done, goal, mode, toast, open, streakDays }) {
  const n = normaOf(s, t);
  const est = estimateOf(s.prefs?.study_busy, t, nowMin(), s.todo_due || 0);
  let head = `${fmtMin(goal.day)}の勉強`, note = '';
  if (n?.finished) { head = `${n.sub.name}の動画は全部終わり`; note = '過去問で仕上げ'; }
  else if (n?.unit === '本') { head = n.left ? `${n.sub.name} あと${n.left}本` : `${n.sub.name} 今日の分は達成`; note = `今日の分 ${n.done}/${n.per}本(試験の2週間前に見終わるペース)`; }
  else if (n?.unit === '章') { head = n.rest ? `${n.sub.name} 今週は${n.week}章` : `${n.sub.name} 全部の章が終わり`; note = n.rest ? `残り${n.rest}章` : '過去問で仕上げ'; }
  const tr = n && (s.tracks.find((x) => x.subject_id === n.sub.id && isVideo(x)) || s.tracks.find((x) => x.subject_id === n.sub.id));
  const m = tr && isVideo(tr) ? mode : 'focus';
  const p = tr && lane(tr, m);
  const quick = tr && !p.finished && !running(s);
  const label = tr && (isVideo(tr) ? `${p.n}本目から` : shortTitle(p.title) ? `${shortTitle(p.title)}から` : 'はじめから');
  return html`<section class="norma" style=${{ '--c': n ? colorOf(s, n.sub.id) : 'var(--tc)' }}>
    <span class="norma-k">今日のノルマ</span>
    <h2>${head}</h2>
    ${note && html`<p>${note}</p>`}
    ${streakDays > 0 && done === 0 && html`<p class="norma-keep">${streakDays}日つづいています。5分でも今日やれば続きます</p>`}
    <div class="norma-time"><b class="num">${fmtMin(done)}</b><span>/ 目標 ${fmtMin(goal.day)}${done >= goal.day ? ' 達成' : ''}</span></div>
    <span class="norma-bar"><i style=${{ width: Math.min(100, (done / goal.day) * 100) + '%' }}></i></span>
    ${quick && (p.url && m === 'focus' && isVideo(tr) && vidOf(p.url) && howOf(s, tr.id) === 'app'
      ? html`<button class="norma-go" onClick=${() => open({ type: 'play', id: tr.id, mode: m })}><${Icon} name="play" size=${18} /><span class="grow"><b>${tr.name}</b><small>${label} ・ ${speedOf(tr)}倍で流す</small></span><span class="go">見る</span></button>`
      : p.url
      ? html`<a class="norma-go" href=${p.url} target="_blank" rel="noopener" onClick=${() => startTrack(tr, m, toast)}><${Icon} name=${m === 'listen' ? 'ear' : 'play'} size=${18} /><span class="grow"><b>${MODE[m]}で ${tr.name}</b><small>${label}</small></span><span class="go">始める</span></a>`
      : html`<button class="norma-go" onClick=${() => { startTrack(tr, m, toast); open({ type: 'timer', key: tr.id }); }}><${Icon} name="flag" size=${18} /><span class="grow"><b>${tr.name}</b><small>${label}</small></span><span class="go">始める</span></button>`)}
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

// 科目ひとつ分: 見出し(目標日まであと何日)と教材のカード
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

function Subject({ s, sub, mode, t, toast, open, timerFor }) {
  const all = s.tracks.filter((x) => x.subject_id === sub.id);
  const list = mode === 'listen' ? all.filter(isVideo) : all;
  const left = sub.exam_date ? daysBetween(t, sub.exam_date) : null;
  if (mode === 'listen' && !list.length) return null;
  return html`<div class="subj" style=${{ '--tc': colorOf(s, sub.id), '--c': colorOf(s, sub.id) }}>
    <div class="subj-h"><span class="grow"><b>${sub.name}</b>${sub.tag && html`<small>${sub.tag}</small>`}</span>
      ${left != null && left >= 0 && html`<span class="subj-left"><span>${left ? 'あと' : ''}</span><b class="num">${left || '今日'}</b><span>${left ? '日' : ''}</span><small>${mdS(sub.exam_date)}</small></span>`}</div>
    ${mode === 'focus' && html`<${Ways} s=${s} sub=${sub} t=${t} timerFor=${timerFor} />`}
    ${list.map((tr) => html`<${Material} key=${tr.id} tr=${tr} s=${s} mode=${mode} toast=${toast} open=${open} />`)}
    ${!list.length && !waysOf(s, sub.id).length && html`<div class="mat empty-mat"><span class="grow fine">${mode === 'listen' ? 'ながらで聞ける動画はまだありません' : '続きカードも「やり方」もまだありません'}</span>
      <button class="btn small" onClick=${() => timerFor(sub)}>時間を測る</button>
      <button class="btn small" onClick=${() => open({ type: 'track' })}>カードを足す</button>
      <button class="btn small" onClick=${() => open({ type: 'subject', id: sub.id })}>やり方を決める</button></div>`}
    ${sub.id === 'music' && mode === 'focus' && html`<a class="btn wide soft" href="../hikigatari/">覚えた進行を ひきがたりで鳴らす</a>`}
  </div>`;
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
  // 目標日の近い科目から。目標日のない科目はそのあと(並び順のまま)
  const active = [...activeSubjects(s, t)].sort((a, b) => (a.exam_date && daysBetween(t, a.exam_date) >= 0 ? a.exam_date : '9') .localeCompare(b.exam_date && daysBetween(t, b.exam_date) >= 0 ? b.exam_date : '9'));
  const stash = stashSubjects(s, t);
  const [mode, setMode] = useState(() => lsGet('manabi:mode') || 'focus');
  const [pick, setPick] = useState(() => lsGet('manabi:pick') || '');
  const [wayPick, setWayPick] = useState('');
  const sub = active.find((x) => x.id === pick) || active[0];
  const chooseMode = (m) => { setMode(m); lsSet('manabi:mode', m); };
  const choose = (id) => { setPick(id); lsSet('manabi:pick', id); };
  const timerFor = (x, m = mode, way = '') => {
    if (!store.getTimer()) store.setTimer({ subject_id: x.id, at: new Date().toISOString(), mode: m, ...(way ? { way } : {}) });
    else toast({ text: 'いま測っているものを出します' });
    open({ type: 'timer', key: 'timer' });
  };
  const add = async (minutes) => {
    const way = waysOf(s, sub.id).some((w) => w.name === wayPick) ? wayPick : '';
    const r = { id: uuid(), subject_id: sub.id, kind: 'daily', day: t, minutes, mode, ...(way ? { way } : {}) };
    try {
      await store.record(r);
      toast({ text: `${sub.name}${way ? `の${way}` : ''}に${minutes}分(${MODE[mode]})を記録しました`, undo: () => store.record({ ...r, deleted: true }).catch((err) => toast({ text: err.message })) });
    } catch (err) { toast({ text: err.message }); }
  };
  return html`<div>
    <${Norma} s=${s} t=${t} done=${done} goal=${goal} mode=${mode} toast=${toast} open=${open} streakDays=${run} />
    ${listened > 0 && html`<p class="listen-note"><${Icon} name="ear" size=${14} />今日 ながらで聞いた ${fmtMin(listened)}(勉強時間には入れない)</p>`}

    <div class=${'modebar ' + mode} role="group" aria-label="見方">
      ${[['focus', '集中して', 'play', '勉強時間に入る'], ['listen', 'ながらで', 'ear', '聞いた時間(別に数える)']].map(([k, l, ic, d]) => html`<button key=${k} class=${mode === k ? 'on' : ''} aria-pressed=${mode === k} onClick=${() => chooseMode(k)}>
        <${Icon} name=${ic} size=${17} /><span><b>${l}</b><small>${d}</small></span></button>`)}
    </div>

    <h2 class="h-sec">続きから<small>${mode === 'listen' ? 'ながら聞きの続き(動画だけ)' : '集中して進める続き'}</small></h2>
    ${active.map((x) => html`<${Subject} key=${x.id} s=${s} sub=${x} mode=${mode} t=${t} toast=${toast} open=${open} timerFor=${timerFor} />`)}
    ${!active.length && html`<p class="empty">${s.loading ? '読み込み中…' : 'まだ科目がありません。右上の設定から足せます。'}</p>`}
    ${mode === 'listen' && html`<p class="fine center">参考書・問題集・サイトは「集中して」に出ます。</p>`}

    ${sub && html`<${Fold} id="free-today" title="教材なしで記録" open=${false}>
      <div class="chips wrap" role="group" aria-label="科目">${active.map((x) => html`<button key=${x.id} class=${'chip' + (x.id === sub.id ? ' on' : '')} style=${{ '--tc': colorOf(s, x.id) }} aria-pressed=${x.id === sub.id} onClick=${() => choose(x.id)}>${x.name}</button>`)}</div>
      ${waysOf(s, sub.id).length > 0 && html`<div class="chips wrap" role="group" aria-label="やり方">
        <button class=${'chip' + (!wayPick ? ' on' : '')} aria-pressed=${!wayPick} onClick=${() => setWayPick('')}>やり方なし</button>
        ${waysOf(s, sub.id).map((w) => html`<button key=${w.name} class=${'chip' + (wayPick === w.name ? ' on' : '')} aria-pressed=${wayPick === w.name} onClick=${() => setWayPick(w.name)}>${w.name}</button>`)}</div>`}
      <div class="chips wrap">
        <button class="chip" onClick=${() => timerFor(sub, mode, waysOf(s, sub.id).some((w) => w.name === wayPick) ? wayPick : '')}><${Icon} name="flag" size=${14} />${MODE[mode]}で測る</button>
        ${[15, 30, 60].map((m) => html`<button key=${m} class="chip" onClick=${() => add(m)}>＋${fmtMin(m)}やった</button>`)}
        <button class="chip" onClick=${() => open({ type: 'record', subject_id: sub.id })}>日付・分を入れる</button></div>
      <p class="fine">いま「${MODE[mode]}」で記録します(上の切り替えと同じ)。</p>
    <//>`}

    <section class="card"><h3><span class="dot"></span>今週</h3>
      <div class="week-g"><${Gauge} done=${weekMin} goal=${goal.week} />
        <div class="grow"><b class="hero-num num">${fmtMin(weekMin)}</b><span class="fine">目標 ${fmtMin(goal.week)}${weekMin >= goal.week ? ' 達成' : ` ・ あと ${fmtMin(goal.week - weekMin)}`}</span>
          <span class="fine">${run}日つづけて</span></div></div>
      <div class="vs">${cmp.ready
        ? html`<span>1か月前の自分より</span><b class=${'num ' + (cmp.now >= cmp.before ? 'up' : 'down')}>${cmp.now >= cmp.before ? '＋' : '−'}${fmtMin(Math.abs(cmp.now - cmp.before))}</b><span class="fine">直近30日 ${fmtMin(cmp.now)} ／ その前の30日 ${fmtMin(cmp.before)}</span>`
        : html`<span class="fine">1か月前の自分との比較は、${cmp.from ? `${mdS(cmp.from)}から` : '記録がたまると'}出ます(直近30日 ${fmtMin(cmp.now)})</span>`}</div>
      <${StackChart} data=${week} series=${seriesOf(s)} height=${90} />
      ${hobby > 0 && html`<p class="fine">うち趣味の学び(音楽理論・本など) ${fmtMin(hobby)}</p>`}
    </section>

    <section class="card"><h3><span class="dot"></span>今日の記録<small class="num">${fmtMin(done)}</small>
      <button class="link more-link" onClick=${() => { location.hash = '#/log'; }}>これまで</button></h3>
      ${day.length ? html`<${RecordList} s=${s} list=${day} open=${open} />` : html`<p class="empty">まだありません。上の「続きから」で始められます。</p>`}
    </section>

    ${stash.length > 0 && html`<${Fold} id="stash-today" title="積んでおく置き場" count=${stash.length} open=${false}>
      ${stash.map((x) => html`<button class="mini" key=${x.id} onClick=${() => open({ type: 'subject', id: x.id })}><span class="swatch" style=${{ background: colorOf(s, x.id) }}></span>
        <span class="grow"><span class="ttl">${x.name}</span><span class="fine">${x.start_date ? `${mdS(x.start_date)}から` : 'いつか'}${x.exam_date ? ` ・ 目標 ${mdS(x.exam_date)}` : ''}${s.tracks.some((y) => y.subject_id === x.id) ? ` ・ 教材${s.tracks.filter((y) => y.subject_id === x.id).length}つ` : ''}</span></span></button>`)}
      <p class="fine">始める日が来るか、呼び名から「候補・積み・次の」を外すと「続きから」に出ます。</p>
    <//>`}

    <button class="btn wide" onClick=${() => open({ type: 'track' })}><${Icon} name="plus" size=${16} />続きカード(教材)を足す</button>
    <p class="fine">次に見る画面のスクショを Muse か Claude に送っても進みます(聞き流しのときは「ながら」と添えてください)。</p>
  </div>`;
}
