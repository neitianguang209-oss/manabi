// 資格(v7): 勉強中・これから・合格の一覧。押すとその資格の進み具合(聞いた・見た・身についた)
import React, { useState } from 'react';
import { html, today, uuid, daysBetween, dateShort, Fold } from './core.js';
import { Icon } from './icons.js';
import * as store from './store.js';
import { entries, counted, heard, sum, PASS, MASTER, paceOf, countStates, itemState, chapterPassed, STATE_LABEL, colorOf, moved, fmtMin, mmss, byRecent, isHobby, lapOf, lapsDone, trackTotals } from './logic.js';
import { memosOf, memoUrl, withMemo, withoutMemo, howOf, withStatus, doneOn } from './setup.js';
import { ProgLine, KIND, progressOf } from './tracks.js';
import { Countdown } from './parts.js';
import { activeSubjects, stashSubjects, doneSubjects, statusOf } from './plan.js';

const md = (d) => dateShort(d).replace(/（.）/, '');

function Chart({ rows }) {
  const W = 320, H = 110, P = 14;
  const x = (i) => (rows.length === 1 ? W / 2 : P + (i * (W - P * 2)) / (rows.length - 1));
  const y = (v) => H - P - (v * (H - P * 2)) / 100;
  const pts = rows.map((r, i) => [x(i), y((r.correct / r.total) * 100), r]);
  return html`<svg class="scorechart" viewBox=${`0 0 ${W} ${H}`} role="img" aria-label=${`正答率の推移。最新は${Math.round((rows.at(-1).correct / rows.at(-1).total) * 100)}%`}>
    <line x1="0" x2=${W} y1=${y(PASS)} y2=${y(PASS)} class="pass" /><text x="2" y=${y(PASS) - 4}>合格の目安 ${PASS}%</text>
    <polyline points=${pts.map(([a, b]) => `${a},${b}`).join(' ')} />
    ${pts.map(([a, b, r]) => html`<circle key=${r.id} cx=${a} cy=${b} r="3.5" />`)}
  </svg>`;
}

// 正答率を記録する。章を選ぶと、その章の「身についた」の判断に使う
function Scores({ sub, s, toast }) {
  const t = today();
  const rows = s.records.filter((r) => r.subject_id === sub.id && r.kind === 'score');
  const [f, setF] = useState({ correct: '', total: '', chapter_id: '' });
  const c = Number(f.correct), n = Number(f.total || rows.at(-1)?.total || 0);
  const ok = f.correct !== '' && Number.isInteger(c) && Number.isInteger(n) && n >= 1 && n <= 1000 && c >= 0 && c <= n;
  const add = async (e) => {
    e.preventDefault();
    if (!ok) { toast({ text: '正解の数と問題の数を入れてください' }); return; }
    try {
      await store.record({ id: uuid(), subject_id: sub.id, kind: 'score', day: t, correct: c, total: n, chapter_id: f.chapter_id });
      const pc = Math.round((c / n) * 100);
      toast({ text: f.chapter_id && pc >= MASTER ? `${pc}%！この章は「身についた」になりました` : `記録しました：${pc}%` });
      setF({ correct: '', total: '', chapter_id: f.chapter_id });
    } catch (err) { toast({ text: err.message }); }
  };
  const remove = async (r) => {
    try {
      await store.record({ ...r, deleted: true });
      toast({ text: '点数を消しました', undo: () => store.record({ ...r, deleted: false }).catch((err) => toast({ text: err.message })) });
    } catch (err) { toast({ text: err.message }); }
  };
  const chName = (id) => sub.chapters.find((x) => x.id === id)?.name;
  return html`<div>
    <h3 class="study-h">問題を解いた結果</h3>
    ${rows.length > 0 && html`<${Chart} rows=${rows.slice(-20)} />`}
    ${sub.chapters.length > 0 && html`<select value=${f.chapter_id} onChange=${(e) => setF({ ...f, chapter_id: e.target.value })} aria-label="どの章の問題か">
      <option value="">全体(過去問・模試)</option>${sub.chapters.map((x) => html`<option key=${x.id} value=${x.id}>${x.name}</option>`)}</select>`}
    <form class="scoreform" onSubmit=${add}>
      <input type="number" inputmode="numeric" min="0" value=${f.correct} onChange=${(e) => setF({ ...f, correct: e.target.value })} placeholder="正解" aria-label="正解の数" />
      <span>／</span>
      <input type="number" inputmode="numeric" min="1" value=${f.total} onChange=${(e) => setF({ ...f, total: e.target.value })} placeholder=${rows.at(-1)?.total || '問題数'} aria-label="問題の数" />
      <button class="btn small primary">記録</button>
    </form>
    <p class="fine">章を選んで ${MASTER}% 以上なら、その章は「身についた」になります。</p>
    ${rows.slice(-4).reverse().map((r) => html`<div class="scorerow" key=${r.id}><span>${md(r.day)}</span><b class="num">${Math.round((r.correct / r.total) * 100)}%</b><span class="fine grow">${r.correct}/${r.total}問${r.chapter_id ? ` ・ ${chName(r.chapter_id) || ''}` : ''}</span>
      <button class="delbtn" onClick=${() => remove(r)} aria-label=${`${md(r.day)}の点数を消す`}><${Icon} name="x" size=${16} />消す</button></div>`)}
  </div>`;
}

