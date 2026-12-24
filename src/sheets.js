// 下から出る入力の窓
import React, { useState } from 'react';
import { html, today, uuid, Sheet, Frame, daysBetween, dateJa } from './core.js';
import * as store from './store.js';
import { itemState, STATE_LABEL, goalOf, chapterPassed, fmtSec, mmss, labelOf, playsOf } from './logic.js';
import { REVIEW_DAYS } from './plan.js';
import { MODE, startTrack, runningList } from './parts.js';
import { Switcher, TimePick, DayPick, DayRecords } from './record.js';
import { bookOf, withBook, findByIsbn, normalizeIsbn } from './book.js';
import { CoverPick } from './cover.js';
import { KIND } from './tracks.js';
import { speedOf, SPEEDS, vidOf } from './player.js';
import { TopicPick, isLoose } from './topic.js';
import { howOf, waysText, parseWays, withSubjectWays, withStatus, PRESET_WAYS, waysOf } from './setup.js';
import { NATIVE } from './native.js';

// 進み具合のマスを押したとき
export function ItemSheet({ s, tr, n, mode = 'focus', onClose, toast, open }) {
  const it = tr.items.find((x) => x.n === n);
  if (!it) return null;
  const st = itemState(s, tr, it);
  const byQuiz = chapterPassed(s, tr.subject_id, it.chapter_id);
  const set = !!tr.mastered?.[n];
  const inApp = NATIVE && open && howOf(s, tr.id) === 'app'; // 専用アプリは、集中もながらもアプリの中で流す
  const master = () => store.master(tr.id, n, !set).then(() => toast({ text: set ? '印を外しました' : '身についた印を付けました' })).catch((err) => toast({ text: err.message }));
  const jump = async (mode) => {
    try { await store.progressTrack({ id: tr.id, next_n: n, mode, quiet: true }); onClose(); toast({ text: `${MODE[mode]}は${labelOf(tr, n).text}からにしました` }); } catch (err) { toast({ text: err.message }); }
  };
  // この動画から流す: ながらは「次はここ」も動かす。集中は見直しかもしれないので場所は動かさない
  const begin = async (md) => {
    onClose();
    if (md === 'listen') { try { await store.progressTrack({ id: tr.id, next_n: n, mode: md, quiet: true }); } catch { /* 場所は記録するときに直せる */ } }
    startTrack(tr, md, toast);
    open({ type: 'timer', key: tr.id });
  };
  return html`<${Sheet} title=${labelOf(tr, n).text} onClose=${onClose}>
    <div class="form">
      <p class="pre">${it.title}</p>
      <p class="fine">${n}/${tr.items.length}本目 ・ ${it.d ? `${mmss(it.d)} ・ ` : ''}<b>${STATE_LABEL[st]}</b>${byQuiz ? '(章の問題で合格)' : ''}${playsOf(tr, n) ? html` ・ これまで <b>${playsOf(tr, n)}回</b>` : ''}</p>
      ${it.url && html`<div class="btnrow">${[['focus', '集中して見る'], ['listen', 'ながらで聞く']].map(([k, l]) => (inApp ? html`<button key=${k} class=${'btn' + (mode === k ? ' primary' : '')} onClick=${() => open({ type: 'play', id: tr.id, mode: k, n })}>${l}</button>` : html`<a key=${k} class=${'btn' + (mode === k ? ' primary' : '')} href=${it.url} target="_blank" rel="noopener" onClick=${() => begin(k)}>${l}</a>`))}</div>`}
      ${it.url && open && !inApp && html`<button class="btn" onClick=${() => open({ type: 'play', id: tr.id, mode: 'focus', n })}>アプリでこの動画から見る(${speedOf(tr)}倍)</button>`}
      ${!byQuiz && html`<button class=${'btn' + (set ? ' on' : '')} onClick=${master}>${set ? '身についた(押して外す)' : '身についた印を付ける'}</button>`}
      <button class="btn" onClick=${() => jump('focus')}>集中の「次はここ」にする</button>
      <button class="btn" onClick=${() => jump('listen')}>ながらの「次はここ」にする</button>
      ${isLoose(tr) && st === 'none' && open && html`<button class="btn" onClick=${() => open({ type: 'topic', id: tr.id, n })}>分類を移す・この動画を外す</button>`}
    </div>
  <//>`;
}

