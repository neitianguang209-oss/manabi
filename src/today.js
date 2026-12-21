// きょう(v8): ①いま勉強中(main.js) ②今日・今週・累計 ③科目のタブ(押すだけで切り替え。スクロールしない)
//  ④選んだ科目の教材カード(動画は「F17 相続 17/22本目」のように今どこかを大きく、参考書は表紙とページ) ⑤今日の記録
import React, { useState } from 'react';
import { html, today, daysBetween, lsGet, lsSet, Fold } from './core.js';
import { Icon } from './icons.js';
import * as store from './store.js';
import { entries, counted, heard, studied, sum, fmtMin, streak, goalOf, within, colorOf, lane, shortTitle, mmss, byRecent, subjectUsed, isHobby, sectionOf, lastUsed, lapsDone } from './logic.js';
import { activeSubjects, normaOf, bookPlace } from './plan.js';
import { RecordList } from './log.js';
import { PlayLink, Thumb, isVideo, progressOf, usedLabel, KIND } from './tracks.js';
import { vidOf } from './player.js';
import { waysOf, wayToday } from './setup.js';
import { bookOf } from './book.js';

const running = (s) => s.tracks.some((x) => x.started_at) || !!store.getTimer();
const hm = (m) => (m >= 60 ? html`${Math.floor(m / 60)}<small>時間</small>${m % 60 ? html`${m % 60}<small>分</small>` : ''}` : html`${m}<small>分</small>`);

// いちばん上の数字(スタディプラス風): 今日 / 今週 / 累計 と つづけた日数
function Summary({ s, all, t, open }) {
  const goal = goalOf(s);
  const day = sum(all.filter((e) => e.day === t && counted(e)));
  const ear = sum(all.filter((e) => e.day === t && heard(e)));
  const week = sum(within(all, 'week', t).filter(counted));
  const total = sum(all.filter(studied));
  const run = streak(all, t);
  const pct = Math.min(1, day / Math.max(1, goal.day));
  const r = 22, len = 2 * Math.PI * r;
  return html`<button class="sum8" onClick=${() => open({ type: 'goal' })} aria-label="今日の目標を変える">
    <span class="sum8-ring"><svg viewBox="0 0 52 52" aria-hidden="true"><circle cx="26" cy="26" r=${r} class="bg" /><circle cx="26" cy="26" r=${r} class="fg" stroke-dasharray=${`${len * pct} ${len}`} transform="rotate(-90 26 26)" /></svg>
      <b class="num">${Math.round(pct * 100)}<small>%</small></b></span>
    <span class="sum8-k"><span>今日</span><b class="num">${hm(day)}</b><small>目標 ${fmtMin(goal.day)}${ear ? ` ・ ながら ${fmtMin(ear)}` : ''}</small></span>
    <span class="sum8-k"><span>今週</span><b class="num">${hm(week)}</b><small>/ ${fmtMin(goal.week)}</small></span>
    <span class="sum8-k"><span>累計</span><b class="num">${Math.floor(total / 60)}<small>時間</small></b><small>${run > 0 ? html`<span class="fire"><${Icon} name="fire" size=${12} />${run}日つづけて</span>` : '今日から'}</small></span>
  </button>`;
}

// 科目のタブ。最近やった科目が左。押すとその科目だけが下に出る
function SubjectTabs({ s, all, list, cur, onPick, t }) {
  return html`<div class="tabs8" role="tablist" aria-label="科目">${list.map((x) => {
    const left = x.exam_date ? daysBetween(t, x.exam_date) : null;
    const m = sum(all.filter((e) => e.day === t && e.key === x.id && counted(e)));
    return html`<button key=${x.id} role="tab" aria-selected=${x.id === cur} class=${'tab8' + (x.id === cur ? ' on' : '')} style=${{ '--c': colorOf(s, x.id) }} onClick=${() => onPick(x.id)}>
      <b>${x.name}</b><small class="num">${m ? `今日 ${fmtMin(m)}` : left != null && left >= 0 ? `あと${left}日` : isHobby(s, x.id) ? '趣味' : '\u00a0'}</small></button>`;
  })}</div>`;
}

