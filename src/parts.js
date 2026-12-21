// いくつもの画面で使う部品: グラフ・測っている時間の帯・始める/止める
import React, { useEffect, useRef, useState } from 'react';
import { html, today, uuid, lsGet, lsSet } from './core.js';
import { Icon } from './icons.js';
import * as store from './store.js';
import { sum, fmtMin, shortTitle, lane, colorOf, entries, counted, goalOf } from './logic.js';
import { spanOf, clearPos, vidOf } from './player.js';
import { howOf } from './setup.js';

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

// 始めた直後は「取り消し」を出す(押しまちがえたとき、記録を残さずにやめられる)
export async function startTrack(tr, mode, toast) {
  toast({ text: `${tr.name}を${MODE[mode]}で測り始めました`, undo: () => store.stopTrack(tr.id, 0).then(() => toast({ text: '取り消しました(記録なし)' })).catch((err) => toast({ text: err.message })) });
  try { await store.startTrack(tr.id, mode); } catch (err) { toast({ text: `時間を測り始められませんでした(${err.message})` }); }
}

// 始めてからこの時間までは「まちがえた」を目立たせる
const EARLY_MS = 3 * 60e3;
const doneLabel = (x) => (x.mode === 'listen' ? '聞き終わった' : x.tr?.kind === 'video' ? '見終わった' : '終わった');
const whereOf = (x) => {
  if (!x.tr) return '教材なし';
  const p = lane(x.tr, x.mode);
  if (x.tr.kind === 'video' && p.n) {
    if (p.finished) return '全部見終わり';
    // プレーヤーで見ていれば「スタート → いま」、YouTube で見ているときはスタートだけ
    const sp = spanOf(x.tr, x.mode);
    return sp.now ? `${sp.from}から → いま ${sp.now}${sp.moved ? `(${sp.moved}本進んだ)` : ''}` : `${sp.from}から ${shortTitle(p.title)}`;
  }
  return shortTitle(p.title) ? `${shortTitle(p.title)}から` : '';
};

// 測っているものを1つの形にそろえる(続きカードと、教材なしのタイマー)
function runningList(s) {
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
    // 長く測ったあとで「記録しない」を押したときだけ確かめる
    if (!keep && x.ms() >= 5 * 60e3 && !window.confirm(`${fmtMin(Math.round(x.ms() / 60000))}測っています。記録しないでやめますか？`)) return false;
    if (x.tr) {
      try {
        const r = await store.stopTrack(x.tr.id, keep ? undefined : 0);
        clearPos(x.tr.id, x.mode);
        toast({ text: keep ? `${fmtMin(r.minutes || 0)}を記録しました` : '測るのをやめました(記録なし)' });
      } catch (err) { toast({ text: err.message }); }
      return true;
    }
    const m = Math.min(1440, Math.max(1, Math.round(x.ms() / 60000)));
    store.setTimer(null);
    if (!keep) { toast({ text: '測るのをやめました(記録なし)' }); return true; }
    try {
      await store.record({ id: uuid(), subject_id: x.timer.subject_id, kind: 'daily', day: today(), minutes: m, mode: x.timer.mode, ...(x.timer.way ? { way: x.timer.way } : {}) });
      toast({ text: `${fmtMin(m)}を記録しました` });
    } catch (err) { store.setTimer(x.timer); toast({ text: err.message }); }
    return true;
  };
  return { toggle, finish };
}

// 測っているものの帯。きょうの画面では大きい「いま勉強中」のカード、ほかの画面では細い帯。
// 押しまちがえたときのために「記録しないでやめる」をいちばん先に置く(始めて3分までは目立たせる)
export function RunningBar({ s, toast, open, big }) {
  const list = runningList(s);
  useTick(list.length > 0);
  const { toggle, finish } = useActions(toast);
  if (!list.length) return null;
  return html`<div>${list.map((x) => {
    const early = x.ms() < EARLY_MS;
    const sub = s.subjects.find((y) => y.id === x.subject_id);
    const quit = html`<button class=${'btn small quit' + (early ? ' early' : '')} onClick=${() => finish(x, false)}>${early ? 'まちがえた・やめる' : '記録しないでやめる'}</button>`;
    const next = x.tr
      ? html`<button class="btn primary" onClick=${() => open({ type: 'move', id: x.tr.id, mode: x.mode })}>${doneLabel(x)} → 記録する</button>`
      : html`<button class="btn primary" onClick=${() => finish(x, true)}>終わる(記録する)</button>`;
    if (!big) {
      return html`<div class=${'run' + (x.paused ? ' paused' : '')} key=${x.key} style=${{ '--tc': colorOf(s, x.subject_id) }}>
        <button class="runhead" onClick=${() => open({ type: 'timer', key: x.key })}><b class="num">${clock(x.ms())}</b><span class="grow">${x.paused ? '一時停止中' : `${MODE[x.mode]}で勉強中`}<span class="fine">${x.name}</span></span><span class="fine">大きく見る</span></button>
        <div class="btnrow">${quit}<button class="btn small" onClick=${() => toggle(x)}>${x.paused ? '再開' : '一時停止'}</button></div>
        <div class="run-next">${next}</div></div>`;
    }
    return html`<section class=${'now' + (x.paused ? ' paused' : '')} key=${x.key} style=${{ '--c': colorOf(s, x.subject_id) }} aria-label="いま勉強中">
      <div class="now-h"><span class="now-k">${x.paused ? '一時停止中' : html`<i class="live"></i>いま ${MODE[x.mode]}で勉強中`}</span>${sub && html`<span class="now-sub">${sub.name}</span>`}</div>
      <b class="now-name">${x.name}</b>
      ${whereOf(x) && html`<span class="now-where">${whereOf(x)}</span>`}
      <button class="now-clock num" onClick=${() => open({ type: 'timer', key: x.key })} aria-label="大きい時計で見る">${clock(x.ms())}<small>大きく見る</small></button>
      <div class="btnrow">${quit}<button class="btn small" onClick=${() => toggle(x)}>${x.paused ? '再開' : '一時停止'}</button></div>
      <div class="run-next">${x.tr?.kind === 'video' && vidOf(x.tr.items?.[0]?.url) && (howOf(s, x.tr.id) === 'app'
        ? html`<button class="btn" onClick=${() => open({ type: 'play', id: x.tr.id, mode: x.mode })}><${Icon} name="play" size=${15} />動画にもどる</button>`
        : lane(x.tr, x.mode).url && html`<a class="btn" href=${lane(x.tr, x.mode).url} target="_blank" rel="noopener"><${Icon} name="play" size=${15} />YouTubeを開き直す</a>`)}${next}${x.tr && html`<button class="link" onClick=${() => finish(x, true)}>場所は変えずに時間だけ記録</button>`}</div>
    </section>`;
  })}</div>`;
}