// 教材なしの記録を足す・教材なしのタイマーを終える(直すのは fix.js)
export function RecordSheet({ s, subjectId, mode, pick, timer, day0, onClose, toast, open }) {
  // タイマーを終えるとき: 測った時間を秒まで入れておき、保存したらタイマーを止める
  const [run] = useState(() => { const x = timer ? runningList(s).find((r) => r.timer) : null; return x ? { ...x.timer, sec: Math.min(86400, Math.max(1, Math.round(x.ms() / 1000))) } : null; });
  const [v, setV] = useState({ subject_id: run?.subject_id || subjectId || s.subjects[0]?.id || '', day: day0 || today(), mode: run?.mode || mode || 'focus', note: '', way: run?.way || '' });
  const [sec, setSec] = useState(null);
  const up = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const save = async (e) => {
    e.preventDefault();
    const secs = sec ?? run?.sec ?? 0;
    if (!secs) { toast({ text: '時間を入れてください' }); return; }
    try {
      await store.record({ id: uuid(), kind: 'daily', ...v, way: waysOf(s, v.subject_id).some((w) => w.name === v.way) ? v.way : '', secs, minutes: Math.max(1, Math.round(secs / 60)) });
      if (run) store.setTimer(null);
      onClose(); toast({ text: `${fmtSec(secs)}を記録しました` });
    } catch (err) { toast({ text: err.message }); }
  };
  return html`<${Sheet} title=${run ? '勉強終了' : '記録する'} onClose=${onClose}>
    ${pick && html`<${Switcher} s=${s} id="" mode=${v.mode} day=${day0} open=${open} />`}
    <form class="form" onSubmit=${save}>
      <label>科目<select value=${v.subject_id} onChange=${up('subject_id')}>${s.subjects.map((x) => html`<option key=${x.id} value=${x.id}>${x.name}</option>`)}</select></label>
      <${TimePick} auto=${run?.sec || 0} note=${run ? '測った時間' : ''} value=${sec} onChange=${setSec} />
      <${DayPick} day=${v.day} onChange=${(d) => setV({ ...v, day: d })} />
      ${waysOf(s, v.subject_id).length > 0 && html`<label>やり方<select value=${v.way || ''} onChange=${up('way')}><option value="">なし</option>${waysOf(s, v.subject_id).map((w) => html`<option key=${w.name} value=${w.name}>${w.name}</option>`)}</select></label>`}
      <div class="seg">${[['focus', '集中'], ['listen', 'ながら']].map(([k, l]) => html`<button type="button" key=${k} class=${v.mode === k ? 'on' : ''} aria-pressed=${v.mode === k} onClick=${() => setV({ ...v, mode: k })}>${l}</button>`)}</div>
      <label>ひとこと<input value=${v.note} onChange=${up('note')} /></label>
      <button class="btn primary">保存する</button>
    </form>
    ${!run && html`<${DayRecords} s=${s} day=${v.day} open=${open} />`}
  <//>`;
}

