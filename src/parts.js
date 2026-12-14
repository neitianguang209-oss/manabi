// いくつもの画面で使う部品: グラフ・測っている時間の帯・始める/止める
import React, { useEffect, useState } from 'react';
import { html, today, uuid } from './core.js';
import { Icon } from './icons.js';
import * as store from './store.js';
import { sum, fmtMin, counted, shortTitle, lane } from './logic.js';

export const MODE = { focus: '集中', listen: 'ながら' };

// 時間を測っているあいだ、30秒ごとに出し直す
export function useTick(on) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!on) return undefined;
    const id = setInterval(() => tick((x) => x + 1), 30000);
    return () => clearInterval(id);
  }, [on]);
}
export const minutesSince = (iso) => Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));

export async function startTrack(tr, mode, toast) {
  try { await store.startTrack(tr.id, mode); } catch (err) { toast({ text: `時間を測り始められませんでした(${err.message})` }); }
}

// 測っているもの(続きカードと、教材なしのタイマー)。どの画面でも上に出す
export function RunningBar({ s, toast, open }) {
  const running = s.tracks.filter((x) => x.started_at);
  const timer = store.getTimer();
  useTick(running.length > 0 || !!timer);
  if (!running.length && !timer) return null;
  const stop = async (tr, minutes) => {
    try {
      const r = await store.stopTrack(tr.id, minutes);
      toast({ text: minutes === 0 ? '測るのをやめました' : `${fmtMin(r.minutes || 0)}を記録しました` });
    } catch (err) { toast({ text: err.message }); }
  };
  const stopTimer = async (keep) => {
    const m = Math.min(1440, Math.max(1, minutesSince(timer.at)));
    store.setTimer(null);
    if (!keep) { toast({ text: '測るのをやめました' }); return; }
    try {
      await store.record({ id: uuid(), subject_id: timer.subject_id, kind: 'daily', day: today(), minutes: m, mode: timer.mode });
      toast({ text: `${fmtMin(m)}を記録しました` });
    } catch (err) { store.setTimer(timer); toast({ text: err.message }); }
  };
  return html`<div>
    ${running.map((tr) => html`<div class="run" key=${tr.id}>
      <p><b class="num">${fmtMin(minutesSince(tr.started_at))}</b> ${MODE[tr.started_mode || 'focus']}で測っています<span class="fine">${tr.name}</span></p>
      <div class="btnrow">
        <button class="btn small" onClick=${() => stop(tr, 0)}>やめる</button>
        <button class="btn small" onClick=${() => stop(tr)}>時間だけ記録</button>
        <button class="btn small primary" onClick=${() => open({ type: 'move', id: tr.id, mode: tr.started_mode || 'focus' })}>ここまで見た</button>
      </div></div>`)}
    ${timer && html`<div class="run">
      <p><b class="num">${fmtMin(minutesSince(timer.at))}</b> ${MODE[timer.mode]}で測っています<span class="fine">${s.subjects.find((x) => x.id === timer.subject_id)?.name}</span></p>
      <div class="btnrow"><button class="btn small" onClick=${() => stopTimer(false)}>やめる</button>
        <button class="btn small primary" onClick=${() => stopTimer(true)}>終わった(記録する)</button></div></div>`}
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
  const p = lane(tr, m);
  const where = tr.kind === 'video' && p.n ? (p.finished ? '全部見終わり' : `${p.n}本目${p.t ? ` ${Math.floor(p.t / 60)}:${String(p.t % 60).padStart(2, '0')}` : ''}から`) : shortTitle(p.title) || 'はじめから';
  const inner = html`<${Icon} name=${m === 'listen' ? 'ear' : 'play'} size=${18} /><span class="grow"><b>${tr.name}</b><span class="fine">${tr.started_at ? '測っています → 押して記録' : where}</span></span>`;
  if (!tr.started_at && p.url && !p.finished) {
    return html`<a class="howbtn" href=${p.url} target="_blank" rel="noopener" onClick=${() => startTrack(tr, m, toast)}>${inner}</a>`;
  }
  return html`<button class=${'howbtn' + (tr.started_at ? ' on' : '')} onClick=${() => (tr.started_at ? open({ type: 'move', id: tr.id, mode: tr.started_mode || 'focus' }) : p.finished ? open({ type: 'move', id: tr.id, mode: m }) : startTrack(tr, m, toast))}>${inner}</button>`;
}