// 動画1本 = 1マス。章ごとに並べる
function ItemMap({ s, sub, tr, open }) {
  const groups = [];
  (tr.items || []).forEach((it) => {
    const id = it.chapter_id || '';
    let g = groups.at(-1);
    if (!g || g.id !== id) { g = { id, name: sub.chapters.find((c) => c.id === id)?.name || tr.name, items: [] }; groups.push(g); }
    g.items.push(it);
  });
  const current = tr.items.find((it) => it.n === tr.next_n)?.chapter_id || '';
  return html`<div>${groups.map((g, i) => {
    const done = g.items.filter((it) => ['seen', 'mastered'].includes(itemState(s, tr, it))).length;
    return html`<${Fold} key=${g.id + i} id=${`map-${tr.id}-${g.id || i}`} title=${g.name} count=${`${done}/${g.items.length}`} open=${g.id === current}>
      <div class="masus">${g.items.map((it) => {
        const st = itemState(s, tr, it);
        const here = it.n === tr.next_n ? ' here' : '';
        const ear = it.n === tr.listen_n ? ' earhere' : '';
        return html`<button key=${it.n} class=${`masu st-${st}${here}${ear}`} style=${{ '--c': colorOf(s, sub.id) }} onClick=${() => open({ type: 'item', id: tr.id, n: it.n })} aria-label=${`${it.n}本目 ${STATE_LABEL[st]}`}>${st === 'mastered' ? '✓' : it.n}</button>`;
      })}</div>
    <//>`;
  })}</div>`;
}

// 見直しメモ1件: 押すとその本のその時間から開く(アプリで流す設定の教材はアプリの中で)
function MemoRow({ s, m, tr, toast, open }) {
  const it = (tr.items || []).find((x) => x.n === m.n);
  const url = memoUrl(it?.url, m.t);
  const del = () => store.savePref('study_setup', withoutMemo(s, tr.id, m.id)).then(() => toast({ text: 'メモを消しました', undo: () => store.savePref('study_setup', withMemo(store.getState(), tr.id, m)).catch((err) => toast({ text: err.message })) })).catch((err) => toast({ text: err.message }));
  const label = html`<span class="num">${m.n}本目${m.t ? ` ${mmss(m.t)}` : ''}</span>`;
  return html`<div class="scorerow memo" key=${m.id}><span>${md(m.day)}</span>
    <span class="grow">${m.text ? `「${m.text}」` : '(ひとことなし)'}<span class="fine">${tr.name} ・ ${label}</span></span>
    ${howOf(s, tr.id) === 'app'
      ? html`<button class="btn small" onClick=${() => open({ type: 'play', id: tr.id, mode: 'focus', n: m.n, t: m.t })}>開く</button>`
      : url && html`<a class="btn small" href=${url} target="_blank" rel="noopener">開く</a>`}
    <button class="delbtn" onClick=${del} aria-label="メモを消す"><${Icon} name="x" size=${16} /></button></div>`;
}

// 周回の振り返り(v9): 何周目か・見終わった周はいつからいつまで何時間かけたか
function Laps({ tr }) {
  const rows = ['focus', 'listen'].flatMap((m) => [
    { m, lap: lapOf(tr, m), now: true },
    ...lapsDone(tr, m).map((x) => ({ m, lap: x.lap, x })),
  ]).filter((r) => (r.now ? r.lap > 1 || lapsDone(tr, r.m).length > 0 : true));
  if (!rows.length) return null;
  const total = tr.items?.length || 0;
  return html`<${Fold} id=${'laps-' + tr.id} title="周回" count=${`${lapOf(tr, 'focus')}周目`} open=${true}>
    <ol class="laps9">${rows.map((r) => html`<li key=${r.m + r.lap + (r.now ? 'n' : 'd')}>
      <span class=${'mtag ' + (r.m === 'listen' ? 'listen' : 'focus')}>${r.m === 'listen' ? 'ながら' : '集中'}</span>
      <b class="num">${r.lap}周目</b>
      ${r.now ? html`<span class="now">いま ${Math.min(total, (r.m === 'listen' ? tr.listen_n ?? tr.next_n : tr.next_n) || 1)}/${total}本目</span>`
        : html`<span class="fine num">${r.x.start ? `${md(r.x.start)}〜` : ''}${md(r.x.end)}${r.x.minutes ? ` ・ ${fmtMin(r.x.minutes)}` : ''} 見終わり</span>`}</li>`)}</ol>
    <p class="fine">最後の動画まで記録すると、自動で次の周の1本目に戻ります。</p>
  <//>`;
}