// 区切りの音(小さく2回)。音が出せない端末ではふるえだけ
function chime() {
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
  // ポモドーロ: 0=ストップウォッチ / 25 / 50(分)。区切りで音とふるえで知らせる(計測は止めない)
  const [pomo, setPomoS] = useState(() => Number(lsGet('manabi:pomo')) || 0);
  const setPomo = (v) => { setPomoS(v); lsSet('manabi:pomo', v ? String(v) : null); };
  const round = useRef(null);
  const ms = x ? x.ms() : 0;
  const nowRound = pomo ? Math.floor(ms / (pomo * 60e3)) : 0;
  useEffect(() => {
    if (round.current != null && nowRound > round.current) chime();
    round.current = nowRound;
  }, [nowRound, pomo]);
  if (!x) return null;
  const early = ms < EARLY_MS;
  const quit = async () => { if (await finish(x, false)) onClose(); };
  const t0 = today();
  const goal = goalOf(s).day;
  const done = sum(entries(s).filter((e) => e.day === t0 && counted(e)));
  const pct = pomo ? (ms % (pomo * 60e3)) / (pomo * 60e3) : Math.min(1, (done + (x.mode === 'listen' ? 0 : ms / 60e3)) / Math.max(1, goal));
  const R = 118, L = 2 * Math.PI * R;
  const left = pomo ? pomo * 60e3 - (ms % (pomo * 60e3)) : 0;
  const rest = pomo && ms % (pomo * 60e3) < 5 * 60e3 && nowRound > 0;
  return html`<div class="timer" style=${{ '--tc': colorOf(s, x.subject_id) }} role="dialog" aria-label="勉強の時間">
    <button class="timer-x" onClick=${onClose}>閉じる(計測は続きます)</button>
    ${early && html`<button class="timer-oops" onClick=${quit}>まちがえて始めた？ → 記録しないでやめる</button>`}
    <h2>${x.name}</h2>
    ${whereOf(x) && html`<p class="timer-where">${whereOf(x)}</p>`}
    <div class="tring">
      <svg viewBox="0 0 260 260" aria-hidden="true"><circle cx="130" cy="130" r=${R} class="bg" /><circle cx="130" cy="130" r=${R} class="fg" stroke-dasharray=${`${L * pct} ${L}`} transform="rotate(-90 130 130)" /></svg>
      <div class="tring-c"><span class="timer-state">${x.paused ? '一時停止中' : rest ? 'ひと休みしてもOK' : `${MODE[x.mode]}で勉強中`}</span>
        <b class="timer-clock num">${clock(ms)}</b>
        <span class="tring-s num">${pomo ? `${nowRound + 1}回目 ・ 区切りまで ${clock(left)}` : `今日 ${fmtMin(done + Math.floor(x.mode === 'listen' ? 0 : ms / 60e3))} / 目標 ${fmtMin(goal)}`}</span></div>
    </div>
    ${pomo > 0 && html`<div class="pomo-dots" aria-label=${`${nowRound}回おわり`}>${[0, 1, 2, 3].map((i) => html`<i key=${i} class=${i < nowRound % 4 ? 'on' : ''}></i>`)}</div>`}
    <div class="seg timer-seg" role="group" aria-label="区切り">${[[0, '区切りなし'], [25, '25分ごと'], [50, '50分ごと']].map(([v, l]) => html`<button key=${v} class=${pomo === v ? 'on' : ''} aria-pressed=${pomo === v} onClick=${() => setPomo(v)}>${l}</button>`)}</div>
    <div class="timer-btns">
      <button class="btn" onClick=${() => toggle(x)}>${x.paused ? '再開' : '一時停止'}</button>
      ${x.tr
        ? html`<button class="btn primary" onClick=${() => open({ type: 'move', id: x.tr.id, mode: x.mode })}>${doneLabel(x)} → 記録する</button>
          <button class="btn" onClick=${() => { finish(x, true); onClose(); }}>場所は変えずに時間だけ記録</button>`
        : html`<button class="btn primary" onClick=${() => { finish(x, true); onClose(); }}>終わる(記録する)</button>`}
      ${!early && html`<button class="btn" onClick=${quit}>記録しないでやめる</button>`}
    </div>
  </div>`;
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

export function Countdown({ sub, t, daysBetween }) {
  const left = daysBetween(t, sub.exam_date);
  return html`<div class="count"><span>${left > 0 ? '目標まで' : left === 0 ? '目標日' : '目標日を過ぎました'}</span>
    <b class="num">${left > 0 ? left : left === 0 ? '今日' : -left}<small>${left === 0 ? '' : '日'}</small></b><span>${+sub.exam_date.slice(5, 7)}/${+sub.exam_date.slice(8)}</span></div>`;
}