// 今日から n か月後の同じ日(その日がない月は月末)
const monthsLater = (n) => {
  const [y, m, d] = today().split('-').map(Number);
  const last = new Date(Date.UTC(y, m + n, 0)).getUTCDate();
  return new Date(Date.UTC(y, m - 1 + n, Math.min(d, last))).toISOString().slice(0, 10);
};
// 目標日: 1回押すか、日付を選ぶ。その場で残り日数が出る
export function DateQuick({ value, onChange }) {
  const left = value ? daysBetween(today(), value) : null;
  return html`<div class="dq"><label>目標日(受ける日)<input type="date" value=${value || ''} onChange=${(e) => onChange(e.target.value)} /></label>
    <div class="chips wrap" role="group" aria-label="すぐ選ぶ">${[[1, '1か月後'], [2, '2か月後'], [3, '3か月後'], [6, '半年後'], [12, '1年後']].map(([n, l]) => html`<button type="button" key=${n} class=${'chip' + (value === monthsLater(n) ? ' on' : '')} onClick=${() => onChange(monthsLater(n))}>${l}</button>`)}</div>
    ${left != null && html`<p class="dq-r">${left > 0 ? html`${dateJa(value)}まで あと<b class="num">${left}</b>日` : left === 0 ? '今日が目標日です' : `${-left}日過ぎています`}</p>`}</div>`;
}
export function ExamSheet({ s, sub, onClose, toast }) {
  const [d, setD] = useState(sub.exam_date || '');
  const left = d ? daysBetween(today(), d) : null;
  const tr = s.tracks.find((x) => x.subject_id === sub.id && x.kind === 'video' && x.items?.length);
  const rest = tr ? Math.max(0, tr.items.length - (tr.next_n || 1) + 1) : 0;
  const days = left - REVIEW_DAYS;
  const put = async (v) => {
    try {
      await store.saveSubject({ ...sub, exam_date: v || '', hidden: false });
      onClose();
      toast({ text: v ? `目標日を${dateJa(v)}にしました` : '目標日を外しました', undo: () => store.saveSubject({ ...sub, exam_date: sub.exam_date || '', hidden: false }).catch((err) => toast({ text: err.message })) });
    } catch (err) { toast({ text: err.message }); }
  };
  return html`<${Sheet} title=${`${sub.name}の目標日`} onClose=${onClose}>
    <form class="form" onSubmit=${(e) => { e.preventDefault(); if (d) put(d); else toast({ text: '日付を選んでください' }); }}>
      <${DateQuick} value=${d} onChange=${setD} />
      ${rest > 0 && left > 0 && html`<p class="hint">${days > 0 ? html`動画は残り${rest}本。<b>1日${Math.ceil(rest / days)}本</b>なら、過去問の2週間を残して見終わります。` : html`動画は残り${rest}本。過去問の2週間を残せないので、<b>1日${Math.ceil(rest / left)}本</b>で目標日ちょうどです。`}</p>`}
      <button class="btn primary">この日にする</button>
      ${sub.exam_date && html`<button type="button" class="btn" onClick=${() => put('')}>目標日を外す</button>`}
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
      <p class="fine">数えるのは集中した時間だけです。ながら・趣味・読書は入りません。</p>
      <button class="btn primary">保存する</button>
    </form>
  <//>`;
}