// 教材ごとの合計(細かい記録を開かなくても、この教材にどれだけかけたかが分かる)
function Totals({ s, tr }) {
  const t = trackTotals(s, tr, today());
  if (!t.n) return null;
  const part = (lbl, m, d) => (m ? `${lbl} ${fmtMin(m)}${d ? `(今日 ${fmtMin(d)})` : ''}` : '');
  return html`<p class="totals9"><b>合計</b> ${[part('集中', t.focus, t.todayFocus), part('ながら', t.listen, t.todayListen)].filter(Boolean).join(' ・ ')}</p>`;
}

// 勉強ノート: 教材ごとの「いつ・どこからどこまで・何分・メモ」(読書記録の読書ノートと同じ見せ方)
function Notebook({ s, tr }) {
  const logs = s.logs.filter((l) => l.track_id === tr.id);
  if (!logs.length) return null;
  const days = [];
  logs.forEach((l) => { const g = days.at(-1); if (g && g.day === l.day) g.list.push(l); else days.push({ day: l.day, list: [l] }); });
  // 「ながら」は1日ぶんを1つにまとめる(合計の時間と、通した範囲だけ)
  const fold = (list) => {
    const out = [], hear = list.filter((l) => l.mode === 'listen');
    let done = false;
    list.forEach((l) => {
      if (l.mode !== 'listen' || hear.length < 2) { out.push(l); return; }
      if (done) return; done = true;
      const last = hear.reduce((a, b) => ((b.to_n ?? 0) > (a.to_n ?? 0) || ((b.to_n === a.to_n) && (b.t || 0) > (a.t || 0)) ? b : a));
      const from = Math.min(...hear.map((x) => x.from_n ?? Infinity));
      out.push({ ...l, from_n: Number.isFinite(from) ? from : l.from_n, to_n: last.to_n, t: last.t, minutes: hear.reduce((a, x) => a + (x.minutes || 0), 0), note: '', count: hear.length });
    });
    return out;
  };
  return html`<${Fold} id=${'note-' + tr.id} title="勉強ノート" count=${`${days.length}日`} open=${false}>
    <ol class="nb">${days.slice(0, 20).map((g) => html`<li key=${g.day}><span class="nb-d">${md(g.day)}</span><div class="grow">
      ${fold(g.list).map((l) => html`<p key=${l.id}><span class=${'mtag ' + (l.mode === 'listen' ? 'listen' : 'focus')}>${l.mode === 'listen' ? 'ながら' : '集中'}</span>${(l.lap || 1) > 1 || (tr.laps || []).length > 0 || (tr.lap || 1) > 1 ? html`<span class="mtag lap">${l.lap || 1}周目</span>` : ''}${l.count ? html`<span class="mtag lap">${l.count}回分の合計</span>` : ''}${moved(tr, l) || '時間だけ'}${l.minutes ? html` <span class="fine-in num">${fmtMin(l.minutes)}</span>` : ''}
        ${l.note && html`<span class="nb-note">「${l.note}」</span>`}</p>`)}</div></li>`)}</ol>
  <//>`;
}