// 科目の「やり方」(動画・単語・文法など)。押すとそのやり方で時間を測る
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

// 進み具合の細い帯
function Bar({ s, tr }) {
  const p = progressOf(s, tr);
  if (!p) return null;
  const pct = Math.round((p.done / p.total) * 100);
  const w = (n) => `${(n / p.total) * 100}%`;
  return html`<div class="bar8"><span class="bar multi" style=${{ '--c': colorOf(s, tr.subject_id) }}>
    ${p.c ? html`<i class="m" style=${{ width: w(p.c.mastered) }}></i><i class="s" style=${{ width: w(p.c.seen) }}></i><i class="h" style=${{ width: w(p.c.heard) }}></i>` : html`<i class="s" style=${{ width: w(p.done) }}></i>`}</span>
    <small class="num">${pct}%</small></div>`;
}

// 動画の教材。big のときはサムネイルを大きく(いちばん最近の1つ)
function VideoCard({ s, tr, mode, toast, open, big }) {
  const p = lane(tr, mode);
  const n = p.finished ? tr.items.length : p.n || 1;
  const it = tr.items[n - 1];
  const sec = sectionOf(s, tr, n);
  const used = usedLabel(s, lastUsed(s, tr, mode) || lastUsed(s, tr));
  const run = !!tr.started_at;
  const img = html`<img src=${`https://i.ytimg.com/vi/${vidOf(it?.url)}/mqdefault.jpg`} alt="" loading="lazy" />`;
  return html`<article class=${'vc8' + (big ? ' big' : '') + (run ? ' running' : '')} style=${{ '--c': colorOf(s, tr.subject_id) }}>
    ${big && (p.finished ? html`<div class="vc8-img end">${img}<span>全部おわりました</span></div>`
      : html`<${PlayLink} s=${s} tr=${tr} mode=${mode} toast=${toast} open=${open} cls="vc8-img" label=${`${tr.name}の続きを流す`}>${img}<i class="h7-play"><${Icon} name=${mode === 'listen' ? 'ear' : 'play'} size=${28} /></i>${it?.d ? html`<em class="num">${mmss(it.d)}</em>` : ''}<//>`)}
    <div class="vc8-b">
      ${!big && html`<${PlayLink} s=${s} tr=${tr} mode=${mode} toast=${toast} open=${open} cls="vc8-th" label=${`${tr.name}の続きを流す`}>${img}<i><${Icon} name="play" size=${16} /></i><//>`}
      <div class="grow">
        <p class="vc8-k">${tr.name}${used ? html`<span> ・ ${used}</span>` : ''}</p>
        <div class="where8">
          ${sec?.code && html`<span class="code8">${sec.code}</span>`}
          ${sec?.of > 1 && html`<span class="sec8">${sec.chapter || sec.letter} <b class="num">${sec.at}</b>/${sec.of}</span>`}
          <span class="n8 num"><b>${n}</b>/${tr.items.length}本目</span>${p.t ? html`<span class="n8 num">${mmss(p.t)}から</span>` : ''}
          ${(p.lap > 1 || lapsDone(tr, mode).length > 0) && html`<span class="lap8 num"><b>${p.lap}</b>周目</span>`}</div>
        <p class="vc8-t">${p.finished ? `${p.lap}周目を全部見終わりました` : shortTitle(it?.title)}</p>
      </div></div>
    <${Bar} s=${s} tr=${tr} />
    <div class="btnrow">
      ${run ? html`<span class="mat-run">${mode === 'listen' ? 'ながら' : '集中'}で測っています(上のカードで止められます)</span>`
        : p.finished ? html`<button class="btn primary" onClick=${() => store.newLap(tr.id, mode).then((r) => toast({ text: `${p.lap}周目を見終わり！${r.lap}周目の1本目からです` })).catch((err) => toast({ text: err.message }))}>もう一周する(${p.lap + 1}周目へ)</button>`
        : html`<${PlayLink} s=${s} tr=${tr} mode=${mode} toast=${toast} open=${open} cls="btn primary"><${Icon} name=${mode === 'listen' ? 'ear' : 'play'} size=${16} />${mode === 'listen' ? '続きを聞く' : '続きを見る'}<//>`}
      <button class="btn" onClick=${() => open({ type: 'move', id: tr.id, mode })}>まとめて記録</button></div>
    <div class="mat-links"><button class="link" onClick=${() => open({ type: 'items', id: tr.id, mode })}>一覧から選ぶ</button><button class="link" onClick=${() => open({ type: 'track', id: tr.id })}>動画を足す・直す</button></div>
  </article>`;
}

// 参考書・問題集・サイト。表紙と「いまどこ」を大きく、押すと時計が動く(座学)
function BookCard({ s, tr, toast, open }) {
  const meta = bookOf(s, tr.id);
  const p = lane(tr, 'focus');
  const { chapter, page } = bookPlace(tr);
  const ch = chapter && s.subjects.find((x) => x.id === tr.subject_id)?.chapters?.[chapter - 1]?.name;
  const used = usedLabel(s, lastUsed(s, tr));
  const run = !!tr.started_at;
  const place = tr.next_title ? shortTitle(tr.next_title) : '';
  return html`<article class=${'bc8' + (run ? ' running' : '')} style=${{ '--c': colorOf(s, tr.subject_id) }}>
    <div class="vc8-b"><${Thumb} s=${s} tr=${tr} />
      <div class="grow">
        <p class="vc8-k">${KIND[tr.kind] || '教材'}${used ? html`<span> ・ ${used}</span>` : ''}</p>
        <b class="bc8-n">${tr.name}</b>
        <div class="where8">${page ? html`<span class="n8 num"><b>p.${page}</b>${meta?.pages ? `/${meta.pages}` : ''}</span>` : ''}
          ${ch ? html`<span class="sec8">${ch}</span>` : place && !page ? html`<span class="sec8">${place}</span>` : !page ? html`<span class="sec8 muted">はじめから</span>` : ''}</div>
      </div></div>
    <${Bar} s=${s} tr=${tr} />
    <div class="btnrow">
      ${run ? html`<span class="mat-run">測っています(上のカードで止められます)</span>`
        : html`<${PlayLink} s=${s} tr=${tr} mode="focus" toast=${toast} open=${open} cls="btn primary"><${Icon} name="clock" size=${16} />${p.url ? '開いて始める' : 'タイマーで始める'}<//>`}
      <button class="btn" onClick=${() => open({ type: 'move', id: tr.id, mode: 'focus' })}>記録する</button></div>
    <div class="mat-links"><button class="link" onClick=${() => open({ type: 'track', id: tr.id })}>直す</button></div>
  </article>`;
}

// 選んだ科目の中身
function Panel({ s, sub, t, toast, open, timerFor }) {
  const all = byRecent(s, s.tracks.filter((x) => x.subject_id === sub.id));
  const vids = all.filter(isVideo);
  const [mode, setModeS] = useState(() => lsGet(`manabi:mode:${sub.id}`) || lsGet('manabi:mode') || 'focus');
  const setMode = (m) => { setModeS(m); lsSet(`manabi:mode:${sub.id}`, m); lsSet('manabi:mode', m); };
  const m = vids.length ? mode : 'focus';
  const list = m === 'listen' ? byRecent(s, vids, 'listen') : all;
  const first = list.find(isVideo);
  const left = sub.exam_date ? daysBetween(t, sub.exam_date) : null;
  const n = normaOf(s, t);
  const norma = n?.sub.id === sub.id ? (n.finished ? '動画は全部おわり。過去問で仕上げ' : n.unit === '本' ? (n.left ? `今日はあと${n.left}本` : `今日の${n.per}本は達成`) : n.unit === '章' && n.rest ? `今週は${n.week}章` : '') : '';
  const used = usedLabel(s, subjectUsed(s, sub));
  return html`<section class="panel8" style=${{ '--c': colorOf(s, sub.id), '--tc': colorOf(s, sub.id) }}>
    <div class="panel8-h">
      <div class="grow"><h2>${sub.name}</h2><p class="fine">${[used && `最後は${used}`, norma].filter(Boolean).join(' ・ ') || 'まだ記録なし'}</p></div>
      ${left != null && left >= 0 && html`<button class="count8" onClick=${() => { location.hash = `#/progress/${sub.id}`; }}><small>試験まで</small><b class="num">${left || '今日'}</b>${left ? html`<small>日</small>` : ''}</button>`}
    </div>
    ${vids.length > 0 && html`<div class="seg mode8" role="group" aria-label="見方">${[['focus', '集中して見る', 'play'], ['listen', 'ながらで聞く', 'ear']].map(([k, l, ic]) => html`<button key=${k} class=${m === k ? 'on' : ''} aria-pressed=${m === k} onClick=${() => setMode(k)}><${Icon} name=${ic} size=${15} />${l}</button>`)}</div>`}
    ${m === 'focus' && html`<${Ways} s=${s} sub=${sub} t=${t} timerFor=${timerFor} />`}
    ${list.map((tr) => (isVideo(tr)
      ? html`<${VideoCard} key=${tr.id + m} s=${s} tr=${tr} mode=${m} toast=${toast} open=${open} big=${tr === first} />`
      : html`<${BookCard} key=${tr.id} s=${s} tr=${tr} toast=${toast} open=${open} />`))}
    ${!list.length && html`<p class="empty">${m === 'listen' ? 'ながらで聞く動画がまだありません。' : 'まだ教材がありません。下から足せます。'}</p>`}
    <div class="add8">
      <button onClick=${() => open({ type: 'track', subject_id: sub.id, kind: 'video' })}><${Icon} name="play" size=${18} /><span>YouTube</span></button>
      <button onClick=${() => open({ type: 'book', subject_id: sub.id })}><${Icon} name="scan" size=${18} /><span>参考書<small>バーコード</small></span></button>
      <button onClick=${() => timerFor(sub)}><${Icon} name="clock" size=${18} /><span>時間だけ</span></button>
    </div>
    ${sub.id === 'music' && html`<a class="link center-link" href="../hikigatari/">覚えた進行を ひきがたりで鳴らす</a>`}
  </section>`;
}

export function TodayView({ s, toast, open }) {
  const t = today();
  const all = entries(s);
  // 最近やった科目が左(趣味は右)。まだやっていない科目は目標日の近い順
  const active = [...activeSubjects(s, t)].map((x) => [x, subjectUsed(s, x)])
    .sort((a, b) => isHobby(s, a[0].id) - isHobby(s, b[0].id) || b[1].localeCompare(a[1]) || (a[0].exam_date || '9').localeCompare(b[0].exam_date || '9')).map((x) => x[0]);
  const [pick, setPick] = useState(() => lsGet('manabi:sub'));
  const cur = active.find((x) => x.id === pick) || active[0];
  const choose = (id) => { setPick(id); lsSet('manabi:sub', id); };
  const timerFor = (x, m = 'focus', way = '') => {
    if (!store.getTimer()) store.setTimer({ subject_id: x.id, at: new Date().toISOString(), mode: m, ...(way ? { way } : {}) });
    else toast({ text: 'いま測っているものを出します' });
    open({ type: 'timer', key: 'timer' });
  };
  const day = all.filter((e) => e.day === t && !e.book);
  return html`<div>
    <${Summary} s=${s} all=${all} t=${t} open=${open} />
    ${active.length > 0 && html`<${SubjectTabs} s=${s} all=${all} list=${active} cur=${cur?.id} onPick=${choose} t=${t} />`}
    ${cur && html`<${Panel} key=${cur.id} s=${s} sub=${cur} t=${t} toast=${toast} open=${open} timerFor=${timerFor} />`}
    ${!active.length && html`<p class="empty">${s.loading ? '読み込み中…' : '下の「資格」から、勉強する科目を選べます。'}</p>`}
    <${Fold} id="today-rec7" title="今日の記録" count=${day.length ? fmtMin(sum(day.filter(studied))) : ''} open=${!running(s)}>
      ${day.length ? html`<${RecordList} s=${s} list=${day} open=${open} />` : html`<p class="empty">まだありません。下の「＋」からまとめて記録できます。</p>`}
    <//>
  </div>`;
}