// 続きカードを足す・直す。動画は再生リストの URL を貼ると中身を読み込む(複数なら順につなぐ)
export function EditTrack({ tr, subjects, subjectId, onClose, toast, s, page }) {
  const isNew = !tr.id;
  const [topic, setTopic] = useState(tr.topic || '');
  const [v, setV] = useState({ name: tr.name || '', subject_id: tr.subject_id || subjectId || subjects[0]?.id || '', kind: tr.kind || 'video', source_url: tr.source_url || '' });
  const [how, setHow] = useState(() => (tr.id ? howOf(s, tr.id) : NATIVE ? 'app' : 'yt'));
  const [speed, setSpeedV] = useState(() => speedOf(tr));
  const [lists, setLists] = useState(null); // 読み込んだ再生リスト [{title, items, chapter_id}]
  const [bk, setBk] = useState(() => ({ isbn: '', pages: '', cover: '', ...(tr.id ? bookOf(s, tr.id) : {}) }));
  const lookIsbn = async () => {
    const isbn = normalizeIsbn(bk.isbn);
    if (!isbn) { toast({ text: 'ISBN は 978 から始まる13けたです' }); return; }
    setBusy(true);
    const b = await findByIsbn(isbn).catch(() => null);
    setBusy(false);
    if (!b) { toast({ text: '見つかりませんでした' }); return; }
    setBk((x) => ({ ...x, ...b, pages: x.pages || b.pages || '' }));
  };
  const [busy, setBusy] = useState(false);
  const sub = subjects.find((x) => x.id === v.subject_id);
  const chapters = sub?.chapters || [];
  const up = (k) => (e) => setV({ ...v, [k]: e.target.value });
  const [more, setMore] = useState(''); // いまの教材に足す動画の URL
  const addMore = async () => {
    const urls = more.split(/\s+/).filter(Boolean);
    setBusy(true);
    try {
      const have = new Set((tr.items || []).map((x) => vidOf(x.url)));
      const add = (await store.readPlaylists(urls)).flatMap((l) => l.items).filter((x) => !have.has(vidOf(x.url)) && have.add(vidOf(x.url)));
      if (!add.length) { toast({ text: 'もう全部入っています' }); setBusy(false); return; }
      const items = [...(tr.items || []), ...add].map((x, i) => ({ chapter_id: '', ...x, n: i + 1 }));
      await store.saveTrack({ id: tr.id, subject_id: tr.subject_id, name: tr.name, kind: tr.kind, sort: tr.sort ?? 100, hidden: false, items, source_url: [tr.source_url, ...urls].filter(Boolean).join('\n') });
      onClose(); toast({ text: `${add.length}本足しました(全部で${items.length}本)` });
    } catch (err) { toast({ text: err.message }); setBusy(false); }
  };
  const fetchLists = async () => {
    const urls = v.source_url.split(/\s+/).filter(Boolean);
    if (!urls.length) { toast({ text: 'YouTube の URL を貼ってください' }); return null; }
    setBusy(true);
    try {
      const ls = await store.readPlaylists(urls);
      // 再生リストの数と章の数が同じなら、順に章を当てる
      const got = ls.map((l, i) => ({ ...l, chapter_id: ls.length === chapters.length && !ls.some((x) => x.single) ? chapters[i].id : '' }));
      const name = v.name.trim() || (ls.length > 1 && ls.every((x) => x.single) ? `${sub?.name || ''}の動画` : ls[0].title);
      setLists(got);
      if (!v.name.trim()) setV({ ...v, name });
      setBusy(false);
      return { got, name };
    } catch (err) { toast({ text: err.message }); }
    setBusy(false);
    return null;
  };
  const save = async (hidden = false) => {
    // 新しい動画は、読み込んでいなければここで読み込んで、そのまま保存する
    const auto = isNew && v.kind === 'video' && !lists ? await fetchLists() : null;
    if (isNew && v.kind === 'video' && !lists && !auto) return;
    const use = lists || auto?.got;
    const name = (v.name.trim() || auto?.name || '').slice(0, 80);
    if (!name) { toast({ text: '名前を入れてください' }); return; }
    const a = { id: tr.id || `t${Date.now().toString(36)}`, subject_id: v.subject_id, name, kind: v.kind, source_url: v.source_url.trim(), sort: tr.sort ?? 100, hidden, ...(v.kind === 'video' ? { topic: topic.trim() } : {}) };
    if (use) {
      let n = 0;
      a.items = use.flatMap((l) => l.items.map((it) => ({ n: ++n, title: it.title, url: it.url, ...(it.d ? { d: it.d } : {}), chapter_id: l.chapter_id || '' })));
      if (isNew) a.next_n = 1;
    } else if (isNew && v.kind !== 'video') {
      a.items = [];
    }
    try {
      await store.saveTrack(a);
      if (!isNew && v.kind !== 'video' && v.kind !== 'web') {
        const nb = { ...(bookOf(s, a.id) || {}), isbn: normalizeIsbn(bk.isbn) || '', pages: Number(bk.pages) || 0, cover: await store.putCover(a.id, bk.cover), author: bk.author || '', publisher: bk.publisher || '' };
        if (JSON.stringify(nb) !== JSON.stringify(bookOf(s, a.id) || {})) await store.savePref('study_setup', withBook(store.getState(), a.id, nb));
      }
      if (v.kind === 'video') {
        if (how !== howOf(s, a.id)) await store.setHow(a.id, how);
        if (speed !== speedOf(tr)) await store.setSpeed(a.id, speed);
      }
      onClose(a.id);
      toast({ text: hidden ? '一覧から外しました' : isNew ? `「${name}」を登録しました` : '保存しました', ...(hidden ? { undo: () => store.saveTrack({ ...a, hidden: false }).catch((err) => toast({ text: err.message })) } : {}) });
    } catch (err) { toast({ text: err.message }); }
  };
  const subjectBox = html`<label key="subject">科目<select value=${v.subject_id} onChange=${up('subject_id')}>${subjects.map((x) => html`<option key=${x.id} value=${x.id}>${x.name}</option>`)}</select></label>`;
  const nameBox = html`<label key="name">名前${isNew && v.kind === 'video' ? '(空なら動画の題)' : ''}<input value=${v.name} onChange=${up('name')} placeholder=${v.kind === 'video' ? '例：英語フレーズの聞き流し' : v.kind === 'book' ? '例：みんなが欲しかった FPの教科書' : v.kind === 'drill' ? '例：みんなが欲しかった FPの問題集' : '例：FP2級過去問道場'} /></label>`;
  const urlBox = html`<label key="url">${v.kind === 'video' ? 'YouTube の URL(動画か再生リスト。いくつでも)' : 'リンク(なくてよい)'}
        <textarea rows=${v.kind === 'video' ? 3 : 1} value=${v.source_url} onChange=${up('source_url')} placeholder=${v.kind === 'video' ? 'https://youtu.be/…' : 'https://…'}></textarea></label>`;
  return html`<${Frame} page=${page} title=${isNew ? '教材を登録' : '教材を直す'} onClose=${onClose}>
    <div class="form">
      ${!isNew && html`<label>種類<select value=${v.kind} onChange=${up('kind')}>${Object.entries(KIND).map(([k, l]) => html`<option key=${k} value=${k}>${l}</option>`)}</select></label>`}
      ${!isNew && v.kind === 'video' && html`<div class="form-sec"><label>この教材に動画を足す<textarea rows="2" value=${more} onChange=${(e) => setMore(e.target.value)} placeholder="動画か再生リストの URL(いくつでも)"></textarea></label>
        <button type="button" class="btn wide" disabled=${busy || !more.trim()} onClick=${addMore}>${busy ? '読み込み中…' : '足す(いまの続きはそのまま)'}</button></div>`}
      ${isNew && v.kind === 'video' ? [urlBox, nameBox, subjectBox] : isNew ? [nameBox, urlBox, subjectBox] : [subjectBox, nameBox, urlBox]}
      ${v.kind === 'video' && html`<${TopicPick} key=${v.subject_id} s=${s} sid=${v.subject_id} value=${topic} onChange=${setTopic} />`}
      ${!isNew && (v.kind === 'book' || v.kind === 'drill') && html`<div class="form-sec">
        <${CoverPick} b=${bk} onPick=${(cover) => setBk((x) => ({ ...x, cover }))} toast=${toast} busy=${busy} />
        <div class="row-in"><input value=${bk.isbn} inputmode="numeric" onChange=${(e) => setBk({ ...bk, isbn: e.target.value })} placeholder="ISBN(本の裏の978…)" aria-label="ISBN" /><button type="button" class="btn" disabled=${busy} onClick=${lookIsbn}>表紙を出す</button></div>
        <label>ページ数<input type="number" inputmode="numeric" value=${bk.pages || ''} onChange=${(e) => setBk({ ...bk, pages: e.target.value })} placeholder="進み具合の帯に使います" /></label></div>`}
      ${v.kind === 'video' && html`<div class="form-sec"><p class="fine">この動画の開き方</p>
        <div class="seg">${[['yt', 'YouTubeへ飛ぶ'], ['app', 'アプリの中で流す']].map(([k, l]) => html`<button type="button" key=${k} class=${how === k ? 'on' : ''} aria-pressed=${how === k} onClick=${() => setHow(k)}>${l}</button>`)}</div>
        ${how === 'app' ? html`<p class="fine">最初から決めた速さで流れ、止めた場所も自動で入ります。Premium が届かない端末では広告が出ます。</p>
          <div class="chips wrap" role="group" aria-label="速さ">${SPEEDS.map((v2) => html`<button type="button" key=${v2} class=${'chip' + (speed === v2 ? ' on' : '')} aria-pressed=${speed === v2} onClick=${() => setSpeedV(v2)}>${v2}倍</button>`)}</div>`
          : html`<p class="fine">戻ってきたときに「どこまで見た？」が出ます。</p>`}</div>`}
      ${v.kind === 'video' && html`<button type="button" class="btn" onClick=${fetchLists} disabled=${busy}>${busy ? '読み込み中…' : isNew ? '先に中身を確かめる' : '上の URL を全部読み込み直す'}</button>`}
      ${lists && html`<div>${lists.map((l, i) => html`<div class="chrow" key=${l.list}><span class="grow">${l.title || l.list}<br /><span class="fine">${l.items.length}本</span></span>
        ${chapters.length > 0 && !l.single && html`<select value=${l.chapter_id} aria-label="当てる章" onChange=${(e) => setLists(lists.map((x, j) => (j === i ? { ...x, chapter_id: e.target.value } : x)))}>
          <option value="">章なし</option>${chapters.map((c) => html`<option key=${c.id} value=${c.id}>${c.name}</option>`)}</select>`}</div>`)}
        <p class="fine">全${lists.reduce((a, l) => a + l.items.length, 0)}本。章を当てると、その章の動画を見終わったとき「読んだ」が付きます。</p></div>`}
      ${!isNew && tr.items?.length > 0 && !lists && html`<p class="fine">いまの中身：${tr.items.length}本(読み込み直しても、次の番号はそのまま)</p>`}
      <button class="btn primary" onClick=${() => save()} disabled=${busy}>${busy ? '読み込み中…' : isNew ? '登録する' : '保存する'}</button>
      ${!isNew && html`<button type="button" class="btn danger" onClick=${() => save(true)}>この教材を一覧から外す(記録は残る)</button>`}
    </div>
  <//>`;
}

