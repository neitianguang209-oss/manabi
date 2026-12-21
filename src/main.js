// まなび(勉強アプリ)。下のボタンは きょう・資格・＋記録・レポート・設定
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { html, today, takeKeyFromUrl, getKey, lsGet, lsSet, useToast } from './core.js';
import { Icon } from './icons.js';
import * as store from './store.js';
import * as outbox from './outbox.js';
import { TodayView } from './today.js';
import { ProgressView } from './progress.js';
import { LogView } from './log.js';
import { RunningBar, TimerScreen } from './parts.js';
import { Player } from './player.js';
import { MoveSheet } from './record.js';
import { ItemsSheet, isVideo } from './tracks.js';
import { byRecent } from './logic.js';
import { activeSubjects } from './plan.js';
import { ItemSheet, RecordSheet, GoalSheet, EditTrack, EditSubject } from './sheets.js';
import { BookSheet } from './book.js';

const TABS = [
  { id: 'today', label: 'きょう', icon: 'home', view: TodayView },
  { id: 'progress', label: '資格', icon: 'medal', view: ProgressView },
  { id: 'log', label: 'レポート', icon: 'chart', view: LogView },
  { id: 'settings', label: '設定', icon: 'gear' },
];
const THEMES = [['', '端末に合わせる'], ['light', 'ライト'], ['dark', 'ダーク']];

takeKeyFromUrl();
function applyTheme(v) {
  document.documentElement.dataset.theme = v;
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
    const dark = v ? v === 'dark' : m.media.includes('dark');
    m.content = dark ? '#151517' : '#ffffff';
  });
}
applyTheme(lsGet('manabi:theme') || '');

const parse = () => {
  const [, tab] = location.hash.split('/');
  // v3 までの「続きから」はきょうにまとめた
  if (tab === 'next') return 'today';
  return TABS.some((x) => x.id === tab) ? tab : 'today';
};

function KeyGate({ onDone }) {
  const open = async () => { if (await window.Aikotoba?.ask({ app: 'まなび' })) onDone(); };
  useEffect(() => { open(); }, []);
  return html`<div class="card gate"><h2>合言葉を入れてください</h2>
    <p class="muted">どのアプリも同じ合言葉です。この端末で1回入れると覚えておきます。</p>
    <button class="btn primary" onClick=${open}>合言葉を入れる</button></div>`;
}

