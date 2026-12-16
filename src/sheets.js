// 下から出る入力の窓
import React, { useEffect, useState } from 'react';
import { html, today, uuid, Sheet } from './core.js';
import * as store from './store.js';
import { lane, shortTitle, mmss, parseTime, fmtMin, itemState, STATE_LABEL, goalOf, chapterPassed } from './logic.js';
import { MODE } from './parts.js';
import { KIND } from './tracks.js';
import { bookPlace, WORDS } from './plan.js';

// 「ここまで」: 次にやる場所を選ぶ(動画は一覧から、本・サイトはページか題)
export function MoveSheet({ tr, mode, onClose, toast, s }) {
  const items = tr.items || [];
  // 参考書は章とページ、金のフレーズは単語の番号で
  const words = WORDS[tr.id];
  const chapters = tr.kind === 'book' && !words ? s.subjects.find((x) => x.id === tr.subject_id)?.chapters || [] : [];
  const place = bookPlace(tr);
  const [ch, setCh] = useState(place.chapter || 1);
  const video = items.length > 0;
  const [m, setM] = useState(video ? mode : 'focus');
  const start = (md) => Math.min((lane(tr, md).n || 1) + 1, items.length + 1);
  const [n, setN] = useState(() => start(video ? mode : 'focus'));
  const [time, setTime] = useState('');
  const [text, setText] = useState(words ? String(place.page || '') : '');
  const [note, setNote] = useState('');
  const [min, setMin] = useState('');
  const [busy, setBusy] = useState(false);
  // 動画は最初に「見終わった / 途中で止めた / 何本か進んだ」を選ぶ
  const [how, setHow] = useState(() => ((lane(tr, video ? mode : 'focus').n || 1) > items.length ? 'pick' : 'done'));
  useEffect(() => { if (how === 'pick') document.querySelector('.picklist .pick.on')?.scrollIntoView({ block: 'center' }); }, [m, how]);
  const pickMode = (md) => { setM(md); setN(start(md)); setHow('done'); setTime(''); };
  const cur = lane(tr, m).n || 1;
  const curItem = items.find((x) => x.n === cur);
  const pickHow = (h) => {
    setHow(h);
    if (h === 'done') { setN(start(m)); setTime(''); }
    if (h === 'mid') { setN(cur); setTimeout(() => document.getElementById('mv-time')?.focus(), 50); }
    if (h === 'pick') setN(start(m));
  };
  const goal = n > items.length ? '全部見終わり' : `${n}本目${time.trim() ? ` ${time.trim()}` : ''}から`;
  const send = async () => {
    const a = { id: tr.id, note, mode: m };
    if (min !== '') a.minutes = Number(min);
    if (video) {
      a.next_n = n;
      const sec = parseTime(time);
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
      const r = await store.progressTrack(a);
      // 参考書は、前の章までに「読んだ」を付ける
      for (const c of chapters.slice(0, ch - 1)) {
        if (!s.marks.some((x) => x.subject_id === tr.subject_id && x.chapter_id === c.id && x.read_on)) await store.mark(tr.subject_id, c.id, 'read', true);
      }
      onClose();
      toast({ text: `${MODE[m]}は次「${shortTitle(r.next_title) || ''}」から${r.minutes ? `(${fmtMin(r.minutes)}を記録)` : ''}` });
    } catch (err) { setBusy(false); toast({ text: err.message }); }
  };
  return html`<${Sheet} title=${`${tr.name}：次はどこから？`} onClose=${onClose}>
    ${video && html`<div class="seg">${[['focus', '集中して見た'], ['listen', 'ながらで聞いた']].map(([k, l]) => html`<button key=${k} class=${m === k ? 'on' : ''} aria-pressed=${m === k} onClick=${() => pickMode(k)}>${l}</button>`)}</div>`}
    ${video && cur <= items.length && html`<div class="howpick">
      <p class="fine">いま見ていたのは <b>${cur}本目</b>${curItem ? `「${shortTitle(curItem.title)}」` : ''}</p>
      ${[['done', `${cur}本目を最後まで見た`, `次は${Math.min(cur + 1, items.length + 1) > items.length ? '全部見終わり' : `${cur + 1}本目`}から`],
         ['mid', `${cur}本目の途中で止めた`, '止めた時間から続ける'],
         ['pick', '何本か進んだ・戻した', '一覧から次の1本を選ぶ']].map(([k, l, d]) => html`<button key=${k} class=${'howopt' + (how === k ? ' on' : '')} aria-pressed=${how === k} onClick=${() => pickHow(k)}>
        <i class="radio"></i><span class="grow"><b>${l}</b><small>${d}</small></span></button>`)}
    </div>`}
    ${video && how === 'mid' && html`<label class="form midtime">止めた時間(動画の下に出ている時間)<input id="mv-time" value=${time} onChange=${(e) => setTime(e.target.value)} placeholder="例：9:50(空なら頭から)" /></label>`}
    ${video && html`<p class="goal-line">→ ${MODE[m]}の次は <b>${goal}</b></p>`}
    ${video
      ? how === 'pick' && html`<div class="picklist">${items.map((it) => html`<button key=${it.n} class=${'pick' + (it.n === n ? ' on' : '') + (it.n < cur ? ' past' : '')} onClick=${() => setN(it.n)}>
          <span class="num">${it.n}</span><span class="grow">${shortTitle(it.title)}</span></button>`)}
          <button class=${'pick' + (n === items.length + 1 ? ' on' : '')} onClick=${() => setN(items.length + 1)}><span class="num">✓</span><span class="grow">全部終わった</span></button></div>`
      : words ? html`<div class="form"><label>次に覚える単語の番号<input type="number" inputmode="numeric" min="1" value=${text} onChange=${(e) => setText(e.target.value)} placeholder="例：121" /></label></div>`
      : chapters.length ? html`<div class="form"><p class="fine">次に読む章</p>
          <div class="chips wrap">${[...chapters.map((c, i) => [i + 1, `${i + 1}. ${c.name}`]), [chapters.length + 1, '全部読んだ']].map(([i, l]) => html`<button type="button" key=${i} class=${'chip' + (ch === i ? ' on' : '')} aria-pressed=${ch === i} onClick=${() => setCh(i)}>${l}</button>`)}</div>
          <label>ページ(なくてよい)<input type="number" inputmode="numeric" min="1" value=${text} onChange=${(e) => setText(e.target.value)} placeholder="例：45" /></label></div>`
      : html`<label class="form">次のページ・題・リンク<input value=${text} onChange=${(e) => setText(e.target.value)} placeholder="例：121(ページ)/ 第4回 / https://…" /></label>`}
    <div class="form">
      ${video && how === 'pick' && html`<label>その1本の途中から始めるなら時間(なければ空)<input value=${time} onChange=${(e) => setTime(e.target.value)} placeholder="例：9:50" /></label>`}
      <label>かかった時間(分)。空なら測った分<input type="number" inputmode="numeric" min="0" value=${min} onChange=${(e) => setMin(e.target.value)} /></label>
      <label>ひとことメモ(なくてよい)<input value=${note} onChange=${(e) => setNote(e.target.value)} placeholder="例：係数のところがあやしい" /></label>
      <button class="btn primary" onClick=${send} disabled=${busy}>ここから続ける</button>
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
      ${it.url && html`<a class="btn primary" href=${it.url} target="_blank" rel="noopener">この動画を開く</a>`}
      ${!byQuiz && html`<button class=${'btn' + (set ? ' on' : '')} onClick=${master}>${set ? '✓ 身についた(押して外す)' : '身についた印を付ける'}</button>`}
      <button class="btn" onClick=${() => jump('focus')}>集中の「次はここ」にする</button>
      <button class="btn" onClick=${() => jump('listen')}>ながらの「次はここ」にする</button>
    </div>
  <//>`;
}

