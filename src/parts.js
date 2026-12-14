// いくつもの画面で使う部品: グラフ・測っている時間の帯・始める/止める
import React, { useEffect, useState } from 'react';
import { html, today, uuid } from './core.js';
import { Icon } from './icons.js';
import * as store from './store.js';
import { sum, fmtMin, counted, shortTitle, lane, colorOf } from './logic.js';

export const MODE = { focus: '集中', listen: 'ながら' };

// 測っている時間。止めている間は進まない(読書記録の時計と同じ考え方)
export function useTick(on) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!on) return undefined;
    const id = setInterval(() => tick((x) => x + 1), 1000);
    return () => clearInterval(id);
  }, [on]);
}
const elapsedMs = (at, pausedAt, pausedMs = 0) => Math.max(0, (pausedAt ? new Date(pausedAt).getTime() : Date.now()) - new Date(at).getTime() - pausedMs);
const clock = (ms) => {
  const s = Math.floor(ms / 1000);
  const p = (n) => String(n).padStart(2, '0');
  return s >= 3600 ? `${Math.floor(s / 3600)}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}` : `${p(Math.floor(s / 60))}:${p(s % 60)}`;
};

export async function startTrack(tr, mode, toast) {
  try { await store.startTrack(tr.id, mode); } catch (err) { toast({ text: `時間を測り始められませんでした(${err.message})` }); }
}

// 測っているものを1つの形にそろえる(続きカードと、教材なしのタイマー)
function runningList(s) {
  const list = s.tracks.filter((x) => x.started_at).map((tr) => ({
    key: tr.id, tr, mode: tr.started_mode || 'focus', name: tr.name, subject_id: tr.subject_id,
    paused: !!tr.paused_at, ms: () => elapsedMs(tr.started_at, tr.paused_at),
  }));
  const timer = store.getTimer();
  if (timer) list.push({
    key: 'timer', timer, mode: timer.mode, name: s.subjects.find((x) => x.id === timer.subject_id)?.name || '勉強', subject_id: timer.subject_id,
    paused: !!timer.pausedAt, ms: () => elapsedMs(timer.at, timer.pausedAt, timer.pausedMs || 0),
  });
  return list;
}

function useActions(toast) {
  const toggle = async (x) => {
    if (x.tr) {
      try { await store.pauseTrack(x.tr.id, !x.paused); } catch (err) { toast({ text: err.message }); store.load(); }
      return;
    }
    const t = x.timer;
    store.setTimer(x.paused ? { ...t, pausedAt: null, pausedMs: (t.pausedMs || 0) + Date.now() - new Date(t.pausedAt).getTime() } : { ...t, pausedAt: new Date().toISOString() });
  };
  const finish = async (x, keep) => {
    if (x.tr) {
      try {
        const r = await store.stopTrack(x.tr.id, keep ? undefined : 0);
        toast({ text: keep ? `${fmtMin(r.minutes || 0)}を記録しました` : '測るのをやめました' });
      } catch (err) { toast({ text: err.message }); }
      return;
    }
    const m = Math.min(1440, Math.max(1, Math.round(x.ms() / 60000)));
    store.setTimer(null);
    if (!keep) { toast({ text: '測るのをやめました' }); return; }
    try {
      await store.record({ id: uuid(), subject_id: x.timer.subject_id, kind: 'daily', day: today(), minutes: m, mode: x.timer.mode });
      toast({ text: `${fmtMin(m)}を記録しました` });
    } catch (err) { store.setTimer(x.timer); toast({ text: err.message }); }
  };
  return { toggle, finish };
}

// どの画面でも上に出す帯。時間を押すと大きい時計
export function RunningBar({ s, toast, open }) {
  const list = runningList(s);
  useTick(list.some((x) => !x.paused));
  const { toggle, finish } = useActions(toast);
  if (!list.length) return null;
  return html`<div>${list.map((x) => html`<div class=${'run' + (x.paused ? ' paused' : '')} key=${x.key}>
    <button class="runhead" onClick=${() => open({ type: 'timer', key: x.key })}><b class="num">${clock(x.ms())}</b><span class="grow">${x.paused ? '一時停止中' : `${MODE[x.mode]}で測っています`}<span class="fine">${x.name}</span></span><span class="fine">大きく見る</span></button>
    <div class="btnrow">
      <button class="btn small" onClick=${() => toggle(x)}>${x.paused ? '再開' : '一時停止'}</button>
      ${x.tr
        ? html`<button class="btn small" onClick=${() => finish(x, true)}>時間だけ記録</button><button class="btn small primary" onClick=${() => open({ type: 'move', id: x.tr.id, mode: x.mode })}>ここまで見た</button>`
        : html`<button class="btn small primary" onClick=${() => finish(x, true)}>終わる(記録)</button>`}
    </div></div>`)}</div>`;
}