// よく言われる合格までの勉強時間の目安(入れるときの例として出すだけ)
const HOURS_HINT = { FP2: '例：150(FP2級の目安)', 'FP1': '例：450', 簿記2: '例：250(簿記2級の目安)', 簿記3: '例：100', ITパスポート: '例：100', 中小企業診断士: '例：1000', TOEIC: '例：200' };
const PRESET_SUBJECTS = ['TOEIC', '英検', '簿記2級', '簿記3級', 'ITパスポート', '基本情報技術者', 'FP1級', '中小企業診断士', '宅建', 'MOS', '統計検定2級', 'ウェブ解析士'];
export function EditSubject({ sub, onClose, toast, s, first }) {
  const isNew = !sub.id;
  const [status, setStatus] = useState(first || 'next');
  const [v, setV] = useState({ name: sub.name || '', tag: sub.tag || '', kind: sub.kind || 'chapters', start_date: sub.start_date || '', exam_date: sub.exam_date || '', material: sub.material || '', chapters: (sub.chapters || []).map((c) => c.name).join('\n'), ways: waysText(waysOf(s, sub.id)), hours: String(s.prefs?.study_setup?.subjects?.[sub.id]?.hours || '') });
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
      if (JSON.stringify(ways) !== JSON.stringify(waysOf(s, id))) await store.savePref('study_setup', withSubjectWays(store.getState(), id, ways));
      const hours = Math.min(3000, Math.max(0, Math.round(Number(v.hours) || 0)));
      if (hours !== (Number(s.prefs?.study_setup?.subjects?.[id]?.hours) || 0)) {
        const cur = store.getState().prefs?.study_setup || {};
        await store.savePref('study_setup', { ...cur, subjects: { ...cur.subjects, [id]: { ...cur.subjects?.[id], hours } } });
      }
      if (isNew) await store.savePref('study_setup', withStatus(store.getState(), id, status));
      await store.saveSubject({ id, name: v.name.trim(), kind: v.kind, tag: v.tag, start_date: v.start_date, exam_date: v.exam_date, material: v.material, chapters, sort: sub.sort ?? 100, hidden });
      onClose();
      toast({ text: hidden ? `「${v.name}」を一覧から外しました` : '保存しました', ...(hidden ? { undo: () => store.saveSubject({ ...sub, hidden: false }).catch((err) => toast({ text: err.message })) } : {}) });
    } catch (err) { toast({ text: err.message }); }
  };
  return html`<${Sheet} title=${isNew ? '資格・科目を足す' : sub.name} onClose=${onClose}>
    <form class="form" onSubmit=${save}>
      ${isNew && html`<div class="chips wrap" role="group" aria-label="よくある資格">${PRESET_SUBJECTS.filter((x) => !s.subjects.some((y) => y.name.includes(x))).map((x) => html`<button type="button" key=${x} class=${'chip' + (v.name === x ? ' on' : '')} onClick=${() => setV({ ...v, name: x })}>${x}</button>`)}</div>`}
      <label>資格・科目の名前<input value=${v.name} onChange=${up('name')} placeholder="例：日商簿記2級" /></label>
      ${isNew && html`<div class="seg">${[['next', 'これから取りたい'], ['now', 'いま勉強する']].map(([k, l]) => html`<button type="button" key=${k} class=${status === k ? 'on' : ''} aria-pressed=${status === k} onClick=${() => setStatus(k)}>${l}</button>`)}</div>`}
      <${DateQuick} value=${v.exam_date} onChange=${(d) => setV({ ...v, exam_date: d })} />
      ${v.kind === 'chapters' && html`<label>章(1行に1つ。目次を貼れます)<textarea rows=${isNew ? 4 : 7} value=${v.chapters} onChange=${up('chapters')}></textarea></label>`}
      <details class="more"><summary>くわしい設定</summary><div class="form">
        ${isNew && html`<label>進め方<select value=${v.kind} onChange=${up('kind')}><option value="chapters">章を進める</option><option value="daily">毎日少しずつ</option></select></label>`}
        <div class="two"><label>始める日<input type="date" value=${v.start_date} onChange=${up('start_date')} /></label>
          <label>目標の時間<input type="number" inputmode="numeric" value=${v.hours} onChange=${up('hours')} placeholder=${HOURS_HINT[Object.keys(HOURS_HINT).find((k) => v.name.includes(k))] || '例：150(時間)'} /></label></div>
        <label>呼び名(「趣味」と入れると、勉強の時間に数えません)<input value=${v.tag} onChange=${up('tag')} placeholder="例：集中①・長期" /></label>
        <label>勉強のしかた(1行に1つ。後ろに1日の目安の分)
          <textarea rows="4" value=${v.ways} onChange=${up('ways')} placeholder=${'例：\n動画 30\n単語 15\n文法 15'}></textarea></label>
        <div class="chips wrap" role="group" aria-label="やり方を足す">${PRESET_WAYS.filter((w) => !parseWays(v.ways).some((x) => x.name === w)).map((w) => html`<button type="button" key=${w} class="chip" onClick=${() => setV({ ...v, ways: (v.ways.trim() ? v.ways.trim() + '\n' : '') + w })}>＋${w}</button>`)}</div>
        <label>教材のメモ<textarea rows="2" value=${v.material} onChange=${up('material')}></textarea></label></div></details>
      <button class="btn primary">保存する</button>
      ${!isNew && html`<button type="button" class="btn danger" onClick=${() => save(null, true)}>この科目を一覧から外す(記録は残る)</button>`}
    </form>
  <//>`;
}

