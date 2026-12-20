// 下から出る入力の窓
import React, { useEffect, useState } from 'react';
import { html, today, uuid, Sheet } from './core.js';
import * as store from './store.js';
import { lane, shortTitle, mmss, parseTime, fmtMin, itemState, STATE_LABEL, goalOf, chapterPassed } from './logic.js';
import { MODE } from './parts.js';
import { KIND } from './tracks.js';
import { bookPlace, WORDS } from './plan.js';
import { getPos, clearPos, speedOf, SPEEDS } from './player.js';
import { memoUrl, withMemo, howOf, waysText, parseWays, withSubjectWays, withTrackHow, PRESET_WAYS, waysOf } from './setup.js';

// 「ここまで」: 次にやる場所を選ぶ(動画は一覧から、本・サイトはページか題)
// 動画: 「最後に見ていた本」と「最後まで見た / 途中で止めた」から、次の場所を決める。
// プレーヤーで見ていたときは、その場所が最初から入っている
function guessLast(tr, md, pos) {
  const total = tr.items?.length || 0;
  const cur = Math.min(lane(tr, md).n || 1, total);
  const p = pos || getPos(tr, md);
  if (!p) return { last: cur, how: 'done', time: '', from: false };
  if (p.n > total) return { last: total, how: 'done', time: '', from: true };
  if (p.done) return { last: p.n, how: 'done', time: '', from: true };
  if ((p.t || 0) >= 5) return { last: p.n, how: 'mid', time: mmss(Math.floor(p.t)), from: true };
  // 次の本の頭にいる = その前の本までは見終わった
  return p.n > cur ? { last: p.n - 1, how: 'done', time: '', from: true } : { last: cur, how: 'done', time: '', from: false };
}

