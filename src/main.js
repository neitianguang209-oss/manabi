// まなび(勉強アプリ)。画面の作りと記録・計測の流れは読書記録(reading-log-app)に合わせてある(v13)
import React, { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { html, today, takeKeyFromUrl, getKey, lsGet, useToast } from './core.js';
import { Icon } from './icons.js';
import * as store from './store.js';
import * as outbox from './outbox.js';
import { TodayView } from './today.js';
import { ProgressView } from './progress.js';
import { LogView } from './log.js';
import { QuickMenu, StartSheet, StudyScreen, reopen, MiniBar, MemoSheet } from './study.js';
import { CoverSheet } from './cover.js';
import { applyTheme } from './settings.js';
import { Player } from './player.js';
import { MoveSheet } from './record.js';
import { FixSheet } from './fix.js';
import { ItemsSheet, isVideo } from './tracks.js';
import { byRecent } from './logic.js';
import { activeSubjects } from './plan.js';
import { ItemSheet, RecordSheet, GoalSheet, ExamSheet, EditTrack, EditSubject } from './sheets.js';
import { ShelfView, AddView } from './shelf.js';
import { MoveTopicSheet } from './topic.js';

// 形は読書記録とそろえる: ホーム / 教材 / ＋ / 資格 / ふりかえり
const TABS = [
  { id: 'today', label: 'ホーム', icon: 'home', view: TodayView },
  { id: 'shelf', label: '教材', icon: 'book', view: ShelfView },
  { id: 'progress', label: '資格', icon: 'flag', view: ProgressView },
  { id: 'log', label: 'ふりかえり', icon: 'chart', view: LogView },
];
const ALL = [...TABS, { id: 'add', label: '教材を登録', view: AddView }];

takeKeyFromUrl();
applyTheme(lsGet('manabi:theme') || '');

const parse = () => {
  const tab = (location.hash.split('/')[1] || '').split('?')[0];
  if (tab === 'next') return 'today'; // v3 までの「続きから」
  if (tab === 'settings') return 'log'; // 設定は ふりかえり の中
  return ALL.some((x) => x.id === tab) ? tab : 'today';
};

function KeyGate({ onDone }) {
  const open = async () => { if (await window.Aikotoba?.ask({ app: 'まなび' })) onDone(); };
  useEffect(() => { open(); }, []);
  return html`<div class="blank gate"><h2>合言葉を入れてください</h2>
    <p class="fine">どのアプリも同じ合言葉です。この端末で1回入れると覚えておきます。</p>
    <button class="btn primary" onClick=${open}>合言葉を入れる</button></div>`;
}

function App() {
  const [tab, setTab] = useState(parse);
  const [, setHash] = useState(location.hash);
  const [hasKey, setHasKey] = useState(!!getKey());
  const [s, setS] = useState(store.getState);
  const [sheet, setSheet] = useState(null);
  const [study, setStudy] = useState(() => (getKey() ? reopen(store.getState()) : null)); // 開始前・勉強中の画面。窓(sheet)はこの上に重なる
  const [toast, toastView] = useToast();
  useEffect(() => {
    const f = () => { setTab(parse()); setHash(location.hash); setSheet(null); setStudy(null); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', f);
    const un = store.subscribe(setS);
    let leftAt = 0;
    const back = () => {
      if (document.visibilityState === 'hidden') { leftAt = Date.now(); return; }
      if (document.visibilityState !== 'visible') return;
      store.load(false);
      // YouTube を見に行って1分以上たって戻ったとき: 集中は 一時停止・勉強終了 の画面、ながらは「どこまで聞いた？」を出す
      if (leftAt && Date.now() - leftAt > 60e3) {
        const tr = store.getState().tracks.find((x) => x.started_at && !x.paused_at && x.kind === 'video' && x.items?.length);
        if (tr && tr.started_mode !== 'listen') setStudy((cur) => cur || { key: tr.id });
        else if (tr) setSheet((cur) => cur || { type: 'move', back: true, end: true, id: tr.id, mode: tr.started_mode || 'focus' });
      }
      leftAt = 0;
    };
    document.addEventListener('visibilitychange', back);
    return () => { window.removeEventListener('hashchange', f); document.removeEventListener('visibilitychange', back); un(); };
  }, []);
  useEffect(() => { if (hasKey) outbox.flush().finally(() => store.load()); }, [hasKey]);
  const cur = ALL.find((x) => x.id === tab);
  // 1つ中に入った画面では左上に「もどる」を出す
  const deep = tab === 'log' ? '' : location.hash.split('?')[0].split('/')[2];
  const up = tab === 'add' ? (deep ? `#/add${location.hash.includes('?') ? `?${location.hash.split('?')[1]}` : ''}` : '#/shelf') : deep ? `#/${tab}` : '';
  const title = tab === 'add' && deep ? { book: '参考書・問題集を登録', video: '動画を登録', web: 'サイトなどを登録' }[deep] || cur.label : cur.label;
  const close = () => setSheet(null);
  const openSheet = (x) => {
    if (x?.type === 'timer' || x?.type === 'ready') { setSheet(null); setStudy({ key: x.key || x.id, ready: x.type === 'ready' }); return; }
    // 集中で測っている教材を「ながら」で流そうとした: 測った時間が混ざったり消えたりしないよう、先に集中の分を記録する
    if (x?.type === 'play' && x.mode === 'listen') {
      const now = store.getState().tracks.find((y) => y.id === x.id);
      if (now?.started_at && (now.started_mode || 'focus') !== 'listen') { setStudy(null); setSheet({ type: 'move', id: x.id, mode: 'focus', end: true }); toast({ text: '集中で測っているところです。先に集中の分を記録してください' }); return; }
    }
    if (x?.type !== 'new') { setSheet(x); return; }
    // 「記録する」: 測っているもの、なければ最後に使った教材から(窓の中で変えられる)
    const ids = new Set(activeSubjects(s, today()).map((y) => y.id));
    const tr = byRecent(s, s.tracks.filter((y) => ids.has(y.subject_id)))[0];
    const mode = tr?.started_at ? tr.started_mode || 'focus' : lsGet('manabi:mode') || 'focus';
    setSheet(tr ? { type: 'move', id: tr.id, mode, pick: true, day: x.day } : { type: 'record', mode, pick: true, day: x.day });
  };
  // プレーヤーを閉じたとき、測っている途中なら勉強中の画面にもどす
  const closePlay = () => { const id = sheet?.id; setSheet(null); if (store.getState().tracks.find((x) => x.id === id)?.started_at) setStudy({ key: id }); };
  const track = sheet?.id && s.tracks.find((x) => x.id === sheet.id);
  const fixRec = sheet?.type === 'fix' && s.records.find((r) => r.id === sheet.id), fixLog = sheet?.type === 'fix' && s.logs.find((l) => (sheet.log_id ? l.id === sheet.log_id : l.record_id === sheet.id));
  const view = () => {
    if (!hasKey) return html`<${KeyGate} onDone=${() => setHasKey(true)} />`;
    return html`<${cur.view} s=${s} toast=${toast} open=${openSheet} />`;
  };
  return html`<div class="shell">
    <main class="main">
      ${(up || tab === 'shelf' || tab === 'progress' || tab === 'add') && html`<header class="top">${up && html`<a class="iconbtn back" href=${up} aria-label="もどる"><${Icon} name="left" /></a>`}<h1>${title}</h1>${up && html`<span class="iconbtn" aria-hidden="true"></span>`}</header>`}
      ${s.error && html`<p class="notice">${s.error}</p>`}
      ${view()}
      <div class="bottom-space"></div>
    </main>
    ${hasKey && html`<${MiniBar} s=${s} open=${openSheet} toast=${toast} />`}
    <nav class="tabbar">${TABS.map((x, i) => html`<${React.Fragment} key=${x.id}>${i === 2 && html`<button class="fab" disabled=${!hasKey} onClick=${() => setSheet({ type: 'quick' })} aria-label="勉強する・記録する"><i><${Icon} name="plus" size=${26} /></i></button>`}<a href=${'#/' + x.id} class=${tab === x.id || (x.id === 'shelf' && tab === 'add') ? 'on' : ''} aria-current=${tab === x.id ? 'page' : null}>
      <${Icon} name=${x.icon} /><span>${x.label}</span></a><//>`)}</nav>
    ${study && html`<${StudyScreen} key=${study.key} s=${s} view=${study} toast=${toast} open=${openSheet} onClose=${() => setStudy(null)} covered=${!!sheet} />`}
    ${sheet?.type === 'quick' && html`<${QuickMenu} s=${s} onClose=${close} open=${openSheet} />`}
    ${sheet?.type === 'start' && html`<${StartSheet} s=${s} toast=${toast} onClose=${close} open=${openSheet} />`}
    ${sheet?.type === 'memo' && html`<${MemoSheet} s=${s} id=${sheet.id} toast=${toast} onClose=${close} />`}
    ${sheet?.type === 'cover' && track && html`<${CoverSheet} s=${s} tr=${track} toast=${toast} onClose=${close} />`}
    ${sheet?.type === 'play' && track && html`<${Player} key=${track.id + (sheet.n || '') + (sheet.t || '')} s=${s} tr=${track} mode=${sheet.mode || 'focus'} n=${sheet.n} t=${sheet.t} from=${sheet.from} home=${sheet.home} toast=${toast} open=${openSheet} onClose=${closePlay} />`}
    ${sheet?.type === 'items' && track && isVideo(track) && html`<${ItemsSheet} s=${s} tr=${track} mode=${sheet.mode || 'focus'} onClose=${close} open=${openSheet} />`}
    ${sheet?.type === 'move' && track && html`<${MoveSheet} key=${track.id} s=${s} tr=${track} mode=${sheet.mode} pos=${sheet.pos} pick=${sheet.pick} back=${sheet.back} end=${sheet.end} day0=${sheet.day} onClose=${close} toast=${toast} open=${openSheet} />`}
    ${sheet?.type === 'item' && track && html`<${ItemSheet} s=${s} tr=${track} n=${sheet.n} mode=${sheet.mode} onClose=${close} toast=${toast} open=${openSheet} />`}
    ${sheet?.type === 'topic' && track && html`<${MoveTopicSheet} s=${s} tr=${track} n=${sheet.n} toast=${toast} onClose=${close} />`}
    ${sheet?.type === 'record' && html`<${RecordSheet} key="new" s=${s} subjectId=${sheet.subject_id} mode=${sheet.mode} pick=${sheet.pick} timer=${sheet.timer} day0=${sheet.day} onClose=${close} toast=${toast} open=${openSheet} />`}
    ${sheet?.type === 'fix' && (fixRec || fixLog) && html`<${FixSheet} key=${sheet.id || sheet.log_id} s=${s} rec=${fixRec} log=${fixLog} onClose=${close} toast=${toast} />`}
    ${sheet?.type === 'goal' && html`<${GoalSheet} s=${s} onClose=${close} toast=${toast} />`}
    ${sheet?.type === 'track' && track && html`<${EditTrack} key=${sheet.id} s=${s} tr=${track} subjects=${s.subjects} onClose=${close} toast=${toast} />`}
    ${sheet?.type === 'exam' && s.subjects.some((x) => x.id === sheet.id) && html`<${ExamSheet} key=${sheet.id} s=${s} sub=${s.subjects.find((x) => x.id === sheet.id)} onClose=${close} toast=${toast} />`}
    ${sheet?.type === 'subject' && html`<${EditSubject} key=${sheet.id || 'new'} s=${s} sub=${s.subjects.find((x) => x.id === sheet.id) || {}} first=${sheet.status} onClose=${close} toast=${toast} />`}
    ${toastView}
  </div>`;
}

createRoot(document.getElementById('root')).render(html`<${App} />`);

if ('serviceWorker' in navigator && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}
