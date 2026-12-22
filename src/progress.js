// 資格: 勉強中・これから・合格の一覧(残り日数を大きく)。押すと目標日・章・問題の結果。教材ごとの進み具合は 教材 の画面
import React, { useState } from 'react';
import { html, today, uuid, daysBetween, dateShort, dateJa, Fold } from './core.js';
import { Icon } from './icons.js';
import * as store from './store.js';
import { entries, counted, heard, sum, PASS, MASTER, paceOf, itemState, chapterPassed, colorOf, moved, fmtMin, byRecent, isHobby, about, timeText, KIND_LABEL, kindOfEntry } from './logic.js';
import { memosOf, withStatus, doneOn } from './setup.js';
import { Left } from './today.js';
import { progressOf, placeText } from './tracks.js';
import { MemoRow } from './shelf.js';
import { kindOf } from './study.js';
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
  return html`<section class="sec">
    <h3>問題を解いた結果</h3>
    ${rows.length > 1 && html`<${Chart} rows=${rows.slice(-20)} />`}
    ${sub.chapters.length > 0 && html`<select value=${f.chapter_id} onChange=${(e) => setF({ ...f, chapter_id: e.target.value })} aria-label="どの章の問題か">
      <option value="">全体(過去問・模試)</option>${sub.chapters.map((x) => html`<option key=${x.id} value=${x.id}>${x.name}</option>`)}</select>`}
    <form class="scoreform" onSubmit=${add}>
      <input type="number" inputmode="numeric" min="0" value=${f.correct} onChange=${(e) => setF({ ...f, correct: e.target.value })} placeholder="正解" aria-label="正解の数" />
      <span>／</span>
      <input type="number" inputmode="numeric" min="1" value=${f.total} onChange=${(e) => setF({ ...f, total: e.target.value })} placeholder=${rows.at(-1)?.total || '問題数'} aria-label="問題の数" />
      <button class="btn">記録</button>
    </form>
    <p class="fine">章を選んで ${MASTER}% 以上なら、その章は「身についた」になります。</p>
    ${rows.slice(-4).reverse().map((r) => html`<div class="scorerow" key=${r.id}><span>${md(r.day)}</span><b class="num">${Math.round((r.correct / r.total) * 100)}%</b><span class="fine grow">${r.correct}/${r.total}問${r.chapter_id ? ` ・ ${chName(r.chapter_id) || ''}` : ''}</span>
      <button class="iconbtn" onClick=${() => remove(r)} aria-label=${`${md(r.day)}の点数を消す`}><${Icon} name="x" size=${16} /></button></div>`)}
  </section>`;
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
  return html`<div style=${{ '--c': colorOf(s, sub.id) }}>
    <h2 class="q-title">${sub.name}</h2>
    <${StatusSeg} s=${s} sub=${sub} toast=${toast} />
    <${ExamBox} sub=${sub} t=${t} open=${open} />
    ${p && p.left >= 0 && html`<p class=${'pace' + (p.late ? ' late' : '')}>${p.rest === 0 ? '全部の章を解き終わりました。過去問で仕上げ' : html`${p.notYet ? `${md(sub.start_date)}から` : ''}1週間に <b>${p.perWeek}章</b> 解けば間に合います${p.late ? `(予定より${p.late}章おくれ)` : ''}`}</p>`}
    <${Hours} s=${s} sub=${sub} />
    ${['book', 'video'].filter((k) => mats.some((tr) => kindOf(tr) === k)).map((k) => html`<section class="sec" key=${k}><h3>${KIND_LABEL[k]}<small class="num">${timeText(entries(s).filter((e) => e.key === sub.id && kindOfEntry(s, e) === k).map((e) => ({ ...e, hobby: false })))}</small></h3>
      ${mats.filter((tr) => kindOf(tr) === k).map((tr) => html`<a class="mat" key=${tr.id} href=${`#/shelf/${encodeURIComponent(tr.id)}`}><b class="mat-p num">${placeText(tr, 'focus')}</b><span class="grow"><span class="mat-n">${tr.name}</span></span> <${Icon} name="right" size=${16} /></a>`)}</section>`)}
    <section class="sec"><a class="mat add" href=${`#/add?s=${encodeURIComponent(sub.id)}`}><b class="mat-p"><${Icon} name="plus" size=${20} /></b><span class="grow">教材を登録する</span></a></section>
    ${total > 0 && html`<${Fold} id=${'study-ch-' + sub.id} title="章" count=${`読んだ${read}・解いた${solved}・身についた${got}/${total}`} open=${!tracks.length}>
      ${sub.chapters.map((c) => { const m = marks.get(c.id); return html`<div class="chrow" key=${c.id}><span class="grow">${c.name}${chMastered(c) && html`<small class="got">身についた</small>`}</span>
        ${[['read', '読んだ', m?.read_on], ['solved', '解いた', m?.solved_on]].map(([step, l, on]) => html`<button key=${step} class=${'chip step' + (on ? ' on' : '')} aria-pressed=${!!on} aria-label=${`${c.name}を${l}`} onClick=${() => flip(c, step, !on)}>${l}</button>`)}</div>`; })}
    <//>`}
    <${Scores} sub=${sub} s=${s} toast=${toast} />
    ${(notes.length > 0 || memos.length > 0) && html`<${Fold} id=${'notes-' + sub.id} title="見直したいところ" count=${notes.length + memos.length} open=${false}>
      ${memos.slice(0, 30).map(({ m, tr }) => html`<${MemoRow} key=${m.id} s=${s} m=${m} tr=${tr} toast=${toast} open=${open} />`)}
      ${notes.slice(0, 12).map(({ l, tr }) => html`<div class="memo" key=${l.id}><span class="grow"><b class="num">${moved(tr, l) || md(l.day)}</b>${l.note}<small>${md(l.day)} ・ ${tr.name}</small></span></div>`)}
    <//>`}
    ${sub.material && html`<p class="fine material">${sub.material}</p>`}
    <button class="btn wide" onClick=${() => open({ type: 'subject', id: sub.id })}>名前・章・勉強のしかたを直す</button>
  </div>`;
}

// 目標日と残り日数。ここを押すと決められる
function ExamBox({ sub, t, open }) {
  const left = sub.exam_date ? daysBetween(t, sub.exam_date) : null;
  const go = () => open({ type: 'exam', id: sub.id });
  if (left == null) return html`<button class="exam none" onClick=${go}><b>いつまでに取る？</b><span>目標日を決めると、残り日数が出ます</span></button>`;
  return html`<button class="exam" onClick=${go}><span>${left < 0 ? '目標日を過ぎました' : left === 0 ? '目標日' : '目標日まで あと'}</span>
    <b class="num">${left < 0 ? -left : left || '今日'}${left ? html`<small>日</small>` : ''}</b><span class="num">${+sub.exam_date.slice(0, 4)}年${dateJa(sub.exam_date)}<u>変える</u></span></button>`;
}

// これまでの時間と、目標の勉強時間(設定で決める。例: FP2級 150時間)
function Hours({ s, sub }) {
  const list = entries(s).filter((e) => e.key === sub.id);
  const focus = sum(list.filter(counted)), ear = sum(list.filter(heard));
  const goal = Number(s.prefs?.study_setup?.subjects?.[sub.id]?.hours) || 0;
  const t = today();
  const left = sub.exam_date ? daysBetween(t, sub.exam_date) : null;
  const need = goal && left > 0 ? Math.max(0, goal * 60 - focus) / left : 0;
  if (!focus && !ear && !goal) return null;
  return html`<div class="hours8">
    <div class="hours8-n num"><span>これまで</span><b>${fmtMin(focus)}</b>${goal ? html`<span>/ ${goal}時間</span>` : ''}</div>
    ${goal > 0 && html`<span class="bar" style=${{ '--c': colorOf(s, sub.id) }}><i style=${{ width: `${Math.min(100, (focus / (goal * 60)) * 100)}%` }}></i></span>`}
    <p class="fine">${[ear ? `ほかに ながら ${about(ear)}` : '', need ? `目標まで 1日 ${fmtMin(Math.ceil(need))}ずつ` : ''].filter(Boolean).join(' ・ ')}</p>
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
function QRow({ s, sub, t, onClick, open }) {
  const list = entries(s).filter((e) => e.key === sub.id).map((e) => ({ ...e, hobby: false }));
  // 動画と参考書は別々に。それぞれ最後に使った教材の進み具合
  const mats = byRecent(s, s.tracks.filter((x) => x.subject_id === sub.id));
  const bars = ['book', 'video'].map((k) => { const p = mats.filter((x) => kindOf(x) === k).map((tr) => progressOf(s, tr)).find(Boolean); return p && { k, pct: Math.min(100, Math.round((p.done / p.total) * 100)) }; }).filter(Boolean);
  const left = sub.exam_date ? daysBetween(t, sub.exam_date) : null;
  const st = statusOf(s, sub, t);
  const info = [st === 'done' && doneOn(s, sub.id) ? `${dateShort(doneOn(s, sub.id))} 合格・修了` : '', st !== 'done' && sub.exam_date ? `目標 ${sub.exam_date.slice(0, 4) !== t.slice(0, 4) ? `${sub.exam_date.slice(0, 4)}年` : ''}${md(sub.exam_date)}` : '', st === 'next' && sub.start_date > t ? `${md(sub.start_date)}から始める` : '', list.length ? `これまで ${timeText(list)}` : ''].filter(Boolean).join(' ・ ');
  return html`<div class="q" style=${{ '--c': colorOf(s, sub.id) }}><button class="q-b" onClick=${onClick}><b>${sub.name}</b><small class="num">${info || (st === 'next' ? 'いつか取りたい' : 'まだ記録なし')}</small>
      ${st === 'now' && bars.map(({ k, pct }) => html`<span class="mat-bar" key=${k}><em>${k === 'video' ? '動画' : '参考書'}</em><span class="bar"><i style=${{ width: `${pct}%` }}></i></span><small class="num">${pct}%</small></span>`)}</button>
    ${st !== 'done' && (sub.exam_date || !isHobby(s, sub.id)) && html`<${Left} sub=${sub} t=${t} open=${open} />`}</div>`;
}

// 編集の画面(v15): 1画面で、勉強中 / これから / 合格 の入れ替え・名前・目標日をまとめて直す
function EditList({ s, t, soon, toast, open }) {
  const order = { now: 0, next: 1, done: 2 };
  // 押した行がすぐ別の場所へ飛ばないように、開いたときの並びのままにする
  const [ids] = useState(() => [...s.subjects].sort((a, b) => order[statusOf(s, a, t)] - order[statusOf(s, b, t)] || soon(a, b)).map((x) => x.id));
  const list = [...ids.map((id) => s.subjects.find((x) => x.id === id)).filter(Boolean), ...s.subjects.filter((x) => !ids.includes(x.id))];
  return html`<div class="edit-q"><p class="fine">「勉強中」にしたものだけがホームに出ます。押すとすぐ保存されます。</p>
    ${list.map((sub) => html`<section class="card" key=${sub.id} style=${{ '--c': colorOf(s, sub.id) }}><b class="edit-n">${sub.name}</b>
      <${StatusSeg} s=${s} sub=${sub} toast=${toast} />
      <div class="edit-b"><button class="link" onClick=${() => open({ type: 'exam', id: sub.id })}>${sub.exam_date ? `目標日 ${dateShort(sub.exam_date)}` : '目標日を決める'}</button><button class="link" onClick=${() => open({ type: 'subject', id: sub.id })}>名前を直す・外す</button></div></section>`)}
    <button class="btn wide" onClick=${() => open({ type: 'subject' })}><${Icon} name="plus" size=${16} />資格・科目を足す</button></div>`;
}

export function ProgressView({ s, toast, open }) {
  const t = today();
  // 選んだ科目は #/progress/<id> に持つ(戻るボタンで一覧へ)
  const id = decodeURIComponent(location.hash.split('/')[2] || '');
  const sub = s.subjects.find((x) => x.id === id);
  if (sub) {
    return html`<div><${SubjectCard} key=${sub.id} sub=${sub} s=${s} toast=${toast} open=${open} /></div>`;
  }
  const soon = (a, b) => (a.exam_date || a.start_date || '9').localeCompare(b.exam_date || b.start_date || '9') || (a.sort ?? 100) - (b.sort ?? 100);
  if (id === 'edit') return html`<${EditList} s=${s} t=${t} soon=${soon} toast=${toast} open=${open} />`;
  const part = (title, list, empty, add) => html`<section class="sec"><div class="sec-h"><h3>${title}</h3>${add && html`<button class="link" onClick=${() => open({ type: 'subject', status: add })}>＋ 足す</button>`}</div>
    ${list.length ? html`<div class="card list">${list.map((x) => html`<${QRow} key=${x.id} s=${s} sub=${x} t=${t} open=${open} onClick=${() => { location.hash = `#/progress/${encodeURIComponent(x.id)}`; }} />`)}</div>` : html`<p class="empty">${empty}</p>`}</section>`;
  const done = doneSubjects(s, t);
  const hobby = activeSubjects(s, t).filter((x) => isHobby(s, x.id));
  return html`<div>
    <a class="btn wide" href="#/progress/edit"><${Icon} name="pen" size=${16} />勉強中・これからを編集する</a>
    ${part('勉強中', activeSubjects(s, t).filter((x) => !isHobby(s, x.id)).sort(soon), s.loading ? '読み込み中…' : '「これから」の資格を開いて「勉強中」にすると、ここときょうの画面に出ます。', 'now')}
    ${part('これから取りたい', stashSubjects(s, t).sort(soon), '取りたい資格を足しておけます。', 'next')}
    ${done.length > 0 && part('合格・修了', done, '')}
    ${hobby.length > 0 && part('趣味', hobby, '')}
  </div>`;
}
