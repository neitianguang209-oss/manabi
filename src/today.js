// ホーム(v13): 読書記録のホームと同じ並び。
//  部屋の絵 → いま勉強中の1つ(かえるのカード) → ほかの教材(1枚のカードに行で) → 通帳(今日・今週・今月) → 今日の記録
import React, { useState } from 'react';
import { html, today, dateShort, daysBetween, monthOf, weekStart, lsGet, lsSet, lsJson } from './core.js';
import { Icon } from './icons.js';
import * as store from './store.js';
import { entries, rowsOf, counted, heard, sum, fmtMin, streak, goalOf, colorOf, lane, shortTitle, mmss, byRecent, subjectUsed, isHobby, sectionOf, labelOf, mergeListen, lapsDone, about } from './logic.js';
import { activeSubjects, normaOf, bookPlace, WORDS } from './plan.js';
import { RecordList } from './log.js';
import { OpenSpeed, inAppOf, PlayLink, Thumb, isVideo, progressOf, KIND, placeText, urlOf } from './tracks.js';
import { Code } from './items.js';
import { waysOf, wayToday } from './setup.js';
import { speedOf } from './player.js';
import { NATIVE } from './native.js';
import { bookOf } from './book.js';
import { KINDS, kindOf, startTimer } from './study.js';
import { RunBtns, endOf, runningList, useTick, clock } from './parts.js';
import { TopicTabs, inTopic, liveTopic, useTopic, NONE } from './topic.js';
import { Room, FrogPeek } from './art.js';

// 通帳(読書記録の「読書資産」と同じ形)
function Bank({ s, all, t }) {
  const goal = goalOf(s).day;
  const mine = all.filter(counted);
  const of = (f) => sum(mine.filter(f));
  const day = of((e) => e.day === t), week = of((e) => e.day >= weekStart(t)), month = of((e) => monthOf(e.day) === monthOf(t));
  const ear = sum(all.filter((e) => e.day === t && heard(e)));
  const run = streak(all, t);
  return html`<a class="bank" href="#/log" aria-label="ふりかえりを開く">
    <span class="bank-k"><span>今日の勉強</span><span class="num">目標 ${fmtMin(goal)}</span></span>
    <b class="bank-n num">${fmtMin(day)}</b>
    <span class="bank-bar"><i style=${{ width: `${Math.min(100, (day / Math.max(1, goal)) * 100)}%` }}></i></span>
    <span class="bank-s num">${[day >= goal ? '目標達成' : `あと${fmtMin(goal - day)}`, ear ? `ほかに ながら ${about(ear)}` : '', run > 1 ? `${run}日つづけて` : ''].filter(Boolean).join(' ・ ')}</span>
    <span class="bank-row"><span><small>今週</small><b class="num">${fmtMin(week)}</b></span><span><small>${+t.slice(5, 7)}月</small><b class="num">${fmtMin(month)}</b></span></span></a>`;
}

// 残り日数。決めていなければ、ここから決められる
export function Left({ sub, t, open }) {
  const left = sub.exam_date ? daysBetween(t, sub.exam_date) : null;
  const go = () => open({ type: 'exam', id: sub.id });
  if (left == null || left < 0) return html`<button class="left9 none" onClick=${go}>${left == null ? '目標日を決める' : '目標日を決め直す'}</button>`;
  return html`<button class="left9" onClick=${go} aria-label=${`目標日まであと${left}日。押すと変えられます`}>${left ? html`<span>あと</span><b class="num">${left}</b><span>日</span>` : html`<b>今日</b>`}</button>`;
}

// 測っている間のカード: 時計と、一時停止・勉強終了(ここから直接押せる)
function RunHero({ s, tr, toast, open }) {
  const x = runningList(s).find((r) => r.key === tr.id);
  useTick(!!x && !x.paused);
  if (!x) return null;
  return html`<button class="run-t" onClick=${() => open({ type: 'timer', key: tr.id })} aria-label="タイマーの画面を開く"><small>${x.paused ? '一時停止中' : x.mode === 'listen' ? 'ながらで聞いています' : '勉強中'}</small>${x.mode === 'listen' ? '' : html`<b class="num">${clock(x.ms())}</b>`}<${Icon} name="right" size=${16} /></button>
    <${RunBtns} x=${x} toast=${toast} onEnd=${() => open(endOf(x))} />`;
}