export function RecordSheet({ s, rec, subjectId, onClose, toast }) {
  const isNew = !rec;
  const [v, setV] = useState({ subject_id: rec?.subject_id || subjectId || s.subjects[0]?.id || '', day: rec?.day || today(), minutes: rec?.minutes || '', mode: rec?.mode || 'focus', note: rec?.note || '' });
  const up = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const save = async (e) => {
    e.preventDefault();
    const m = Number(v.minutes);
    if (!Number.isInteger(m) || m < 1 || m > 1440) { toast({ text: '1〜1440 の分で入れてください' }); return; }
    try {
      await store.record({ ...(rec || {}), id: rec?.id || uuid(), kind: 'daily', ...v, minutes: m });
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
export function EditTrack({ tr, subjects, onClose, toast }) {
  const isNew = !tr.id;
  const [v, setV] = useState({ name: tr.name || '', subject_id: tr.subject_id || subjects[0]?.id || '', kind: tr.kind || 'video', source_url: tr.source_url || '' });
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

export function EditSubject({ sub, onClose, toast }) {
  const isNew = !sub.id;
  const [v, setV] = useState({ name: sub.name || '', tag: sub.tag || '', kind: sub.kind || 'chapters', start_date: sub.start_date || '', exam_date: sub.exam_date || '', material: sub.material || '', chapters: (sub.chapters || []).map((c) => c.name).join('\n') });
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
      await store.saveSubject({ id: sub.id || uuid(), name: v.name.trim(), kind: v.kind, tag: v.tag, start_date: v.start_date, exam_date: v.exam_date, material: v.material, chapters, sort: sub.sort ?? 100, hidden });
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
      <label>教材<textarea rows="2" value=${v.material} onChange=${up('material')}></textarea></label>
      <button class="btn primary">保存する</button>
      ${!isNew && html`<button type="button" class="btn danger" onClick=${() => save(null, true)}>この科目を一覧から外す(記録は残る)</button>`}
    </form>
  <//>`;
}