function SubjectCard({ sub, s, toast, open }) {
  const t = today();
  const marks = new Map(s.marks.filter((m) => m.subject_id === sub.id).map((m) => [m.chapter_id, m]));
  const tracks = s.tracks.filter((x) => x.subject_id === sub.id && x.items?.length);
  const mats = byRecent(s, s.tracks.filter((x) => x.subject_id === sub.id));
  const memos = mats.flatMap((tr) => memosOf(s, tr.id).map((m) => ({ m, tr }))).sort((a, b) => b.m.day.localeCompare(a.m.day));
  const notes = s.logs.filter((l) => l.note && mats.some((x) => x.id === l.track_id)).map((l) => ({ l, tr: mats.find((x) => x.id === l.track_id) }));
  const chMastered = (c) => {
    if (chapterPassed(s, sub.id, c.id)) return true;
    const items = tracks.flatMap((tr) => tr.items.filter((it) => it.chapter_id === c.id).map((it) => [tr, it]));
    return items.length > 0 && items.every(([tr, it]) => itemState(s, tr, it) === 'mastered');
  };
  const total = sub.chapters.length;
  const read = sub.chapters.filter((c) => marks.get(c.id)?.read_on).length;
  const solved = sub.chapters.filter((c) => marks.get(c.id)?.solved_on).length;
  const got = sub.chapters.filter(chMastered).length;
  const p = total ? paceOf(sub, solved, t) : null;
  const flip = (c, step, on) => store.mark(sub.id, c.id, step, on).catch((err) => toast({ text: err.message }));
  const all = tracks.reduce((a, tr) => { const c = countStates(s, tr); Object.keys(c).forEach((k) => { a[k] = (a[k] || 0) + c[k]; }); return a; }, {});
  const items = tracks.reduce((a, tr) => a + tr.items.length, 0);
  return html`<section class="card study" style=${{ '--tc': colorOf(s, sub.id) }}>
    <div class="study-top">
      <div class="grow">${sub.tag && !/候補|積み|次の/.test(sub.tag) && html`<span class="tag tc">${sub.tag}</span>`}<h2>${sub.name}</h2></div>
      ${sub.exam_date && html`<${Countdown} sub=${sub} t=${t} daysBetween=${daysBetween} />`}
    </div>
    <${Hours} s=${s} sub=${sub} />
    ${(items > 0 || total > 0) && html`<div class="trio">
      ${items > 0 && html`<div><span>見た</span><b class="num">${all.seen + all.mastered}<small>/${items}本</small></b></div>`}
      ${items > 0 && html`<div><span>聞いただけ</span><b class="num">${all.heard}<small>本</small></b></div>`}
      ${total > 0 && html`<div><span>身についた章</span><b class="num">${got}<small>/${total}</small></b></div>`}
    </div>`}
    ${p && p.left >= 0 && html`<p class=${'pace' + (p.late ? ' late' : '')}>${p.rest === 0 ? '全部の章を解き終わりました。過去問で仕上げ' : html`${p.notYet ? `${md(sub.start_date)}から` : ''}1週間に <b>${p.perWeek}章</b> 解けば間に合います(残り${p.rest}章)${p.late ? `。予定より${p.late}章おくれ` : ''}`}</p>`}
    ${mats.map((tr) => html`<div class="pmat" key=${tr.id}><h3 class="study-h"><span class="tag">${KIND[tr.kind] || '動画'}</span>${tr.name}</h3>
      <${ProgLine} s=${s} tr=${tr} />
      ${tr.items?.length > 0 && html`<div class="legend states"><span class="leg"><i class="masu st-none"></i>まだ</span><span class="leg"><i class="masu st-heard"></i>聞いただけ</span><span class="leg"><i class="masu st-seen"></i>集中で見た</span><span class="leg"><i class="masu st-mastered">✓</i>身についた</span></div><${ItemMap} s=${s} sub=${sub} tr=${tr} open=${open} />`}
      <${Totals} s=${s} tr=${tr} />
      <${Laps} tr=${tr} />
      <${Notebook} s=${s} tr=${tr} /></div>`)}
    ${(notes.length > 0 || memos.length > 0) && html`<${Fold} id=${'notes-' + sub.id} title="見直したいところ(メモ)" count=${notes.length + memos.length} open=${true}>
      ${memos.slice(0, 30).map(({ m, tr }) => html`<${MemoRow} key=${m.id} s=${s} m=${m} tr=${tr} toast=${toast} open=${open} />`)}
      ${notes.slice(0, 12).map(({ l, tr }) => html`<div class="scorerow" key=${l.id}><span>${md(l.day)}</span><span class="grow">「${l.note}」<span class="fine">${tr.name}${moved(tr, l) ? ` ・ ${moved(tr, l)}` : ''}</span></span></div>`)}
      <p class="fine">動画を見ながら「ここをメモ」で残した場面と、「ここまで見た」のひとことが集まります。場面は押すとそこから開きます。</p>
    <//>`}
    ${total > 0 && html`<${Fold} id=${'study-ch-' + sub.id} title="章ごと(読んだ・解いた)" count=${`${read}・${solved}/${total}`} open=${!tracks.length}>
      ${sub.chapters.map((c) => { const m = marks.get(c.id); return html`<div class="chrow" key=${c.id}><span class="grow">${c.name}${chMastered(c) && html`<span class="tag got">✓ 身についた</span>`}</span>
        ${[['read', '読んだ', m?.read_on], ['solved', '解いた', m?.solved_on]].map(([step, l, on]) => html`<button key=${step} class=${'chip step' + (on ? ' on' : '')} aria-pressed=${!!on} aria-label=${`${c.name}を${l}`} onClick=${() => flip(c, step, !on)}>${on ? '✓ ' : ''}${l}</button>`)}</div>`; })}
    <//>`}
    <${Scores} sub=${sub} s=${s} toast=${toast} />
    <button class="btn wide" onClick=${() => open({ type: 'track', subject_id: sub.id })}><${Icon} name="plus" size=${16} />教材・動画を足す</button>
    ${sub.material && html`<p class="fine">教材：${sub.material}</p>`}
    <button class="link" onClick=${() => open({ type: 'subject', id: sub.id })}>名前・目標日・章・やり方を直す</button>
  </section>`;
}

// これまでの時間と、目標の勉強時間(設定で決める。例: FP2級 150時間)
function Hours({ s, sub }) {
  const list = entries(s).filter((e) => e.key === sub.id);
  const focus = sum(list.filter(counted)), ear = sum(list.filter(heard));
  const goal = Number(s.prefs?.study_setup?.subjects?.[sub.id]?.hours) || 0;
  const t = today();
  const left = sub.exam_date ? daysBetween(t, sub.exam_date) : null;
  const need = goal && left > 0 ? Math.max(0, goal * 60 - focus) / left : 0;
  return html`<div class="hours8">
    <div class="hours8-n"><span>これまで(集中)</span><b class="num">${Math.floor(focus / 60)}<small>時間</small>${focus % 60}<small>分</small></b>${goal ? html`<span class="num">/ ${goal}時間</span>` : ''}</div>
    ${goal > 0 && html`<span class="bar" style=${{ '--c': colorOf(s, sub.id) }}><i style=${{ width: `${Math.min(100, (focus / (goal * 60)) * 100)}%` }}></i></span>`}
    <p class="fine">${[ear ? `ながら ${fmtMin(ear)}は別` : '', need ? `目標まで 1日 ${fmtMin(Math.ceil(need))}ずつ` : '', !goal ? '目標の勉強時間は「名前・目標日…を直す」で決められます' : ''].filter(Boolean).join(' ・ ')}</p>
  </div>`;
}

// 状態(これから / 勉強中 / 合格)を変える
function StatusSeg({ s, sub, toast }) {
  const st = statusOf(s, sub, today());
  const put = (v) => {
    const before = s.prefs?.study_setup || {};
    store.savePref('study_setup', withStatus(s, sub.id, v, today()))
      .then(() => toast({ text: v === 'done' ? `${sub.name}、おつかれさまでした！` : `「${STATUS[v]}」にしました`, undo: () => store.savePref('study_setup', before).catch((err) => toast({ text: err.message })) }))
      .catch((err) => toast({ text: err.message }));
  };
  return html`<div class="seg status-seg" role="group" aria-label="状態">${Object.entries(STATUS).map(([k, l]) => html`<button key=${k} class=${st === k ? 'on' : ''} aria-pressed=${st === k} onClick=${() => k !== st && put(k)}>${l}</button>`)}</div>`;
}
const STATUS = { next: 'これから', now: '勉強中', done: '合格・修了' };

// 資格の一覧の1行
function QRow({ s, sub, t, onClick }) {
  const list = s.records.filter((r) => r.subject_id === sub.id && r.kind === 'daily');
  const min = list.reduce((a, r) => a + (r.minutes || 0), 0);
  const p = s.tracks.filter((x) => x.subject_id === sub.id).map((tr) => progressOf(s, tr)).find(Boolean);
  const left = sub.exam_date ? daysBetween(t, sub.exam_date) : null;
  const st = statusOf(s, sub, t);
  const info = [st === 'done' && doneOn(s, sub.id) ? `${dateShort(doneOn(s, sub.id))} 合格・修了` : '', st !== 'done' && sub.exam_date ? `目標 ${sub.exam_date.slice(0, 4) !== t.slice(0, 4) ? `${sub.exam_date.slice(0, 4)}年` : ''}${md(sub.exam_date)}` : '', st === 'next' && sub.start_date > t ? `${md(sub.start_date)}から始める` : '', min ? `これまで ${fmtMin(min)}` : ''].filter(Boolean).join(' ・ ');
  return html`<button class=${'q7 is-' + st} style=${{ '--c': colorOf(s, sub.id) }} onClick=${onClick}>
    <span class="q7-i"><${Icon} name=${st === 'done' ? 'done' : 'medal'} size=${22} /></span>
    <span class="grow"><b>${sub.name}</b><span class="fine">${info || (st === 'next' ? 'いつか' : 'まだ記録なし')}</span>
      ${st === 'now' && p && html`<span class="q7-p"><span class="bar"><i style=${{ width: `${(p.done / p.total) * 100}%` }}></i></span><small class="num">${Math.round((p.done / p.total) * 100)}%</small></span>`}</span>
    ${st !== 'done' && left != null && left >= 0 && html`<span class="sub7-d">あと<b class="num">${left}</b>日</span>`}
    <${Icon} name="right" size=${16} /></button>`;
}

export function ProgressView({ s, toast, open }) {
  const t = today();
  // 選んだ科目は #/progress/<id> に持つ(戻るボタンで一覧へ)
  const id = decodeURIComponent(location.hash.split('/')[2] || '');
  const sub = s.subjects.find((x) => x.id === id);
  if (sub) {
    return html`<div><a class="back7" href="#/progress"><${Icon} name="right" size=${16} />資格の一覧</a>
      <${StatusSeg} s=${s} sub=${sub} toast=${toast} />
      <${SubjectCard} key=${sub.id} sub=${sub} s=${s} toast=${toast} open=${open} /></div>`;
  }
  const soon = (a, b) => (a.exam_date || a.start_date || '9').localeCompare(b.exam_date || b.start_date || '9') || (a.sort ?? 100) - (b.sort ?? 100);
  const part = (title, list, empty) => html`<h2 class="h-sec">${title}<small>${list.length || ''}</small></h2>
    ${list.length ? html`<div class="q7s">${list.map((x) => html`<${QRow} key=${x.id} s=${s} sub=${x} t=${t} onClick=${() => { location.hash = `#/progress/${encodeURIComponent(x.id)}`; }} />`)}</div>` : html`<p class="empty">${empty}</p>`}`;
  const done = doneSubjects(s, t);
  const hobby = activeSubjects(s, t).filter((x) => isHobby(s, x.id));
  return html`<div>
    ${part('勉強中', activeSubjects(s, t).filter((x) => !isHobby(s, x.id)).sort(soon), s.loading ? '読み込み中…' : '「これから」の資格を押して「勉強中」にすると、ここときょうの画面に出ます。')}
    ${part('これから取りたい', stashSubjects(s, t).sort(soon), '取りたい資格を足しておけます。')}
    <button class="btn wide" onClick=${() => open({ type: 'subject' })}><${Icon} name="plus" size=${16} />資格・科目を足す</button>
    ${done.length > 0 && part('合格・修了', done, '')}
    ${hobby.length > 0 && part('趣味', hobby, '')}
  </div>`;
}
