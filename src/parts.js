// いくつもの画面で使う部品: グラフ・測っている時間の帯・始める/止める
import React, { useEffect, useState } from 'react';
import { html, today, uuid } from './core.js';
import * as store from './store.js';
import { sum, fmtMin, fmtSec, shortTitle, lane } from './logic.js';
import { Icon } from './icons.js';
import { spanOf, clearPos } from './player.js';

export const MODE = { focus: '集中', listen: 'ながら' };

// 測っている時間。止めている間は進まない(読書記録の時計と同じ考え方)
export function useTick(on) {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!on) return undefined;
    const f = () => tick((x) => x + 1);
    const id = setInterval(f, 1000);
    // 画面を切っている間は表示だけ止まる。戻った瞬間に正しい時間へ
    document.addEventListener('visibilitychange', f);
    window.addEventListener('pageshow', f);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', f); window.removeEventListener('pageshow', f); };
  }, [on]);
}
const elapsedMs = (at, pausedAt, pausedMs = 0) => Math.max(0, (pausedAt ? new Date(pausedAt).getTime() : Date.now()) - new Date(at).getTime() - pausedMs);
export const clock = (ms) => {
  const s = Math.floor(ms / 1000), p = (n) => String(n).padStart(2, '0');
  return `${p(Math.floor(s / 3600))}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}`;
};

// 勉強中の画面を出すときは黙って始める(画面に「まちがえて始めた」がある)。say を付けると一言と「取り消し」を出す
export async function startTrack(tr, mode, toast, say) {
  if (say) toast({ text: `${tr.name}を${MODE[mode]}で測り始めました`, undo: () => store.stopTrack(tr.id, 0).then(() => toast({ text: '取り消しました(記録なし)' })).catch((err) => toast({ text: err.message })) });
  try { await store.startTrack(tr.id, mode); } catch (err) { toast({ text: `時間を測り始められませんでした(${err.message})` }); }
}

// 始めてからこの時間までは「まちがえた」を目立たせる
export const EARLY_MS = 3 * 60e3;
export const whereOf = (x) => {
  if (!x.tr) return '教材なし';
  const p = lane(x.tr, x.mode);
  if (x.tr.kind === 'video' && p.n) {
    if (p.finished) return '全部見終わり';
    // プレーヤーで見ていれば「スタート → いま」、YouTube で見ているときはスタートだけ
    const sp = spanOf(x.tr, x.mode);
    return sp.now ? `${sp.from}から → いま ${sp.now}` : `${sp.from}から`;
  }
  return shortTitle(p.title) ? `${shortTitle(p.title)}から` : '';
};

// 測っているものを1つの形にそろえる(続きカードと、教材なしのタイマー)
export function runningList(s) {
  const list = s.tracks.filter((x) => x.started_at).map((tr) => ({
    key: tr.id, tr, mode: tr.started_mode || 'focus', name: tr.name, subject_id: tr.subject_id,
    paused: !!tr.paused_at, ms: () => elapsedMs(tr.started_at, tr.paused_at),
  }));
  const timer = store.getTimer();
  if (timer) list.push({
    key: 'timer', timer, mode: timer.mode, name: (s.subjects.find((x) => x.id === timer.subject_id)?.name || '勉強') + (timer.way ? ` ・ ${timer.way}` : ''), subject_id: timer.subject_id,
    paused: !!timer.pausedAt, ms: () => elapsedMs(timer.at, timer.pausedAt, timer.pausedMs || 0),
  });
  return list;
}

export function useActions(toast) {
  const toggle = async (x) => {
    if (x.tr) {
      try { await store.pauseTrack(x.tr.id, !x.paused); } catch (err) { toast({ text: err.message }); store.load(); }
      return;
    }
    const t = x.timer;
    store.setTimer(x.paused ? { ...t, pausedAt: null, pausedMs: (t.pausedMs || 0) + Date.now() - new Date(t.pausedAt).getTime() } : { ...t, pausedAt: new Date().toISOString() });
  };
  const finish = async (x, keep) => {
    // 長く測ったあとで「記録しない」を押したときだけ確かめる
    if (!keep && x.ms() >= 5 * 60e3 && !window.confirm(`${fmtMin(Math.round(x.ms() / 60000))}測っています。記録しないでやめますか？`)) return false;
    const secs = Math.min(86400, Math.max(1, Math.round(x.ms() / 1000)));
    if (x.tr) {
      try {
        const r = await store.stopTrack(x.tr.id, keep ? secs : 0);
        clearPos(x.tr.id, x.mode);
        toast({ text: keep ? `${fmtSec(r.secs ?? secs)}を記録しました` : '測るのをやめました(記録なし)' });
      } catch (err) { toast({ text: err.message }); }
      return true;
    }
    store.setTimer(null);
    if (!keep) { toast({ text: '測るのをやめました(記録なし)' }); return true; }
    try {
      await store.record({ id: uuid(), subject_id: x.timer.subject_id, kind: 'daily', day: today(), secs, minutes: Math.max(1, Math.round(secs / 60)), mode: x.timer.mode, ...(x.timer.way ? { way: x.timer.way } : {}) });
      toast({ text: `${fmtSec(secs)}を記録しました` });
    } catch (err) { store.setTimer(x.timer); toast({ text: err.message }); }
    return true;
  };
  return { toggle, finish };
}