function Settings({ s, open }) {
  const [theme, setTheme] = useState(lsGet('manabi:theme') || '');
  const [q, setQ] = useState(outbox.items);
  useEffect(() => outbox.subscribe(setQ), []);
  const pickTheme = (v) => { setTheme(v); lsSet('manabi:theme', v || null); applyTheme(v); };
  const download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(store.exportData(), null, 1)], { type: 'application/json' }));
    a.download = `manabi-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  return html`<div>
    <section class="card"><h3><span class="dot"></span>資格・科目</h3>
      ${s.subjects.map((x) => html`<button class="mini" key=${x.id} onClick=${() => open({ type: 'subject', id: x.id })}><span class="grow"><span class="ttl">${x.name}</span><span class="fine">${x.tag || ''}${x.exam_date ? ` ・ 目標日 ${x.exam_date}` : ''}</span></span><span class="when">直す</span></button>`)}
      <button class="btn wide" onClick=${() => open({ type: 'subject' })}>資格・科目を足す</button>
      <p class="fine">呼び名に「趣味」と入れた科目は、勉強の時間に入れずに別に数えます。</p></section>
    <section class="card"><h3><span class="dot"></span>勉強時間の目標</h3><button class="btn" onClick=${() => open({ type: 'goal' })}>目標を変える</button></section>
    <section class="card"><h3><span class="dot"></span>明るさ</h3><div class="chips wrap">${THEMES.map(([v, l]) => html`<button key=${v} class=${'chip' + (theme === v ? ' on' : '')} aria-pressed=${theme === v} onClick=${() => pickTheme(v)}>${l}</button>`)}</div></section>
    ${q.length > 0 && html`<section class="card"><h3><span class="dot"></span>未送信 ${q.length}件</h3><p class="muted">電波がないときに押したことです。つながると自動で送ります。</p><button class="btn" onClick=${() => outbox.flush()}>いま送る</button></section>`}
    <section class="card"><h3><span class="dot"></span>データ</h3><p class="muted">この端末にある控えをファイルにします。</p><button class="btn" onClick=${download}>JSONで書き出す</button></section>
    <section class="card"><h3><span class="dot"></span>合言葉</h3><p class="muted">どのアプリも同じ合言葉です。端末の取り消しは「進捗管理」の設定でできます。</p>
      <button class="btn" onClick=${() => window.Aikotoba?.relogin({ app: 'まなび' })}>合言葉を入れ直す</button></section>
    <section class="card"><h3><span class="dot"></span>ほかのアプリ</h3>
      <a class="mini" href="../hub/"><span class="grow ttl">進捗管理(ToDo・買い物・掃除・健康)</span></a>
      <a class="mini" href="../mirumono/"><span class="grow ttl">みるもの(映画・ドラマ・アニメ)</span></a>
      <a class="mini" href="../reading-log-app/"><span class="grow ttl">読書記録</span></a></section>
  </div>`;
}

function App() {
  const [tab, setTab] = useState(parse);
  const [, setHash] = useState(location.hash);
  const [hasKey, setHasKey] = useState(!!getKey());
  const [s, setS] = useState(store.getState);
  const [sheet, setSheet] = useState(null);
  const [toast, toastView] = useToast();
  useEffect(() => {
    const f = () => { setTab(parse()); setHash(location.hash); setSheet(null); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', f);
    const un = store.subscribe(setS);
    let leftAt = 0;
    const back = () => {
      if (document.visibilityState === 'hidden') { leftAt = Date.now(); return; }
      if (document.visibilityState !== 'visible') return;
      store.load(false);
      // YouTube を見に行って1分以上たって戻ったら、動画を測っているカードの「どこまで見た？」を出す
      if (leftAt && Date.now() - leftAt > 60e3) {
        const tr = store.getState().tracks.find((x) => x.started_at && !x.paused_at && x.kind === 'video' && x.items?.length);
        if (tr) setSheet((cur) => cur || { type: 'move', back: true, id: tr.id, mode: tr.started_mode || 'focus' });
      }
      leftAt = 0;
    };
    document.addEventListener('visibilitychange', back);
    return () => { window.removeEventListener('hashchange', f); document.removeEventListener('visibilitychange', back); un(); };
  }, []);
  useEffect(() => { if (hasKey) outbox.flush().finally(() => store.load()); }, [hasKey]);
  const cur = TABS.find((x) => x.id === tab);
  const close = () => setSheet(null);
  // 「＋記録」: 測っているもの、なければ最後に使った教材の記録を開く(上の帯でほかの教材に変えられる)
  const openSheet = (x) => {
    if (x?.type !== 'new') { setSheet(x); return; }
    const ids = new Set(activeSubjects(s, today()).map((y) => y.id));
    const tr = byRecent(s, s.tracks.filter((y) => ids.has(y.subject_id)))[0];
    const mode = tr?.started_at ? tr.started_mode || 'focus' : lsGet('manabi:mode') || 'focus';
    setSheet(tr ? { type: 'move', id: tr.id, mode, pick: true } : { type: 'record', mode });
  };
  const track = sheet?.id && s.tracks.find((x) => x.id === sheet.id);
  const view = () => {
    if (!hasKey) return html`<${KeyGate} onDone=${() => setHasKey(true)} />`;
    if (tab === 'settings') return html`<${Settings} s=${s} open=${openSheet} />`;
    return html`<${cur.view} s=${s} toast=${toast} open=${openSheet} />`;
  };
  return html`<div class="shell">
    <main class="main">
      <header class="top"><h1>${cur.label}<small>まなび</small></h1>
        <button class=${'iconbtn' + (s.loading ? ' spin' : '')} onClick=${() => store.load()} aria-label="読み込み直す"><${Icon} name="reload" size=${19} /></button></header>
      ${s.error && html`<p class="notice">${s.error}</p>`}
      ${hasKey && html`<${RunningBar} s=${s} toast=${toast} open=${setSheet} big=${tab === 'today'} />`}
      ${view()}
      <div class="bottom-space"></div>
    </main>
    <nav class="tabbar five">${TABS.map((x, i) => html`${i === 2 && html`<button key="plus" class="plus7" disabled=${!hasKey} onClick=${() => openSheet({ type: 'new' })}><span><${Icon} name="plus" size=${26} /></span>記録</button>`}<a key=${x.id} href=${'#/' + x.id} class=${tab === x.id ? 'on' : ''} style=${{ '--tabc': 'var(--c-study)' }} aria-current=${tab === x.id ? 'page' : null}>
      <span class="pill"><${Icon} name=${x.icon} /></span>${x.label}</a>`)}</nav>
    ${sheet?.type === 'timer' && html`<${TimerScreen} s=${s} id=${sheet.key} toast=${toast} open=${setSheet} onClose=${close} />`}
    ${sheet?.type === 'play' && track && html`<${Player} key=${track.id + (sheet.n || '') + (sheet.t || '')} s=${s} tr=${track} mode=${sheet.mode || 'focus'} n=${sheet.n} t=${sheet.t} toast=${toast} open=${setSheet} onClose=${close} />`}
    ${sheet?.type === 'items' && track && isVideo(track) && html`<${ItemsSheet} s=${s} tr=${track} mode=${sheet.mode || 'focus'} onClose=${close} open=${setSheet} />`}
    ${sheet?.type === 'move' && track && html`<${MoveSheet} key=${track.id} s=${s} tr=${track} mode=${sheet.mode} pos=${sheet.pos} pick=${sheet.pick} back=${sheet.back} onClose=${close} toast=${toast} open=${setSheet} />`}
    ${sheet?.type === 'item' && track && html`<${ItemSheet} s=${s} tr=${track} n=${sheet.n} mode=${sheet.mode} onClose=${close} toast=${toast} open=${setSheet} />`}
    ${sheet?.type === 'record' && html`<${RecordSheet} key=${sheet.id || 'new'} s=${s} rec=${s.records.find((r) => r.id === sheet.id)} subjectId=${sheet.subject_id} mode=${sheet.mode} pick=${sheet.pick} onClose=${close} toast=${toast} open=${setSheet} />`}
    ${sheet?.type === 'goal' && html`<${GoalSheet} s=${s} onClose=${close} toast=${toast} />`}
    ${sheet?.type === 'track' && html`<${EditTrack} key=${sheet.id || 'new'} s=${s} tr=${track || (sheet.kind ? { kind: sheet.kind } : {})} subjects=${s.subjects} subjectId=${sheet.subject_id} onClose=${close} toast=${toast} open=${setSheet} />`}
    ${sheet?.type === 'book' && html`<${BookSheet} s=${s} subjectId=${sheet.subject_id} onClose=${close} toast=${toast} />`}
    ${sheet?.type === 'subject' && html`<${EditSubject} key=${sheet.id || 'new'} s=${s} sub=${s.subjects.find((x) => x.id === sheet.id) || {}} onClose=${close} toast=${toast} />`}
    ${toastView}
  </div>`;
}

createRoot(document.getElementById('root')).render(html`<${App} />`);

if ('serviceWorker' in navigator && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
