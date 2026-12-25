// 設定(ふりかえりのいちばん右のタブ)
import React, { useEffect, useState } from 'react';
import { html, lsGet, lsSet } from './core.js';
import { Icon } from './icons.js';
import * as store from './store.js';
import * as outbox from './outbox.js';
import { goalOf, fmtMin } from './logic.js';
import { dimOn } from './study.js';
import { NATIVE, BUILD, YtLogin } from './native.js';

const THEMES = [['', '端末と同じ'], ['light', '明るい'], ['dark', '暗い']];
export function applyTheme(v) {
  document.documentElement.dataset.theme = v;
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
    const dark = v ? v === 'dark' : m.media.includes('dark');
    m.content = dark ? '#000000' : '#f8f7f2';
  });
}

export function Settings({ s, open, toast }) {
  const [theme, setTheme] = useState(lsGet('manabi:theme') || '');
  const [dim, setDimS] = useState(dimOn);
  const [q, setQ] = useState(outbox.items);
  useEffect(() => outbox.subscribe(setQ), []);
  const pickTheme = (v) => { setTheme(v); lsSet('manabi:theme', v || null); applyTheme(v); };
  const setDim = (v) => { setDimS(v); lsSet('manabi:dim', v ? null : 'off'); };
  const download = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(store.exportData(), null, 1)], { type: 'application/json' }));
    a.download = `manabi-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  };
  const g = goalOf(s);
  return html`<div class="settings">
    <section class="sec"><h3>勉強時間の目標</h3><button class="setrow card" onClick=${() => open({ type: 'goal' })}><span class="grow">1日 ${fmtMin(g.day)} ・ 1週間 ${fmtMin(g.week)}</span><span class="link">変える</span></button></section>
    ${NATIVE && html`<section class="sec"><h3>YouTube</h3><${YtLogin} toast=${toast} onDone=${() => {}} /><p class="fine">パスワードは Google の画面に直接入れます。まなびは読みません。専用アプリ ${BUILD}</p></section>`}
    <section class="sec"><h3>測っている間の画面</h3><div class="seg">${[[true, 'しばらくで暗くする'], [false, '暗くしない']].map(([v, l]) => html`<button key=${l} class=${dim === v ? 'on' : ''} aria-pressed=${dim === v} onClick=${() => setDim(v)}>${l}</button>`)}</div><p class="fine">暗くなっても計測は続きます。押すと明るくなります。</p></section>
    <section class="sec"><h3>明るさ</h3><div class="seg">${THEMES.map(([v, l]) => html`<button key=${v} class=${theme === v ? 'on' : ''} aria-pressed=${theme === v} onClick=${() => pickTheme(v)}>${l}</button>`)}</div></section>
    ${q.length > 0 && html`<section class="sec"><h3>未送信 ${q.length}件</h3><p class="fine">電波がないときに押したことです。つながると自動で送ります。</p><button class="btn" onClick=${() => outbox.flush()}>いま送る</button></section>`}
    <section class="sec"><h3>データ</h3><div class="btnrow"><button class="btn" onClick=${() => store.load()}>${s.loading ? '読み込み中…' : '読み込み直す'}</button><button class="btn" onClick=${download}>JSONで書き出す</button></div></section>
    <section class="sec"><h3>合言葉</h3><p class="fine">どのアプリも同じ合言葉です。端末の取り消しは「進捗管理」の設定でできます。</p>
      <button class="btn" onClick=${() => window.Aikotoba?.relogin({ app: 'まなび' })}>合言葉を入れ直す</button></section>
    <section class="sec"><h3>ほかのアプリ</h3><div class="card list">
      ${[['../reading-log-app/', '読書記録'], ['../hub/', '進捗管理(ToDo・買い物・掃除・健康)'], ['../futajimaku/', 'ふたじまく(映画・ドラマ・アニメ)']].map(([u, l]) => html`<a class="mini" key=${u} href=${u}><span class="grow ttl">${l}</span><${Icon} name="right" size=${16} /></a>`)}</div></section>
  </div>`;
}