// 終了を押したときに出す窓。動画なら「どこまで見た？」、参考書なら「どこまで進んだ？」
export const endOf = (x) => (x.tr ? { type: 'move', id: x.tr.id, mode: x.mode, end: true } : { type: 'record', timer: true });

// 一時停止・勉強終了の大きなボタン(v18)。勉強中の画面・ホーム・プレーヤーで同じものを使う
export function RunBtns({ x, toast, onEnd, onToggle }) {
  const { toggle } = useActions(toast);
  if (x.mode === 'listen' && x.tr && !x.paused) return html`<div class="runbtns one"><button class="runbtn go" onClick=${onEnd}><${Icon} name="stop" size=${26} /><b>ここまで聞いた</b></button></div>`;
  return html`<div class="runbtns">
    <button class="runbtn go" onClick=${() => { toggle(x); onToggle?.(x.paused); }}><${Icon} name=${x.paused ? 'play' : 'pause'} size=${30} /><b>${x.paused ? '再開' : '一時停止'}</b></button>
    <button class="runbtn" onClick=${onEnd}><${Icon} name="stop" size=${26} /><b>勉強終了</b></button></div>`;
}

// 区切りの音(小さく2回)。音が出せない端末ではふるえだけ
export function chime() {
  try { navigator.vibrate?.([200, 120, 200]); } catch { /* なくてよい */ }
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    const ac = new Ctx();
    [0, 0.35].forEach((at) => {
      const o = ac.createOscillator(), g = ac.createGain();
      o.frequency.value = 880; o.connect(g); g.connect(ac.destination);
      g.gain.setValueAtTime(0.0001, ac.currentTime + at);
      g.gain.exponentialRampToValueAtTime(0.25, ac.currentTime + at + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + at + 0.3);
      o.start(ac.currentTime + at); o.stop(ac.currentTime + at + 0.32);
    });
    setTimeout(() => ac.close(), 1200);
  } catch { /* 音なし */ }
}

// 1本の積み上げ棒グラフ。棒を押すと下に内訳が出る(何を数えるかは渡す前に絞っておく)
export function StackChart({ data, series, height = 120 }) {
  const [sel, setSel] = useState(null);
  const totals = data.map((b) => sum(b.list));
  const max = Math.max(30, ...totals);
  const top = max <= 60 ? Math.ceil(max / 30) * 30 : Math.ceil(max / 60) * 60;
  const picked = data.find((b) => b.id === sel);
  const used = series.filter((x) => data.some((b) => b.list.some((e) => e.key === x.key)));
  return html`<div>
    <div class="chart-scale fine num">${fmtMin(top)}</div>
    <div class="chart" style=${{ height: height + 'px' }}>
      ${data.map((b, i) => html`<button key=${b.id} class=${'col' + (sel === b.id ? ' on' : '')} onClick=${() => setSel(sel === b.id ? null : b.id)} aria-label=${`${b.title} ${fmtMin(totals[i])}`}>
        <span class="stack">${series.map((x) => {
          const m = sum(b.list.filter((e) => e.key === x.key));
          return m ? html`<i key=${x.key} style=${{ height: `${(m / top) * 100}%`, background: x.color }}></i>` : null;
        })}</span><small>${b.label}</small></button>`)}
    </div>
    ${picked && html`<div class="tip"><b>${picked.title}</b> <span class="num">${fmtMin(sum(picked.list))}</span>
      ${series.map((x) => { const m = sum(picked.list.filter((e) => e.key === x.key)); return m ? html`<span key=${x.key} class="leg"><i style=${{ background: x.color }}></i>${x.name} ${fmtMin(m)}</span>` : null; })}</div>`}
    ${used.length > 0 && html`<div class="legend">${used.map((x) => html`<span key=${x.key} class="leg"><i style=${{ background: x.color }}></i>${x.name}</span>`)}</div>`}
  </div>`;
}

// 円グラフ(読書記録と同じ形)。rows = [{key,name,color,min}]
export function Donut({ rows, total, center, sub }) {
  const size = 150, w = 30, r = (size - w) / 2, c = size / 2, len = 2 * Math.PI * r;
  const gap = rows.length > 1 ? 2 : 0;
  let at = 0;
  return html`<svg class="donut" viewBox=${`0 0 ${size} ${size}`} role="img" aria-label=${rows.map((x) => `${x.name} ${fmtMin(x.min)}`).join('、') || '記録なし'}>
    <g transform=${`rotate(-90 ${c} ${c})`}>${rows.length ? rows.map((x) => {
      const l = (x.min / total) * len, o = at; at += l;
      const d = Math.max(0.5, l - gap);
      return html`<circle key=${x.key} cx=${c} cy=${c} r=${r} fill="none" stroke=${x.color} stroke-width=${w} stroke-dasharray=${`${d} ${len - d}`} stroke-dashoffset=${-o} />`;
    }) : html`<circle cx=${c} cy=${c} r=${r} fill="none" stroke="var(--bg2)" stroke-width=${w} />`}</g>
    <text x=${c} y=${c - 5} text-anchor="middle" class="donut-n">${center}</text><text x=${c} y=${c + 13} text-anchor="middle" class="donut-s">${sub}</text></svg>`;
}