// いま勉強中の1つ
function Next({ s, sub, tr, mode, setMode, t, toast, open }) {
  const video = isVideo(tr);
  const run = !!tr.started_at;
  const m = !video ? 'focus' : run ? tr.started_mode || 'focus' : mode;
  const p = lane(tr, m);
  const pr = progressOf(s, tr);
  const total = tr.items?.length || 0;
  const n = p.finished ? total : p.n || 1;
  const sec = video && sectionOf(s, tr, n);
  const nm = normaOf(s, t);
  const norma = video && m === 'focus' && nm?.unit === '本' && nm.sub.id === sub.id && nm.left ? `今日はあと${nm.left}本` : '';
  const pages = bookOf(s, tr.id)?.pages;
  const { chapter, page } = bookPlace(tr);
  const ch = !video && chapter && sub.chapters?.[chapter - 1]?.name;
  const where = (video
    ? [sec ? `${sec.chapter || sec.letter} ${sec.at}/${sec.of}` : '', `全体 ${n}/${total}本目`, p.lap > 1 || lapsDone(tr, m).length ? `${p.lap}周目` : '']
    : [ch, WORDS[tr.id] ? `全${WORDS[tr.id]}語` : pages ? `全${pages}ページ` : '']).filter(Boolean).join(' ・ ');
  const pct = pr ? Math.round((pr.done / pr.total) * 100) : null;
  const go = video && p.finished ? html`<button class="btn primary" onClick=${() => store.newLap(tr.id, m).then((r) => toast({ text: `${r.lap}周目の${labelOf(tr, 1).text}からです` })).catch((err) => toast({ text: err.message }))}>${p.lap + 1}周目を始める</button>`
    : html`<${PlayLink} s=${s} tr=${tr} mode=${m} toast=${toast} open=${open} cls="btn primary">${video ? `${p.t && inAppOf(s, tr, m) ? '' : `${labelOf(tr, n).text}を`}${p.t ? `${mmss(p.t)}から` : ''}${inAppOf(s, tr, m) ? `${speedOf(tr)}倍で` : ''}${m === 'listen' ? '聞く' : '見る'}` : urlOf(tr) ? '開いて始める' : '勉強を始める'}<//>`;
  return html`<section class="hero card" style=${{ '--c': colorOf(s, sub.id) }}><${FrogPeek} />
    <div class="hero-b"><${Thumb} s=${s} tr=${tr} mode=${m} />
      <div class="grow"><a class="hero-n" href=${`#/shelf/${encodeURIComponent(tr.id)}`}>${tr.name}</a>
        <small>${tr.topic || KIND[tr.kind] || '教材'}${run ? ' ・ 測っています' : ''}</small>
        <p class="hero-k">${p.finished ? '全部見終わりました' : '次はここから'}</p>
        ${video ? (p.finished ? html`<b class="code">${p.lap}周目 完走</b>` : html`<span class="hero-c"><${Code} tr=${tr} n=${n} />${p.t ? html`<b class="num">${mmss(p.t)}</b>` : ''}</span>`) : html`<b class="code num">${placeText(tr, m)}</b>`}</div></div>
    ${run && html`<${RunHero} s=${s} tr=${tr} toast=${toast} open=${open} />`}
    ${video && !p.finished && html`<p class="next-t">${shortTitle(p.title)}</p>`}
    ${video && !run && html`<div class="lanes" role="group" aria-label="見方">${[['focus', '集中'], ['listen', 'ながら']].map(([k, l]) => html`<button key=${k} class=${m === k ? 'on' : ''} aria-pressed=${m === k} onClick=${() => setMode(k)}><span>${l}</span><b class="num">${placeText(tr, k)}</b></button>`)}</div>`}
    ${pct != null && html`<div class="mat-bar"><span class="bar"><i style=${{ width: `${pct}%` }}></i></span><small class="num">${pct}%</small></div>`}
    ${(where || norma) && html`<p class="next-m num">${where}${norma ? html`<mark>${norma}</mark>` : ''}</p>`}
    ${!run && html`<div class="next-go">${go}<button class="btn" onClick=${() => open({ type: 'move', id: tr.id, mode: m })}>記録する</button></div>`}
    ${video && !run && (NATIVE || m !== 'listen') && !p.finished && html`<${OpenSpeed} s=${s} tr=${tr} toast=${toast} />`}
    ${video && !run && html`<button class="link next-l" onClick=${() => open({ type: 'items', id: tr.id, mode: m })}>ほかの動画を選ぶ</button>`}
  </section>`;
}

// ほかの教材の1行。絵と名前を押すと上に入れ替わる
function MatRow({ s, tr, mode, toast, open, onPick }) {
  const m = isVideo(tr) ? mode : 'focus';
  const p = lane(tr, m);
  return html`<div class="hrow"><button class="hrow-b" onClick=${onPick} aria-label=${`${tr.name}を上に出す`}><${Thumb} s=${s} tr=${tr} mode=${m} /><span class="grow"><span class="mat-n">${tr.name}</span><small class="num">${tr.started_at ? '測っています' : `次は ${placeText(tr, m)}`}</small></span></button>
    ${tr.started_at ? html`<button class="btn small primary" onClick=${() => open({ type: 'timer', key: tr.id })}>開く</button>`
      : isVideo(tr) && p.finished ? '' : html`<${PlayLink} s=${s} tr=${tr} mode=${m} toast=${toast} open=${open} cls="btn small primary" label=${`${tr.name}を始める`}>始める<//>`}
    <button class="btn small" onClick=${() => open({ type: 'move', id: tr.id, mode: m })} aria-label=${`${tr.name}を記録する`}>記録</button></div>`;
}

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
  const timerFor = (x, way = '') => { startTimer(x, way, toast); open({ type: 'timer', key: 'timer' }); };
  const [kinds, setKinds] = useState(() => lsJson('manabi:kind', {}));
  const every = cur ? byRecent(s, s.tracks.filter((x) => x.subject_id === cur.id)) : [];
  const has = new Set(every.map(kindOf));
  const kind = cur && has.has(kinds[cur.id]) ? kinds[cur.id] : every[0] ? kindOf(every[0]) : 'book';
  const setKind = (k) => { const next = { ...kinds, [cur.id]: k }; setKinds(next); setChosen(''); lsSet('manabi:kind', JSON.stringify(next)); };
  const [topicIn, setTopicS] = useTopic(cur?.id || '');
  const ofKind = every.filter((x) => kindOf(x) === kind);
  const topic = kind === 'video' ? liveTopic(ofKind, topicIn) : '';
  const setTopic = (v) => { setTopicS(v); setChosen(''); };
  const mats = ofKind.filter((x) => inTopic(x, topic));
  const main = mats.find((x) => x.id === chosen) || mats[0];
  const rest = mats.filter((x) => x !== main);
  const day = rowsOf(s).filter((e) => e.day === t);
  return html`<div class="today">
    <${Room} />
    <div class="home-h"><h1>いま勉強中</h1><span class="num">${dateShort(t)}</span><a class="subs-e" href="#/progress/edit"><${Icon} name="pen" size=${15} />編集</a><button class=${'iconbtn' + (s.loading ? ' spin' : '')} onClick=${() => store.load()} aria-label="読み込み直す"><${Icon} name="reload" size=${18} /></button></div>
    ${active.length > 1 && html`<div class="subs" role="group" aria-label="科目">${active.map((x) => html`<button key=${x.id} aria-pressed=${x.id === cur.id} class=${x.id === cur.id ? 'on' : ''} onClick=${() => choose(x.id)}>${x.name}</button>`)}</div>`}
    ${cur && html`<div class="home-r">${has.size > 1 ? html`<div class="seg kindseg" role="group" aria-label="何でやる">${KINDS.map(([k, ic, l]) => html`<button key=${k} class=${kind === k ? 'on' : ''} aria-pressed=${kind === k} onClick=${() => setKind(k)}><${Icon} name=${ic} size=${18} /><span>${l}</span></button>`)}</div>` : html`<a class="link" href=${`#/progress/${encodeURIComponent(cur.id)}`}>${cur.name}</a>`}
      ${(cur.exam_date || !isHobby(s, cur.id)) && html`<${Left} sub=${cur} t=${t} open=${open} />`}</div>`}
    ${kind === 'video' && html`<${TopicTabs} list=${ofKind} value=${topic} onChange=${setTopic} />`}
    ${main && html`<${Next} key=${main.id} s=${s} sub=${cur} tr=${main} mode=${mode} setMode=${setMode} t=${t} toast=${toast} open=${open} />`}
    ${cur && !main && html`<div class="blank card"><p>まだ教材がありません。</p><a class="btn primary wide" href=${`#/add?s=${encodeURIComponent(cur.id)}`}>教材を登録する</a></div>`}
    ${rest.length > 0 && html`<section class="sec"><h3>ほかの教材</h3><div class="card list">${rest.map((tr) => html`<${MatRow} key=${tr.id} s=${s} tr=${tr} mode=${mode} toast=${toast} open=${open} onPick=${() => { setChosen(tr.id); window.scrollTo({ top: 0, behavior: 'smooth' }); }} />`)}</div></section>`}
    ${main && kind === 'video' && html`<a class="link addv-l" href=${`#/add/video?s=${encodeURIComponent(cur.id)}${topic && topic !== NONE ? `&t=${encodeURIComponent(topic)}` : ''}`}>${topic && topic !== NONE ? `「${topic}」に動画を足す` : '動画を足す・分類する'}</a>`}
    ${cur && html`<section class="sec"><${Ways} s=${s} sub=${cur} t=${t} timerFor=${timerFor} /></section>`}
    ${cur?.id === 'music' && html`<a class="link" href="../hikigatari/">覚えた進行を ひきがたりで鳴らす</a>`}
    ${!active.length && html`<div class="blank card"><p>${s.loading ? '読み込み中…' : '勉強する科目がまだありません。'}</p>${!s.loading && html`<a class="btn primary wide" href="#/progress">資格・科目を選ぶ</a>`}</div>`}
    <${Bank} s=${s} all=${all} t=${t} />
    ${day.length > 0 && html`<section class="sec"><h3>今日の記録</h3><div class="card list"><${RecordList} s=${s} list=${mergeListen(day)} open=${open} /></div></section>`}
  </div>`;
}
