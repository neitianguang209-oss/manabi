// 進み具合: どこまで進んだか(聞いた・見た)と、どこが身についたかを分けて見せる
import React, { useState } from 'react';
import { html, today, uuid, daysBetween, dateShort, Fold } from './core.js';
import { Icon } from './icons.js';
import * as store from './store.js';
import { PASS, MASTER, paceOf, countStates, itemState, chapterPassed, STATE_LABEL, colorOf, moved, fmtMin, mmss } from './logic.js';
import { memosOf, memoUrl, withMemo, withoutMemo, howOf } from './setup.js';
import { ProgLine, KIND } from './tracks.js';
import { Countdown } from './parts.js';
import { activeSubjects, stashSubjects } from './plan.js';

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

// 勉強ノート: 教材ごとの「いつ・どこからどこまで・何分・メモ」(読書記録の読書ノートと同じ見せ方)
function Notebook({ s, tr }) {
  const logs = s.logs.filter((l) => l.track_id === tr.id);
  if (!logs.length) return null;
  const days = [];
  logs.forEach((l) => { const g = days.at(-1); if (g && g.day === l.day) g.list.push(l); else days.push({ day: l.day, list: [l] }); });
  return html`<${Fold} id=${'note-' + tr.id} title="勉強ノート" count=${`${days.length}日`} open=${false}>
    <ol class="nb">${days.slice(0, 20).map((g) => html`<li key=${g.day}><span class="nb-d">${md(g.day)}</span><div class="grow">
      ${g.list.map((l) => html`<p key=${l.id}><span class=${'mtag ' + (l.mode === 'listen' ? 'listen' : 'focus')}>${l.mode === 'listen' ? 'ながら' : '集中'}</span>${moved(tr, l) || '時間だけ'}${l.minutes ? html` <span class="fine-in num">${fmtMin(l.minutes)}</span>` : ''}
        ${l.note && html`<span class="nb-note">「${l.note}」</span>`}</p>`)}</div></li>`)}</ol>
  <//>`;
}

function SubjectCard({ sub, s, toast, open }) {
  const t = today();
  const marks = new Map(s.marks.filter((m) => m.subject_id === sub.id).map((m) => [m.chapter_id, m]));
  const tracks = s.tracks.filter((x) => x.subject_id === sub.id && x.items?.length);
  const mats = s.tracks.filter((x) => x.subject_id === sub.id);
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
      <div class="grow">${sub.tag && html`<span class="tag tc">${sub.tag}</span>`}<h2>${sub.name}</h2></div>
      ${sub.exam_date && html`<${Countdown} sub=${sub} t=${t} daysBetween=${daysBetween} />`}
    </div>
    ${(items > 0 || total > 0) && html`<div class="trio">
      ${items > 0 && html`<div><span>見た</span><b class="num">${all.seen + all.mastered}<small>/${items}本</small></b></div>`}
      ${items > 0 && html`<div><span>聞いただけ</span><b class="num">${all.heard}<small>本</small></b></div>`}
      ${total > 0 && html`<div><span>身についた章</span><b class="num">${got}<small>/${total}</small></b></div>`}
    </div>`}
    ${p && p.left >= 0 && html`<p class=${'pace' + (p.late ? ' late' : '')}>${p.rest === 0 ? '全部の章を解き終わりました。過去問で仕上げ' : html`${p.notYet ? `${md(sub.start_date)}から` : ''}1週間に <b>${p.perWeek}章</b> 解けば間に合います(残り${p.rest}章)${p.late ? `。予定より${p.late}章おくれ` : ''}`}</p>`}
    ${mats.map((tr) => html`<div class="pmat" key=${tr.id}><h3 class="study-h"><span class="tag">${KIND[tr.kind] || '動画'}</span>${tr.name}</h3>
      <${ProgLine} s=${s} tr=${tr} />
      ${tr.items?.length > 0 && html`<${ItemMap} s=${s} sub=${sub} tr=${tr} open=${open} />`}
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
    ${sub.material && html`<p class="fine">教材：${sub.material}</p>`}
    <button class="link" onClick=${() => open({ type: 'subject', id: sub.id })}>章・目標日を直す</button>
  </section>`;
}

export function ProgressView({ s, toast, open }) {
  const [pick, setPick] = useState('');
  const t = today();
  const active = activeSubjects(s, t);
  const stash = stashSubjects(s, t);
  const sub = s.subjects.find((x) => x.id === pick) || active[0] || s.subjects[0];
  const chip = (x) => html`<button key=${x.id} class=${'chip' + (x.id === sub?.id ? ' on' : '')} style=${{ '--tc': colorOf(s, x.id) }} aria-pressed=${x.id === sub?.id} onClick=${() => setPick(x.id)}>${x.name}</button>`;
  return html`<div>
    <div class="chips wrap" role="group" aria-label="科目">${active.map(chip)}</div>
    <div class="legend states"><span class="leg"><i class="masu st-none"></i>まだ</span><span class="leg"><i class="masu st-heard"></i>聞いただけ</span><span class="leg"><i class="masu st-seen"></i>集中で見た</span><span class="leg"><i class="masu st-mastered">✓</i>身についた</span></div>
    ${sub ? html`<${SubjectCard} key=${sub.id} sub=${sub} s=${s} toast=${toast} open=${open} />` : html`<p class="empty">${s.loading ? '読み込み中…' : '科目がありません。'}</p>`}
    ${stash.length > 0 && html`<${Fold} id="stash-progress" title="積んでおく置き場" count=${stash.length} open=${false}><div class="chips wrap">${stash.map(chip)}</div><//>`}
    <button class="btn wide" onClick=${() => open({ type: 'subject' })}><${Icon} name="plus" size=${16} />科目を足す</button>
  </div>`;
}