// 全画面の時計。閉じても計測は続く。開いている間は画面が暗くならないようにする
export function TimerScreen({ s, id, toast, open, onClose }) {
  const x = runningList(s).find((r) => r.key === id);
  useTick(!!x && !x.paused);
  const { toggle, finish } = useActions(toast);
  const awake = !!x && !x.paused;
  useEffect(() => {
    if (!awake || !navigator.wakeLock) return undefined;
    let lock = null, gone = false;
    const ask = () => { if (document.visibilityState === 'visible') navigator.wakeLock.request('screen').then((l) => { if (gone) l.release(); else lock = l; }).catch(() => {}); };
    ask();
    document.addEventListener('visibilitychange', ask);
    return () => { gone = true; lock?.release().catch(() => {}); document.removeEventListener('visibilitychange', ask); };
  }, [awake]);
  useEffect(() => { if (!x) onClose(); }, [!x]);
  if (!x) return null;
  return html`<div class="timer" style=${{ '--tc': colorOf(s, x.subject_id) }} role="dialog" aria-label="勉強の時間">
    <button class="timer-x" onClick=${onClose}>閉じる(計測は続きます)</button>
    <p class="timer-state">${x.paused ? '一時停止中' : `${MODE[x.mode]}で勉強中`}</p>
    <h2>${x.name}</h2>
    <b class="timer-clock num">${clock(x.ms())}</b>
    <div class="timer-btns">
      <button class="btn" onClick=${() => toggle(x)}>${x.paused ? '再開' : '一時停止'}</button>
      ${x.tr
        ? html`<button class="btn primary" onClick=${() => open({ type: 'move', id: x.tr.id, mode: x.mode })}>ここまで(次の場所を入れる)</button>
          <button class="btn" onClick=${() => { finish(x, true); onClose(); }}>時間だけ記録</button>`
        : html`<button class="btn primary" onClick=${() => { finish(x, true); onClose(); }}>終わる(記録する)</button>`}
      <button class="link" onClick=${() => { finish(x, false); onClose(); }}>記録しないでやめる</button>
    </div>
  </div>`;
}

// 1本の積み上げ棒グラフ。棒を押すと下に内訳が出る。ながらの分は積まない(内訳に別に出す)
export function StackChart({ data, series, height = 120 }) {
  const [sel, setSel] = useState(null);
  const totals = data.map((b) => sum(b.list.filter(counted)));
  const max = Math.max(30, ...totals);
  const top = max <= 60 ? Math.ceil(max / 30) * 30 : Math.ceil(max / 60) * 60;
  const picked = data.find((b) => b.id === sel);
  const used = series.filter((x) => data.some((b) => b.list.some((e) => counted(e) && e.key === x.key)));
  return html`<div>
    <div class="chart-scale fine num">${fmtMin(top)}</div>
    <div class="chart" style=${{ height: height + 'px' }}>
      ${data.map((b, i) => html`<button key=${b.id} class=${'col' + (sel === b.id ? ' on' : '')} onClick=${() => setSel(sel === b.id ? null : b.id)} aria-label=${`${b.title} ${fmtMin(totals[i])}`}>
        <span class="stack">${series.map((x) => {
          const m = sum(b.list.filter((e) => counted(e) && e.key === x.key));
          return m ? html`<i key=${x.key} style=${{ height: `${(m / top) * 100}%`, background: x.color }}></i>` : null;
        })}</span><small>${b.label}</small></button>`)}
    </div>
    ${picked && html`<div class="tip"><b>${picked.title}</b> <span class="num">${fmtMin(sum(picked.list.filter(counted)))}</span>
      ${series.map((x) => { const m = sum(picked.list.filter((e) => counted(e) && e.key === x.key)); return m ? html`<span key=${x.key} class="leg"><i style=${{ background: x.color }}></i>${x.name} ${fmtMin(m)}</span>` : null; })}
      ${sum(picked.list.filter((e) => !counted(e))) > 0 && html`<span class="leg"><i class="hatch"></i>聞いた ${fmtMin(sum(picked.list.filter((e) => !counted(e))))}</span>`}</div>`}
    ${used.length > 0 && html`<div class="legend">${used.map((x) => html`<span key=${x.key} class="leg"><i style=${{ background: x.color }}></i>${x.name}</span>`)}</div>`}
  </div>`;
}

export function Countdown({ sub, t, daysBetween }) {
  const left = daysBetween(t, sub.exam_date);
  return html`<div class="count"><span>${left > 0 ? '目標まで' : left === 0 ? '目標日' : '目標日を過ぎました'}</span>
    <b class="num">${left > 0 ? left : left === 0 ? '今日' : -left}<small>${left === 0 ? '' : '日'}</small></b><span>${+sub.exam_date.slice(5, 7)}/${+sub.exam_date.slice(8)}</span></div>`;
}

// 教材ひとつを始めるボタン(きょうの画面)
export function MaterialButton({ tr, mode, toast, open }) {
  const m = tr.kind === 'video' && tr.items?.length ? mode : 'focus';
  // 開くものがない教材は、始めたら時計を出す
  const begin = () => { startTrack(tr, m, toast); if (!p.url) open({ type: 'timer', key: tr.id }); };
  const p = lane(tr, m);
  const where = tr.kind === 'video' && p.n ? (p.finished ? '全部見終わり' : `${p.n}本目${p.t ? ` ${Math.floor(p.t / 60)}:${String(p.t % 60).padStart(2, '0')}` : ''}から`) : shortTitle(p.title) || 'はじめから';
  const inner = html`<${Icon} name=${m === 'listen' ? 'ear' : 'play'} size=${18} /><span class="grow"><b>${tr.name}</b><span class="fine">${tr.started_at ? '測っています → 押して記録' : where}</span></span>`;
  if (!tr.started_at && p.url && !p.finished) {
    return html`<a class="howbtn" href=${p.url} target="_blank" rel="noopener" onClick=${() => startTrack(tr, m, toast)}>${inner}</a>`;
  }
  return html`<button class=${'howbtn' + (tr.started_at ? ' on' : '')} onClick=${() => (tr.started_at ? open({ type: 'move', id: tr.id, mode: tr.started_mode || 'focus' }) : p.finished ? open({ type: 'move', id: tr.id, mode: m }) : begin())}>${inner}</button>`;
}