export function MoveSheet({ tr, mode, onClose, toast, s, pos }) {
  const items = tr.items || [];
  // 参考書は章とページ、金のフレーズは単語の番号で
  const words = WORDS[tr.id];
  const chapters = tr.kind === 'book' && !words ? s.subjects.find((x) => x.id === tr.subject_id)?.chapters || [] : [];
  const place = bookPlace(tr);
  const [ch, setCh] = useState(place.chapter || 1);
  const video = items.length > 0;
  const [m, setM] = useState(video ? mode : 'focus');
  const g0 = video ? guessLast(tr, m, pos) : {};
  const [last, setLast] = useState(g0.last || 1);
  const [how, setHow] = useState(g0.how || 'done');
  const [time, setTime] = useState(g0.time || '');
  const [auto, setAuto] = useState(!!g0.from);
  const [all, setAll] = useState(false);
  const [text, setText] = useState(words ? String(place.page || '') : '');
  const [note, setNote] = useState('');
  const [min, setMin] = useState('');
  const [busy, setBusy] = useState(false);
  const st = lane(tr, m);
  const cur = Math.min(st.n || 1, items.length || 1);
  const pickMode = (md) => { const g = guessLast(tr, md, null); setM(md); setLast(g.last); setHow(g.how); setTime(g.time); setAuto(g.from); setAll(false); };
  useEffect(() => { document.querySelector('.picklist .pick.on')?.scrollIntoView({ block: 'nearest' }); }, [m, all]);
  // 次の場所: 最後まで見た → 次の本の頭 / 途中で止めた → その本のその時間
  const n = how === 'done' ? last + 1 : last;
  const goal = n > items.length ? '全部見終わり' : `${n}本目${how === 'mid' && time.trim() ? ` ${time.trim()}` : ''}から`;
  const moved = Math.max(0, n - cur);
  // 一覧はふだん「今日のスタート」から少し先まで。全部出すと前にも戻せる
  const shown = all ? items : items.filter((x) => x.n >= cur && x.n <= Math.max(cur, last) + 5);
  const send = async () => {
    const a = { id: tr.id, note, mode: m };
    if (min !== '') a.minutes = Number(min);
    if (video) {
      a.next_n = n;
      const sec = how === 'mid' ? parseTime(time) : null;
      if (sec === undefined) { toast({ text: '時間は 9:50 のように入れてください' }); return; }
      if (sec) a.t = sec;
    } else if (words) {
      const no = Number(text.trim());
      if (!Number.isInteger(no) || no < 1 || no > words + 1) { toast({ text: `次の単語の番号を 1〜${words} で入れてください` }); return; }
      a.next_page = no; a.next_title = `No.${no}`;
    } else if (chapters.length) {
      const page = text.trim();
      if (page && !/^\d+$/.test(page)) { toast({ text: 'ページは数字で入れてください' }); return; }
      const c = chapters[ch - 1];
      a.next_title = c ? `${ch}章 ${c.name}${page ? ` p.${page}` : ''}` : `${ch}章 (全部読んだ)`;
      if (page) a.next_page = Number(page);
    } else if (/^\d+$/.test(text.trim())) a.next_page = Number(text.trim());
    else if (/^https?:\/\//.test(text.trim())) a.next_url = text.trim();
    else if (text.trim()) a.next_title = text.trim();
    else { toast({ text: '次にやるところを入れてください' }); return; }
    setBusy(true);
    try {
      const mv = await store.moveTrack(a);
      const r = mv.r;
      if (video) clearPos(tr.id, m);
      // 参考書は、前の章までに「読んだ」を付ける
      for (const c of chapters.slice(0, ch - 1)) {
        if (!s.marks.some((x) => x.subject_id === tr.subject_id && x.chapter_id === c.id && x.read_on)) await store.mark(tr.subject_id, c.id, 'read', true);
      }
      onClose();
      toast({ text: `${MODE[m]}は次「${shortTitle(r.next_title) || ''}」から${r.minutes ? `(${fmtMin(r.minutes)}を記録)` : ''}`,
        ...(video && mv.undo ? { undo: () => mv.undo().then(() => toast({ text: '取り消しました' })).catch((err) => toast({ text: err.message })) } : {}) });
    } catch (err) { setBusy(false); toast({ text: err.message }); }
  };
  return html`<${Sheet} title=${`${tr.name}：次はどこから？`} onClose=${onClose}>
    ${video && html`<div class="seg">${[['focus', '集中して見た'], ['listen', 'ながらで聞いた']].map(([k, l]) => html`<button key=${k} class=${m === k ? 'on' : ''} aria-pressed=${m === k} onClick=${() => pickMode(k)}>${l}</button>`)}</div>`}
    ${video && html`<div class="mv-start"><span>今日のスタート</span><b>${cur}本目${st.t ? ` ${mmss(st.t)}` : ''}</b><small>${shortTitle(items.find((x) => x.n === cur)?.title)}</small></div>`}
    ${video && auto && html`<p class="mv-auto">プレーヤーで見ていた場所を入れました。ちがうときは下で選び直してください。</p>`}
    ${video && html`<p class="mv-q">最後に見ていた動画は？</p>
      <div class="picklist mv-list">${!all && cur > 1 && html`<button class="pick more" onClick=${() => setAll(true)}><span class="num">↑</span><span class="grow">前の本も出す(戻したとき)</span></button>`}
        ${shown.map((it) => html`<button key=${it.n} class=${'pick' + (it.n === last ? ' on' : '') + (it.n < cur ? ' past' : '') + (it.n >= cur && it.n < last ? ' span' : '')} onClick=${() => { setLast(it.n); setAuto(false); }}>
          <span class="num">${it.n}</span><span class="grow">${shortTitle(it.title)}${it.n === cur ? html`<small class="pl-tag">スタート</small>` : ''}</span></button>`)}
        ${!all && Math.max(cur, last) + 5 < items.length && html`<button class="pick more" onClick=${() => setAll(true)}><span class="num">↓</span><span class="grow">もっと先の本も出す</span></button>`}</div>
      <div class="seg mv-how">${[['done', `${last}本目を最後まで見た`], ['mid', '途中で止めた']].map(([k, l]) => html`<button key=${k} class=${how === k ? 'on' : ''} aria-pressed=${how === k} onClick=${() => { setHow(k); setAuto(false); if (k === 'mid') setTimeout(() => document.getElementById('mv-time')?.focus(), 50); }}>${l}</button>`)}</div>`}
    ${video && how === 'mid' && html`<label class="form midtime">止めた時間(動画の下に出ている時間)<input id="mv-time" value=${time} onChange=${(e) => setTime(e.target.value)} placeholder="例：9:50(空なら頭から)" /></label>`}
    ${video && html`<p class="goal-line">今日 ${cur}本目 → ${how === 'mid' ? `${last}本目の途中` : `${last}本目まで`}${moved ? `(${moved}本進んだ)` : ''}<br />→ ${MODE[m]}の次は <b>${goal}</b></p>`}
    ${video
      ? null
      : words ? html`<div class="form"><label>次に覚える単語の番号<input type="number" inputmode="numeric" min="1" value=${text} onChange=${(e) => setText(e.target.value)} placeholder="例：121" /></label></div>`
      : chapters.length ? html`<div class="form"><p class="fine">次に読む章</p>
          <div class="chips wrap">${[...chapters.map((c, i) => [i + 1, `${i + 1}. ${c.name}`]), [chapters.length + 1, '全部読んだ']].map(([i, l]) => html`<button type="button" key=${i} class=${'chip' + (ch === i ? ' on' : '')} aria-pressed=${ch === i} onClick=${() => setCh(i)}>${l}</button>`)}</div>
          <label>ページ(なくてよい)<input type="number" inputmode="numeric" min="1" value=${text} onChange=${(e) => setText(e.target.value)} placeholder="例：45" /></label></div>`
      : html`<label class="form">次のページ・題・リンク<input value=${text} onChange=${(e) => setText(e.target.value)} placeholder="例：121(ページ)/ 第4回 / https://…" /></label>`}
    <div class="form">
      <label>かかった時間(分)。空なら測った分<input type="number" inputmode="numeric" min="0" value=${min} onChange=${(e) => setMin(e.target.value)} /></label>
      <label>ひとことメモ(なくてよい)<input value=${note} onChange=${(e) => setNote(e.target.value)} placeholder="例：係数のところがあやしい" /></label>
      <button class="btn primary" onClick=${send} disabled=${busy}>ここから続ける</button>
    </div>
  <//>`;
}

// YouTube から戻ってきたとき: どこまで見たかを1回で記録する(1本・2本・3本…を押すだけ)
export function BackSheet({ tr, mode, onClose, toast, open }) {
  const items = tr.items || [];
  const m = mode || tr.started_mode || 'focus';
  const cur = Math.min(lane(tr, m).n || 1, items.length || 1);
  const left = Math.max(0, items.length - cur + 1);
  const [busy, setBusy] = useState(false);
  const [mo, setMo] = useState({ n: cur, time: '', text: '' });
  const mins = tr.started_at ? Math.max(1, Math.round((Date.now() - new Date(tr.started_at).getTime()) / 60000)) : 0;
  // 見直したい所のメモ(入っていれば、記録と一緒に残す)
  const saveMemo = async () => {
    if (!mo.text.trim() && !mo.time.trim()) return;
    const sec = parseTime(mo.time);
    if (sec === undefined) throw new Error('時間は 9:50 のように入れてください');
    await store.savePref('study_setup', withMemo(store.getState(), tr.id, { id: uuid(), n: mo.n, t: sec || 0, text: mo.text.trim().slice(0, 100), day: today() }));
  };
  const go = async (k) => {
    setBusy(true);
    try {
      await saveMemo();
      const mv = await store.moveTrack({ id: tr.id, mode: m, next_n: cur + k, note: '' });
      clearPos(tr.id, m);
      onClose();
      toast({ text: `${k}本進めました。次は${cur + k > items.length ? '全部見終わり' : `${cur + k}本目`}から${mv.r.minutes ? `(${fmtMin(mv.r.minutes)}を記録)` : ''}`,
        ...(mv.undo ? { undo: () => mv.undo().then(() => toast({ text: '取り消しました' })).catch((err) => toast({ text: err.message })) } : {}) });
    } catch (err) { setBusy(false); toast({ text: err.message }); }
  };
  const quit = async () => {
    try { await store.stopTrack(tr.id, 0); onClose(); toast({ text: '記録せずにやめました' }); } catch (err) { toast({ text: err.message }); }
  };
  return html`<${Sheet} title=${`${tr.name}：どこまで見た？`} onClose=${onClose}>
    <div class="form">
      <p class="mv-auto">${mins ? `${fmtMin(mins)}たちました。` : ''}いまは <b>${cur}本目</b>から。何本見ましたか？</p>
      <div class="back-grid">${[1, 2, 3, 4, 5, 6].filter((k) => k <= Math.max(1, left)).map((k) => html`<button key=${k} class=${'btn' + (k === 1 ? ' primary' : '')} disabled=${busy} onClick=${() => go(k)}><b class="num">${k}本</b><small>${cur + k - 1}本目まで</small></button>`)}</div>
      <details class="back-memo"><summary>見直したい所をメモする(なくてよい)</summary>
        <div class="back-memo-b"><label>どの本？<select value=${mo.n} onChange=${(e) => setMo({ ...mo, n: Number(e.target.value) })}>${items.filter((x) => x.n >= cur && x.n < cur + 6).map((x) => html`<option key=${x.n} value=${x.n}>${x.n}本目 ${shortTitle(x.title).slice(0, 24)}</option>`)}</select></label>
          <label>時間(分からなければ空)<input value=${mo.time} onChange=${(e) => setMo({ ...mo, time: e.target.value })} placeholder="例：9:50" /></label>
          <label>ひとこと<input value=${mo.text} onChange=${(e) => setMo({ ...mo, text: e.target.value })} placeholder="例：係数のところ" /></label>
          <p class="fine">上の「◯本」を押すと、記録と一緒にメモも残ります。</p></div></details>
      <button class="btn" disabled=${busy} onClick=${() => { onClose(); open({ type: 'move', id: tr.id, mode: m }); }}>途中で止めた・ほかの本まで(くわしく入れる)</button>
      <button class="link" onClick=${onClose}>まだ見ている(あとで)</button>
      <button class="link" onClick=${quit}>見なかった(記録しないでやめる)</button>
    </div>
  <//>`;
}

// 進み具合のマスを押したとき
export function ItemSheet({ s, tr, n, onClose, toast, open }) {
  const it = tr.items.find((x) => x.n === n);
  if (!it) return null;
  const st = itemState(s, tr, it);
  const byQuiz = chapterPassed(s, tr.subject_id, it.chapter_id);
  const set = !!tr.mastered?.[n];
  const master = () => store.master(tr.id, n, !set).then(() => toast({ text: set ? '印を外しました' : '身についた印を付けました' })).catch((err) => toast({ text: err.message }));
  const jump = async (mode) => {
    try { await store.progressTrack({ id: tr.id, next_n: n, mode, quiet: true }); onClose(); toast({ text: `${MODE[mode]}は${n}本目からにしました` }); } catch (err) { toast({ text: err.message }); }
  };
  return html`<${Sheet} title=${`${n}本目`} onClose=${onClose}>
    <div class="form">
      <p class="pre">${it.title}</p>
      <p class="muted">今の状態：<b>${STATE_LABEL[st]}</b>${byQuiz ? '(章の問題で合格)' : ''}</p>
      ${it.url && html`<a class=${'btn' + (howOf(s, tr.id) === 'app' ? '' : ' primary')} href=${it.url} target="_blank" rel="noopener">YouTubeで開く</a>`}
      ${it.url && open && html`<button class=${'btn' + (howOf(s, tr.id) === 'app' ? ' primary' : '')} onClick=${() => open({ type: 'play', id: tr.id, mode: 'focus', n })}>アプリでこの動画から見る(${speedOf(tr)}倍)</button>`}
      ${!byQuiz && html`<button class=${'btn' + (set ? ' on' : '')} onClick=${master}>${set ? '✓ 身についた(押して外す)' : '身についた印を付ける'}</button>`}
      <button class="btn" onClick=${() => jump('focus')}>集中の「次はここ」にする</button>
      <button class="btn" onClick=${() => jump('listen')}>ながらの「次はここ」にする</button>
    </div>
  <//>`;
}

export function RecordSheet({ s, rec, subjectId, onClose, toast }) {
  const isNew = !rec;
  const [v, setV] = useState({ subject_id: rec?.subject_id || subjectId || s.subjects[0]?.id || '', day: rec?.day || today(), minutes: rec?.minutes || '', mode: rec?.mode || 'focus', note: rec?.note || '', way: rec?.way || '' });
  const up = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const save = async (e) => {
    e.preventDefault();
    const m = Number(v.minutes);
    if (!Number.isInteger(m) || m < 1 || m > 1440) { toast({ text: '1〜1440 の分で入れてください' }); return; }
    try {
      await store.record({ ...(rec || {}), id: rec?.id || uuid(), kind: 'daily', ...v, way: waysOf(s, v.subject_id).some((w) => w.name === v.way) ? v.way : '', minutes: m });
      onClose(); toast({ text: '保存しました' });
    } catch (err) { toast({ text: err.message }); }
  };
  const remove = async () => {
    try {
      await store.record({ ...rec, deleted: true });
      onClose(); toast({ text: '記録を消しました', undo: () => store.record({ ...rec, deleted: false }).catch((err) => toast({ text: err.message })) });
    } catch (err) { toast({ text: err.message }); }
  };
  return html`<${Sheet} title=${isNew ? '勉強時間を足す' : '記録を直す'} onClose=${onClose}>
    <form class="form" onSubmit=${save}>
      <label>科目<select value=${v.subject_id} onChange=${up('subject_id')}>${s.subjects.map((x) => html`<option key=${x.id} value=${x.id}>${x.name}</option>`)}</select></label>
      <div class="two"><label>日付<input type="date" max=${today()} value=${v.day} onChange=${up('day')} /></label><label>分<input type="number" inputmode="numeric" min="1" value=${v.minutes} onChange=${up('minutes')} /></label></div>
      ${waysOf(s, v.subject_id).length > 0 && html`<label>やり方<select value=${v.way || ''} onChange=${up('way')}><option value="">なし</option>${waysOf(s, v.subject_id).map((w) => html`<option key=${w.name} value=${w.name}>${w.name}</option>`)}</select></label>`}
      <div class="seg">${[['focus', '集中'], ['listen', 'ながら']].map(([k, l]) => html`<button type="button" key=${k} class=${v.mode === k ? 'on' : ''} aria-pressed=${v.mode === k} onClick=${() => setV({ ...v, mode: k })}>${l}</button>`)}</div>
      <label>ひとこと<input value=${v.note} onChange=${up('note')} /></label>
      <button class="btn primary">保存する</button>
      ${!isNew && html`<button type="button" class="btn danger" onClick=${remove}>この記録を消す</button>`}
    </form>
  <//>`;
}

export function GoalSheet({ s, onClose, toast }) {
  const [v, setV] = useState(goalOf(s));
  const save = async (e) => {
    e.preventDefault();
    const day = Number(v.day), week = Number(v.week);
    if (!(day >= 1 && day <= 1440 && week >= 1 && week <= 10080)) { toast({ text: '分の数を入れてください' }); return; }
    try { await store.savePref('study_goal', { day, week }); onClose(); toast({ text: '目標を変えました' }); } catch (err) { toast({ text: err.message }); }
  };
  return html`<${Sheet} title="勉強時間の目標" onClose=${onClose}>
    <form class="form" onSubmit=${save}>
      <label>1日(分)<input type="number" inputmode="numeric" min="1" value=${v.day} onChange=${(e) => setV({ ...v, day: e.target.value })} /></label>
      <label>1週間(分)<input type="number" inputmode="numeric" min="1" value=${v.week} onChange=${(e) => setV({ ...v, week: e.target.value })} /></label>
      <p class="fine">数えるのは集中して勉強した時間と、本の学びの時間です。</p>
      <button class="btn primary">保存する</button>
    </form>
  <//>`;
}

// 続きカードを足す・直す。動画は再生リストの URL を貼ると中身を読み込む(複数なら順につなぐ)
export function EditTrack({ tr, subjects, onClose, toast, s }) {
  const isNew = !tr.id;
  const [v, setV] = useState({ name: tr.name || '', subject_id: tr.subject_id || subjects[0]?.id || '', kind: tr.kind || 'video', source_url: tr.source_url || '' });
  const [how, setHow] = useState(() => (tr.id ? howOf(s, tr.id) : 'yt'));
  const [speed, setSpeedV] = useState(() => speedOf(tr));
  const [lists, setLists] = useState(null); // 読み込んだ再生リスト [{title, items, chapter_id}]
  const [busy, setBusy] = useState(false);
  const sub = subjects.find((x) => x.id === v.subject_id);
  const chapters = sub?.chapters || [];
  const up = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const fetchLists = async () => {
    const urls = v.source_url.split(/\s+/).filter(Boolean);
    if (!urls.length) { toast({ text: '再生リストの URL を貼ってください' }); return; }
    setBusy(true);
    try {
      const ls = await store.readPlaylists(urls);
      // 再生リストの数と章の数が同じなら、順に章を当てる
      setLists(ls.map((l, i) => ({ ...l, chapter_id: ls.length === chapters.length ? chapters[i].id : '' })));
      if (!v.name) setV({ ...v, name: ls[0].title });
    } catch (err) { toast({ text: err.message }); }
    setBusy(false);
  };
  const save = async (hidden = false) => {
    if (!v.name.trim()) { toast({ text: '名前を入れてください' }); return; }
    const a = { id: tr.id || `t${Date.now().toString(36)}`, subject_id: v.subject_id, name: v.name.trim(), kind: v.kind, source_url: v.source_url.trim(), sort: tr.sort ?? 100, hidden };
    if (lists) {
      let n = 0;
      a.items = lists.flatMap((l) => l.items.map((it) => ({ n: ++n, title: it.title, url: it.url, chapter_id: l.chapter_id || '' })));
      if (isNew) a.next_n = 1;
    } else if (isNew && v.kind !== 'video') {
      a.items = [];
    }
    try {
      await store.saveTrack(a);
      if (v.kind === 'video') {
        if (how !== howOf(s, a.id)) await store.savePref('study_setup', withTrackHow(s, a.id, how));
        if (speed !== speedOf(tr)) await store.setSpeed(a.id, speed);
      }
      onClose();
      toast({ text: hidden ? '一覧から外しました' : '保存しました' });
    } catch (err) { toast({ text: err.message }); }
  };
  return html`<${Sheet} title=${isNew ? '続きカードを足す' : tr.name} onClose=${onClose}>
    <div class="form">
      <div class="chips wrap">${Object.entries(KIND).map(([k, l]) => html`<button type="button" key=${k} class=${'chip' + (v.kind === k ? ' on' : '')} onClick=${() => setV({ ...v, kind: k })}>${l}</button>`)}</div>
      <label>科目<select value=${v.subject_id} onChange=${up('subject_id')}>${subjects.map((x) => html`<option key=${x.id} value=${x.id}>${x.name}</option>`)}</select></label>
      <label>名前<input value=${v.name} onChange=${up('name')} placeholder=${v.kind === 'video' ? '例：キズナアカリの音楽理論' : v.kind === 'book' ? '例：みんなが欲しかった FPの教科書' : v.kind === 'drill' ? '例：みんなが欲しかった FPの問題集' : '例：FP2級過去問道場'} /></label>
      <label>${v.kind === 'video' ? '再生リストの URL(いくつでも。順につなぎます)' : 'リンク(なくてよい)'}
        <textarea rows="3" value=${v.source_url} onChange=${up('source_url')} placeholder="https://www.youtube.com/playlist?list=…"></textarea></label>
      ${v.kind === 'video' && html`<div class="form-sec"><p class="fine">この動画の開き方</p>
        <div class="seg">${[['yt', 'YouTubeへ飛ぶ'], ['app', 'アプリの中で流す']].map(([k, l]) => html`<button type="button" key=${k} class=${how === k ? 'on' : ''} aria-pressed=${how === k} onClick=${() => setHow(k)}>${l}</button>`)}</div>
        ${how === 'app' ? html`<p class="fine">広告が出ます(iPhone・iPad は「広告なしにする」で Premium をつなげます)。速さは流す前に決められ、次の本でも変わりません。</p>
          <div class="chips wrap" role="group" aria-label="速さ">${SPEEDS.map((v2) => html`<button type="button" key=${v2} class=${'chip' + (speed === v2 ? ' on' : '')} aria-pressed=${speed === v2} onClick=${() => setSpeedV(v2)}>${v2}倍</button>`)}</div>`
          : html`<p class="fine">広告なしで見たいならこちら。速さは YouTube 側で選びます(戻ったとき「どこまで見た？」が出ます)。</p>`}</div>`}
      ${v.kind === 'video' && html`<button type="button" class="btn" onClick=${fetchLists} disabled=${busy}>${busy ? '読み込み中…' : isNew ? '再生リストを読み込む' : '再生リストを読み込み直す'}</button>`}
      ${lists && html`<div>${lists.map((l, i) => html`<div class="chrow" key=${l.list}><span class="grow">${l.title || l.list}<br /><span class="fine">${l.items.length}本</span></span>
        ${chapters.length > 0 && html`<select value=${l.chapter_id} aria-label="当てる章" onChange=${(e) => setLists(lists.map((x, j) => (j === i ? { ...x, chapter_id: e.target.value } : x)))}>
          <option value="">章なし</option>${chapters.map((c) => html`<option key=${c.id} value=${c.id}>${c.name}</option>`)}</select>`}</div>`)}
        <p class="fine">全${lists.reduce((a, l) => a + l.items.length, 0)}本。章を当てると、その章の動画を見終わったとき「読んだ」が付きます。</p></div>`}
      ${!isNew && tr.items?.length > 0 && !lists && html`<p class="fine">いまの中身：${tr.items.length}本(読み込み直しても、次の番号はそのまま)</p>`}
      <button class="btn primary" onClick=${() => save()} disabled=${busy || (isNew && v.kind === 'video' && !lists)}>保存する</button>
      ${!isNew && html`<button type="button" class="btn danger" onClick=${() => save(true)}>このカードを一覧から外す(記録は残る)</button>`}
    </div>
  <//>`;
}

export function EditSubject({ sub, onClose, toast, s }) {
  const isNew = !sub.id;
  const [v, setV] = useState({ name: sub.name || '', tag: sub.tag || '', kind: sub.kind || 'chapters', start_date: sub.start_date || '', exam_date: sub.exam_date || '', material: sub.material || '', chapters: (sub.chapters || []).map((c) => c.name).join('\n'), ways: waysText(waysOf(s, sub.id)) });
  const up = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const save = async (e, hidden = false) => {
    e?.preventDefault();
    if (!v.name.trim()) { toast({ text: '科目の名前を入れてください' }); return; }
    // 同じ名前の章は同じ番号のままにして、付けた印が消えないようにする
    const old = new Map((sub.chapters || []).map((c) => [c.name, c.id]));
    const used = new Set();
    const chapters = v.chapters.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((name) => {
      let id = old.get(name);
      if (!id || used.has(id)) id = uuid();
      used.add(id);
      return { id, name };
    });
    try {
      const id = sub.id || uuid();
      const ways = parseWays(v.ways);
      if (JSON.stringify(ways) !== JSON.stringify(waysOf(s, id))) await store.savePref('study_setup', withSubjectWays(s, id, ways));
      await store.saveSubject({ id, name: v.name.trim(), kind: v.kind, tag: v.tag, start_date: v.start_date, exam_date: v.exam_date, material: v.material, chapters, sort: sub.sort ?? 100, hidden });
      onClose();
      toast({ text: hidden ? `「${v.name}」を一覧から外しました` : '保存しました', ...(hidden ? { undo: () => store.saveSubject({ ...sub, hidden: false }).catch((err) => toast({ text: err.message })) } : {}) });
    } catch (err) { toast({ text: err.message }); }
  };
  return html`<${Sheet} title=${isNew ? '科目を足す' : sub.name} onClose=${onClose}>
    <form class="form" onSubmit=${save}>
      <label>科目の名前<input value=${v.name} onChange=${up('name')} placeholder="例：日商簿記2級" /></label>
      ${isNew && html`<div class="chips wrap">${[['chapters', '章を進める'], ['daily', '毎日少しずつ']].map(([k, l]) => html`<button type="button" key=${k} class=${'chip' + (v.kind === k ? ' on' : '')} onClick=${() => setV({ ...v, kind: k })}>${l}</button>`)}</div>`}
      <label>呼び名(集中①・長期など)<input value=${v.tag} onChange=${up('tag')} /></label>
      <div class="two"><label>始める日<input type="date" value=${v.start_date} onChange=${up('start_date')} /></label><label>目標日(受検日)<input type="date" value=${v.exam_date} onChange=${up('exam_date')} /></label></div>
      ${v.kind === 'chapters' && html`<label>章(1行に1つ。目次を貼れます)<textarea rows="9" value=${v.chapters} onChange=${up('chapters')}></textarea></label>`}
      <label>勉強のしかた(1行に1つ。後ろに1日の目安の分を入れられます)
        <textarea rows="4" value=${v.ways} onChange=${up('ways')} placeholder=${'例：\n動画 30\n単語 15\n文法 15'}></textarea></label>
      <div class="chips wrap" role="group" aria-label="やり方を足す">${PRESET_WAYS.filter((w) => !parseWays(v.ways).some((x) => x.name === w)).map((w) => html`<button type="button" key=${w} class="chip" onClick=${() => setV({ ...v, ways: (v.ways.trim() ? v.ways.trim() + '\n' : '') + w })}>＋${w}</button>`)}</div>
      <p class="fine">「きょう」の画面でこの科目の上に並び、押すとそのやり方で時間を測れます。記録にもやり方が付きます。</p>
      <label>教材<textarea rows="2" value=${v.material} onChange=${up('material')}></textarea></label>
      <button class="btn primary">保存する</button>
      ${!isNew && html`<button type="button" class="btn danger" onClick=${() => save(null, true)}>この科目を一覧から外す(記録は残る)</button>`}
    </form>
  <//>`;
}

