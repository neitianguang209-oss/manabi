// アプリの中で動画を流す(YouTube の埋め込み)。v5(2026-12-18)
//  ・流す前に速さを選べる。教材ごとに覚える(DB study_tracks.speed。全端末で同じ)。決めていない教材は2倍
//  ・1本見終わると、次の本へ自動で進む
//  ・上に「今日のスタート → いま」を出す。見ている場所は数秒ごとに端末へ控える(manabi:pos:教材:集中/ながら)
//  ・「ここで終わる」で、見ていた場所がそのまま「ここまで見た」に入る
//  ・▶ が始まったら時間も自動で測り始める(押しまちがえは今までどおり「取り消し」「まちがえた・やめる」)
import React, { useEffect, useRef, useState } from 'react';
import { html, lsJson, lsSet, today } from './core.js';
import { Icon } from './icons.js';
import * as store from './store.js';
import { lane, shortTitle, mmss, colorOf, withT, labelOf, estMinutes, roundMin, playsOf } from './logic.js';
import { Code, ItemList } from './items.js';
import { MODE, startTrack, RunBtns, runningList } from './parts.js';
import { normaOf } from './plan.js';
import { withMemo } from './setup.js';
import { uuid } from './core.js';
import { NATIVE, keepPlaying, pressPlay, useAwake, useBarColor, YtLogin } from './native.js';

export const SPEEDS = [1, 1.25, 1.5, 1.75, 2];
export const DEFAULT_SPEED = 2;
export const speedOf = (tr) => Number(tr?.speed) || DEFAULT_SPEED;
export const speedText = (v) => `${v}倍`;
export const nextSpeed = (v) => SPEEDS[(SPEEDS.indexOf(v) + 1) % SPEEDS.length] || DEFAULT_SPEED;
export const vidOf = (url) => (String(url || '').match(/(?:[?&]v=|youtu\.be\/|\/embed\/|\/shorts\/|\/live\/)([A-Za-z0-9_-]{11})/) || [])[1] || '';
const sec = (t) => Math.max(0, Math.floor(t || 0));
const at = (tr, n, t) => `${labelOf(tr, n).text}${sec(t) ? ` ${mmss(sec(t))}` : ''}`;

/* ---- 見ている場所の控え(端末だけ) ---- */
const POS = (id, mode) => `manabi:pos:${id}:${mode}`;
// 控えが使えるのは: 18時間以内・記録した場所(スタート)より前に戻っていない
export function getPos(tr, mode) {
  const p = lsJson(POS(tr.id, mode), null);
  if (!p || !p.n || Date.now() - (p.at || 0) > 18 * 3600e3) return null;
  const st = lane(tr, mode), b = st.n || 1;
  // 勉強中に前の動画を見直しているとき(back)は、「次はここ」より前でも使う。base は控えたときの「次はここ」で、ほかの端末で進めたら合わなくなる
  const back = !!tr.started_at && p.base === b && p.from < b;
  if (!back && (p.n < b || (p.n === b && !p.done && sec(p.t) <= sec(st.t)))) return null;
  return { ...p, back };
}
export const clearPos = (id, mode) => lsSet(POS(id, mode), null);
const savePos = (id, mode, p) => lsSet(POS(id, mode), JSON.stringify({ ...p, t: sec(p.t), at: Date.now() }));

// 「今日のスタート → いま」の言葉。いまが分からない(YouTube で見ている)ときは now が空
export function spanOf(tr, mode, pos = getPos(tr, mode)) {
  const next = lane(tr, mode);
  const st = pos?.from && pos.from !== (next.n || 1) ? { n: pos.from, t: 0 } : next; // 選んだ動画から流したときは、そこがスタート(v21)
  const total = tr.items?.length || 0;
  const from = at(tr, st.n || 1, st.t);
  if (!pos) return { from, now: '', moved: 0 };
  const end = pos.done ? pos.n + 1 : pos.n;
  const now = end > total ? '全部見終わり' : pos.done ? `${labelOf(tr, pos.n).text} 見終わり` : at(tr, pos.n, pos.t);
  return { from, now, moved: Math.max(0, end - (st.n || 1)) };
}

/* ---- YouTube の部品を読む(1回だけ) ---- */
let apiP = null;
function loadApi() {
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (!apiP) {
    apiP = new Promise((res, rej) => {
      const prev = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => { prev?.(); res(window.YT); };
      const sc = document.createElement('script');
      sc.src = 'https://www.youtube.com/iframe_api';
      sc.onerror = () => { apiP = null; rej(new Error('YouTube を読み込めませんでした')); };
      document.head.appendChild(sc);
      setTimeout(() => { if (!window.YT?.Player) { apiP = null; rej(new Error('YouTube の読み込みに時間がかかっています。電波を確かめてください')); } }, 15000);
    });
  }
  return apiP;
}

/* ---- 広告なしにする(iPhone・iPad): ひきがたり v1.43.1 と同じやり方 ----
   いちばん外側の画面から YouTube を開いて1回タップしてもらうと、この画面の埋め込みに自分のログイン(Premium)が届く */
const isIOS = () => /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
const isApp = () => window.matchMedia?.('(display-mode: standalone)').matches || !!navigator.standalone;
const deskIPad = () => /Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
let linked = false;
function linkYouTube(onBack) {
  const t0 = Date.now();
  let w = null;
  try { w = window.open(deskIPad() ? 'https://www.youtube.com/t/terms?noapp=1' : 'https://m.youtube.com/?noapp=1', 'manabi-yt-link'); } catch { /* 開けない */ }
  if (!w) return false;
  let left = document.visibilityState === 'hidden';
  const away = () => { left = true; };
  const back = () => {
    if (document.visibilityState !== 'visible') { left = true; return; }
    if (Date.now() - t0 < 2500) return;
    let closed = false;
    try { closed = !!w.closed; } catch { /* 見えない */ }
    if (!left && !closed) return;
    off(); linked = true;
    try { w.close(); } catch { /* 閉じられない */ }
    onBack();
  };
  const poll = setInterval(() => {
    let closed = false;
    try { closed = !!w.closed; } catch { /* 見えない */ }
    if (closed && Date.now() - t0 >= 2500) back();
    else if (Date.now() - t0 > 15 * 60e3) off();
  }, 500);
  function off() {
    clearInterval(poll);
    document.removeEventListener('visibilitychange', back);
    window.removeEventListener('focus', back);
    window.removeEventListener('blur', away);
  }
  document.addEventListener('visibilitychange', back);
  window.addEventListener('focus', back);
  window.addEventListener('blur', away);
  return true;
}

// 画面を切っても流してよい動画か(Premium の特典。true / false / 分からなければ undefined)
const ableOf = (p) => { try { return p.getVideoData?.()?.backgroundable; } catch { return undefined; } };

// 本の並び(今日の範囲を色で): スタートより前は薄く、今日見た所は塗り、いま見ている本は枠
function Dots({ tr, total, from, cur, done, onPick }) {
  const a = Math.max(1, Math.min(from, cur) - 1);
  const b = Math.min(total, Math.max(from, cur) + 4);
  const list = [];
  for (let k = a; k <= b; k += 1) list.push(k);
  return html`<div class="pl-dots" role="group" aria-label="本の並び">
    ${a > 1 && html`<span class="pl-more">…</span>`}
    ${list.map((k) => {
      const today = k >= from && (k < cur || (k === cur && done));
      return html`<button key=${k} class=${'pl-dot' + (k < from ? ' past' : '') + (today ? ' today' : '') + (k === cur ? ' cur' : '') + (k === from ? ' from' : '')}
        aria-label=${`${labelOf(tr, k).text}${k === from ? '(今日のスタート)' : ''}${k === cur ? '(いま)' : ''}`} onClick=${() => onPick(k)}>${labelOf(tr, k).code ? labelOf(tr, k).text : k}</button>`;
    })}
    ${b < total && html`<span class="pl-more">…${total}</span>`}
  </div>`;
}

export function Player({ s, tr, mode, n: pickN, t: pickT, from: pickFrom, home: pickHome, toast, open, onClose }) {
  const items = tr.items || [];
  const total = items.length;
  const st = lane(tr, mode);
  const from = Math.min(st.n || 1, total);
  // どこから流すか: 一覧から選んだ本 > 前回この端末で見ていた場所 > 記録した「次はここ」
  const pos0 = getPos(tr, mode);
  const init = pickN ? { n: pickN, t: pickT || 0 } : pos0 && !pos0.done && pos0.n <= total ? pos0 : pos0?.done && pos0.n < total ? { n: pos0.n + 1, t: 0 } : { n: from, t: st.t || 0 };
  const [n, setN] = useState(Math.min(Math.max(1, init.n), total));
  const [t, setT] = useState(sec(init.t));
  const [dur, setDur] = useState(0);
  const [done, setDone] = useState(false); // いまの本を最後まで見たか
  const [allDone, setAllDone] = useState(false);
  const [rate, setRateS] = useState(speedOf(tr));
  // くり返し(v19): ''=しない / one=この1本 / all=最後まで行ったら最初から。教材ごとに端末で覚える
  const [loop, setLoopS] = useState(() => lsJson('manabi:loop', {})[tr.id] || '');
  const setLoop = (v) => { setLoopS(v); lsSet('manabi:loop', JSON.stringify({ ...lsJson('manabi:loop', {}), [tr.id]: v })); };
  const ends = useRef({}); // この画面で最後まで流した回数 {n: 回数}
  // 流し始めた動画(飛ばした分を「見た」に入れない)。選んだ動画が前回見た範囲の中か次なら、前回の始まりから
  const lap0 = useRef(pickFrom || (pickN ? (pos0?.from && pickN >= pos0.from && pickN <= pos0.n + 1 ? pos0.from : pickN) : pos0?.back ? pos0.from : Math.max(from, pos0?.from || 0)));
  const lap1 = useRef(pickHome || (!pickFrom && lap0.current === pos0?.from && pos0.home) || lap0.current); // 本来の始まり。前の動画をのぞいて戻ったら(閉じて開き直しても)、ここへ戻す
  // 止めた場所を、1秒おきの控えではなくその瞬間の位置で取る(v20。2倍だと控えは2〜3秒手前になる)
  const live = () => { const p = pRef.current; if (!r.current.on || !p?.getCurrentTime) return; try { const x = p.getCurrentTime(); if (x > 0) r.current.t = x; } catch { /* 控えのまま */ } };
  const [turns, setTurns] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [ready, setReady] = useState(false);
  const [err, setErr] = useState('');
  const [hint, setHint] = useState('');
  const [prem, setPrem] = useState(null); // true: Premium が届いている / false: 届いていない / null: まだ分からない
  const [nonce, setNonce] = useState(0);
  const [list, setList] = useState(false);
  const [memo, setMemo] = useState('');
  const wrap = useRef(null);
  const pRef = useRef(null);
  const r = useRef({});
  Object.assign(r.current, { n, t, rate, done, tr, mode, loop, prem });
  const run = runningList(s).find((x) => x.key === tr.id);
  const running = !!run;
  const itemAt = (k) => items.find((x) => x.n === k) || items[k - 1];
  const it = itemAt(n);
  useAwake(playing);
  useBarColor(true, '#0d1411');
  useEffect(() => { document.body.classList.add('noscroll'); return () => document.body.classList.remove('noscroll'); }, []);

  // 控えるのは、一度でも流したあとだけ(一覧を見て回っただけで「進んだ」にしない)
  const remember = (p = {}) => { if (r.current.played) savePos(tr.id, mode, { n: r.current.n, t: r.current.t, done: r.current.done || ends.current[r.current.n] > 0, from: lap0.current, home: lap1.current, base: lane(r.current.tr, mode).n || 1, ...p }); };
  // 専用アプリ(v21): 画面を切っても・ほかのアプリに移っても流しつづけるよう頼む。Premium が届いていて、流しているときだけ
  const hold = (on) => { if (!NATIVE || !!r.current.hold === on) return; r.current.hold = on; keepPlaying(on); };
  // 見えているのに止まったままなら、頼みを取り下げる
  const seenStop = () => {
    clearTimeout(r.current.seen);
    r.current.seen = setTimeout(() => {
      try { if (!r.current.alive || !r.current.hold || document.hidden || pRef.current?.getPlayerState?.() === 1) return; } catch { return; }
      r.current.hold = false; keepPlaying(false, () => { r.current.hold = true; });
    }, 3000);
  };
  // 見えていないあいだに次の動画が始まらなければ、アプリの側から ▶ を押してもらう
  const nudge = () => { const k = r.current.n; if (NATIVE && (r.current.hold || r.current.prem === true)) [2000, 4500, 8000].forEach((ms) => setTimeout(() => { if (r.current.alive && r.current.n === k && !r.current.on && document.hidden) pressPlay(); }, ms)); };
  // くり返した分(2回目から)を記録に足す。1回目は「ここまで見た」の記録で数える
  const flushLoops = () => { let sum = 0; Object.entries(ends.current).forEach(([k, c]) => { if (c > 1) { sum += c - 1; store.replay(tr.id, Number(k), mode, c - 1).catch(() => toast({ text: 'くり返した回数を送れませんでした' })); } }); ends.current = {}; return sum; };
  // 全部くり返すとき: この周を記録してから最初に戻る
  const nextLap = async () => {
    const now = store.getState().tracks.find((x) => x.id === tr.id) || tr, p = lane(now, mode), x = runningList(store.getState()).find((y) => y.key === tr.id);
    const a = lap0.current;
    const time = mode === 'listen' ? { minutes: roundMin(estMinutes(now, a, total, { startT: a === p.n ? p.t : 0, speed: r.current.rate })) || 0 } : { secs: x ? Math.min(86400, Math.max(1, Math.round(x.ms() / 1000))) : 0 };
    try { const { r: v } = await store.bulkMove({ id: tr.id, mode, from: a, next_n: total + 1, ...time }); toast({ text: v.lap > 1 ? `${v.lap - 1}周目を記録しました。${v.lap}周目に入ります` : '最後まで記録しました。最初から流します' }); }
    catch (e) { toast({ text: `この周を記録できませんでした(${e.message})` }); }
    r.current.played = false; lap0.current = 1; lap1.current = 1; clearPos(tr.id, mode);
    if (r.current.alive) go(1); // 画面を閉じていたら流さない
  };

  // プレーヤーを作る(作り直しは nonce を上げる)
  useEffect(() => {
    let gone = false, p = null, check = null;
    setReady(false); setErr('');
    loadApi().then((YT) => {
      if (gone || !wrap.current) return;
      const host = document.createElement('div');
      wrap.current.innerHTML = '';
      wrap.current.appendChild(host);
      const first = itemAt(r.current.n);
      p = new YT.Player(host, {
        host: 'https://www.youtube.com',
        width: '100%', height: '100%',
        videoId: vidOf(first?.url),
        playerVars: { start: sec(r.current.t), playsinline: 1, rel: 0, autoplay: 0, origin: location.origin },
        events: {
          onReady: () => {
            if (gone) return;
            pRef.current = p;
            setReady(true);
            r.current.goal = sec(r.current.t);
            // 「見る」を押して開いたので、そのまま流し始める(iPhone で始まらないときは ▶ を1回)
            try { p.setPlaybackRate(r.current.rate); p.playVideo(); } catch { /* まだ */ }
            setTimeout(() => { if (!gone && !r.current.on) setHint('始まらないときは、動画の上の ▶ を押してください'); }, 2500);
          },
          onStateChange: (e) => {
            if (gone) return;
            const code = e.data;
            if (code === 1) {
              r.current.on = true; clearTimeout(r.current.seen);
              // 流れ始めが頼んだ場所と違ったら合わせる(YouTube は区切りのよい所から始めることがある)
              const goal = r.current.goal; r.current.goal = null;
              if (goal > 0) { try { if (Math.abs(p.getCurrentTime() - goal) > 0.7) p.seekTo(goal, true); } catch { /* 無視 */ } }
              setPlaying(true); setHint(''); r.current.played = true;
              // 本が変わると YouTube が速さを1倍に戻すことがあるので、流れ始めるたびにかけ直す
              try { if (p.getPlaybackRate() !== r.current.rate) p.setPlaybackRate(r.current.rate); } catch { /* 無視 */ }
              try { const d = p.getDuration(); if (d) setDur(d); } catch { /* 無視 */ }
              const now = store.getState().tracks.find((x) => x.id === tr.id);
              // ながらで測りはじめたまま集中で開いたら、集中で測り直す(逆は、集中の時間が消えるのでしない)
              if (now && (!now.started_at || (now.started_mode === 'listen' && mode !== 'listen'))) startTrack(tr, mode, toast, mode !== 'listen');
              else if (now?.paused_at && (now.started_mode || 'focus') === mode) store.pauseTrack(tr.id, false).catch(() => {}); // 流し始めたら時計も動かす(集中の時計を、ながらで進めない)
              if (r.current.prem || ableOf(p) === true) hold(true);
              clearTimeout(check);
              check = setTimeout(() => {
                const v = ableOf(p);
                if (typeof v !== 'boolean') return;
                setPrem(v);
                try { if (!v) hold(false); else if (p.getPlayerState() === 1) hold(true); } catch { /* 無視 */ }
              }, 1500);
            } else if (code === 2) {
              setPlaying(false); live(); setT(r.current.t); remember();
              // 画面を見ながら止めたときだけ「流しつづける」をやめる(画面を切った瞬間に端末が止めた分は、アプリの側が流し直す)。
              // 端末が止めてから画面が「隠れた」になるまで1〜2秒かかることがあるので、長めに待ってから決める。それでも行き違ったら、裏にいるアプリの側が断る
              seenStop();
            }
            else if (code === 0) {
              setPlaying(false);
              // 見終わった → 次の本へ(くり返しなら、もう一度か最初から)
              const k = r.current.n;
              if (r.current.loop === 'one') {
                ends.current[k] = (ends.current[k] || 0) + 1; setTurns(ends.current[k]);
                r.current.on = false; r.current.t = 0;
                try { p.seekTo(0, true); p.playVideo(); } catch { /* 無視 */ }
                nudge();
                return;
              }
              if (ends.current[k]) ends.current[k] += 1;
              if (r.current.loop === 'all' && k >= total) { flushLoops(); nextLap(); return; }
              if (k < total) {
                const nx = itemAt(k + 1);
                r.current.on = false; r.current.n = k + 1; r.current.t = 0; r.current.done = false;
                setN(k + 1); setT(0); setDone(false); setDur(0);
                remember({ n: k + 1, t: 0, done: false });
                try { p.loadVideoById({ videoId: vidOf(nx?.url), startSeconds: 0 }); } catch { /* 無視 */ }
                nudge();
                toast({ text: `${labelOf(tr, k).text} おわり。${labelOf(tr, k + 1).text}へ進みます` });
              } else {
                r.current.done = true; setDone(true); setAllDone(true); hold(false);
                remember({ done: true });
              }
            }
          },
          onError: (e) => {
            if (gone) return;
            hold(false); // 流せないまま画面を切ったとき、無音で起きつづけない
            setErr(e.data === 101 || e.data === 150 || e.data === 153 ? 'この動画はアプリの中では流せません。下の「YouTubeで開く」から見てください' : 'この動画を読み込めませんでした');
          },
        },
      });
    }).catch((e) => { if (!gone) setErr(e.message); });
    return () => {
      live(); gone = true; clearTimeout(check); clearTimeout(r.current.seen); hold(false);
      try { p?.destroy(); } catch { /* 無視 */ }
      pRef.current = null;
      if (wrap.current) wrap.current.innerHTML = '';
    };
  }, [nonce]);

  // 1秒ごとに位置を読み、5秒ごとに端末へ控える
  useEffect(() => {
    if (!ready) return undefined;
    let i = 0;
    const id = setInterval(() => {
      const p = pRef.current;
      if (!p?.getCurrentTime || !r.current.on) return;
      let now = 0;
      try { now = p.getCurrentTime() || 0; } catch { return; }
      r.current.t = now;
      setT(now);
      let d = dur;
      if (!d) { try { d = p.getDuration() || 0; if (d) setDur(d); } catch { /* 無視 */ } }
      // 最後の20秒まで来たら「見終わった」とみなす(エンドカードを見ずに閉じても次から始まるように)
      const fin = d > 60 && now >= d - 20;
      if (d && fin !== r.current.done) { r.current.done = fin; setDone(fin); }
      i += 1;
      if (i % 5 === 0) remember();
    }, 1000);
    const hide = () => { if (document.visibilityState === 'hidden') { live(); remember(); } else if (r.current.hold) seenStop(); }; // 裏で止めて戻ったときも、止まったままなら取り下げる
    document.addEventListener('visibilitychange', hide);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', hide); };
  }, [ready, dur]);

  // 閉じるときも控える
  useEffect(() => { r.current.alive = true; return () => { r.current.alive = false; live(); remember(); flushLoops(); }; }, []);

  const go = (k, tt = 0, play = true) => {
    if (k < 1 || k > total) return;
    const p = pRef.current;
    r.current.on = false; r.current.goal = tt; r.current.n = k; r.current.t = tt; r.current.done = false;
    if (k < lap0.current) lap0.current = k; else if (lap0.current < lap1.current && k >= lap1.current) lap0.current = lap1.current;
    setN(k); setT(tt); setDone(false); setDur(0); setAllDone(false); setTurns(ends.current[k] || 0);
    remember({ n: k, t: tt, done: false });
    if (!p) return;
    const v = vidOf(itemAt(k)?.url);
    try { play ? p.loadVideoById({ videoId: v, startSeconds: tt }) : p.cueVideoById({ videoId: v, startSeconds: tt }); } catch { /* 無視 */ }
    if (play) nudge();
  };
  const setRate = (v) => {
    r.current.rate = v; setRateS(v);
    try { pRef.current?.setPlaybackRate(v); } catch { /* 無視 */ }
    store.setSpeed(tr.id, v);
  };
  const seek = (d) => {
    const p = pRef.current;
    if (!p) return;
    try { p.seekTo(Math.max(0, (p.getCurrentTime() || 0) + d), true); } catch { /* 無視 */ }
  };
  const toggle = () => {
    const p = pRef.current;
    if (!p) return;
    if (playing) { hold(false); try { p.pauseVideo(); } catch { /* 無視 */ } return; }
    try { p.playVideo(); } catch { /* 無視 */ }
    // iPhone は最初の1回だけ、動画の上の ▶ を直接押さないと始まらないことがある
    setTimeout(() => { try { if (pRef.current?.getPlayerState?.() !== 1) setHint('始まらないときは、動画の上の ▶ を押してください'); } catch { /* 無視 */ } }, 1800);
  };
  // 見ている場面をメモ(いまの本・いまの時間つき。あとで「見直したいところ」から、その場面を開ける)
  const addMemo = () => {
    live();
    const m = { id: uuid(), n: r.current.n, t: sec(r.current.t), text: memo.trim().slice(0, 100), day: today() };
    store.savePref('study_setup', withMemo(store.getState(), tr.id, m)).then(() => {
      setMemo('');
      toast({ text: `${at(tr, m.n, m.t)}をメモしました` });
    }).catch((err) => toast({ text: err.message }));
  };
  const finish = () => {
    live(); hold(false);
    try { pRef.current?.pauseVideo(); } catch { /* 無視 */ }
    const again = ends.current[r.current.n] > 0;
    if (again && r.current.done && sec(r.current.t) > 30) ends.current[r.current.n] += 1; // 終わりぎわで止めた回も1回
    const pos = r.current.played ? { n: r.current.n, t: sec(r.current.t), done: r.current.done || again, from: lap0.current, home: lap1.current } : null;
    remember();
    const looped = flushLoops();
    if (pos && looped) pos.looped = looped;
    open({ type: 'move', id: tr.id, mode, pos, end: running });
  };
  const outside = () => { live(); hold(false); try { pRef.current?.pauseVideo(); } catch { /* 無視 */ } remember(); };

  // パソコンのキー: スペース=再生/停止、←→=10秒、< >=速さ、N=次の本
  useEffect(() => {
    const key = (e) => {
      if (/input|textarea|select/i.test(e.target.tagName)) return;
      if (e.key === ' ' || e.key === 'k') { e.preventDefault(); toggle(); }
      else if (e.key === 'ArrowLeft' || e.key === 'j') seek(-10);
      else if (e.key === 'ArrowRight' || e.key === 'l') seek(10);
      else if (e.key === '>' || e.key === '.') setRate(SPEEDS[Math.min(SPEEDS.length - 1, SPEEDS.indexOf(r.current.rate) + 1)] || DEFAULT_SPEED);
      else if (e.key === '<' || e.key === ',') setRate(SPEEDS[Math.max(0, SPEEDS.indexOf(r.current.rate) - 1)] || 1);
      else if (e.key === 'n' || e.key === 'N') go(r.current.n + 1);
      else if (e.key === 'Escape') close();
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });

  // 今日のノルマ(この教材がノルマの教材のとき)
  const norma = normaOf(s, today());
  const span = spanOf(tr, mode, { n, t, done, from: lap0.current });
  const normaLeft = mode === 'focus' && norma?.unit === '本' && norma.sub.id === tr.subject_id && s.tracks.find((x) => x.subject_id === norma.sub.id && x.kind === 'video' && x.items?.length)?.id === tr.id
    ? Math.max(0, norma.left - span.moved) : null;
  const ytUrl = withT(it?.url, sec(t));
  const ios = isIOS() && !NATIVE;
  // ながらは、閉じる=聞き終わり。「どこまで聞いた？」へそのまま進む(専用アプリだけ。ほかは今までどおり YouTube で聞く)
  const close = () => (mode === 'listen' && running && r.current.played ? finish() : onClose());

  return html`<div class="player" style=${{ '--tc': colorOf(s, tr.subject_id) }} role="dialog" aria-label="動画を見る">
    <div class="pl-top">
      <button class="pl-x" onClick=${close}><${Icon} name="x" size=${18} />${running && mode !== 'listen' ? '閉じる(測るのは続く)' : '閉じる'}</button>
      <span class=${'pl-mode ' + mode}><${Icon} name=${mode === 'listen' ? 'ear' : 'play'} size=${13} />${MODE[mode]}</span>
      ${prem === true && html`<span class="pl-prem">Premium</span>`}
    </div>
    <div class="pl-video"><div ref=${wrap} class="pl-frame"></div>
      ${!ready && !err && html`<p class="pl-load">読み込み中…</p>`}
      ${err && html`<p class="pl-load err">${err}</p>`}</div>

    <div class="pl-body">
      ${NATIVE && html`<${YtLogin} key=${nonce} prem=${prem} toast=${toast} quiet=${true} onDone=${() => { setPrem(null); setNonce((x) => x + 1); }} />`}
      <p class="pl-title"><${Code} tr=${tr} n=${n} /><span>${shortTitle(it?.title)}<small class="num">${n}/${total}本目</small></span></p>

      <div class="pl-ctrl">
        <button class="pl-b" onClick=${() => go(n - 1)} disabled=${n <= 1} aria-label="前の本"><${Icon} name="prev" size=${20} /></button>
        <button class="pl-b" onClick=${() => seek(-10)} aria-label="10秒もどる">−10</button>
        <button class="pl-b big" onClick=${toggle} disabled=${!ready} aria-label=${playing ? '止める' : '流す'}>${playing ? html`<span class="pl-pause"></span>` : html`<${Icon} name="play" size=${30} />`}</button>
        <button class="pl-b" onClick=${() => seek(10)} aria-label="10秒すすむ">＋10</button>
        <button class="pl-b" onClick=${() => go(n + 1)} disabled=${n >= total} aria-label="次の本"><${Icon} name="next" size=${20} /></button>
      </div>
      <p class="pl-time num">${mmss(sec(t)) || '0:00'}${dur ? ` / ${mmss(sec(dur))}` : ''}${hint && html`<span class="pl-hint">${hint}</span>`}</p>

      ${run && html`<${RunBtns} x=${run} toast=${toast} onEnd=${finish} onToggle=${(was) => { if (!was) hold(false); try { was ? pRef.current?.playVideo() : pRef.current?.pauseVideo(); } catch { /* 無視 */ } }} />`}

      <div class="pl-speed" role="group" aria-label="速さ"><span>速さ</span>
        ${SPEEDS.map((v) => html`<button key=${v} class=${rate === v ? 'on' : ''} aria-pressed=${rate === v} onClick=${() => setRate(v)}>${v}</button>`)}
      </div>

      <div class="pl-loop" role="group" aria-label="くり返し"><span>くり返し</span>
        ${[['', 'しない'], ['one', 'この1本'], ...(total > 1 ? [['all', '全部']] : [])].map(([k, l]) => html`<button key=${k} class=${loop === k ? 'on' : ''} aria-pressed=${loop === k} onClick=${() => setLoop(k)}>${l}</button>`)}
      </div>
      ${(turns > 0 || playsOf(tr, n) > 0) && html`<p class="pl-turn num">${[turns ? `いま ${turns}回見終わり` : '', playsOf(tr, n) ? `これまで ${playsOf(tr, n)}回` : ''].filter(Boolean).join(' ・ ')}</p>`}

      <form class="pl-memo" onSubmit=${(e) => { e.preventDefault(); addMemo(); }}>
        <input value=${memo} onInput=${(e) => setMemo(e.target.value)} placeholder="ひとこと(なくてよい)" maxlength="100" aria-label="メモ" />
        <button class="btn" type="submit">ここをメモ</button>
      </form>
      <section class="pl-span">
        <div class="pl-span-row">
          <div><span>今日のスタート</span><b>${span.from}</b></div>
          <i aria-hidden="true">→</i>
          <div class="now"><span>いま</span><b>${allDone ? '全部見終わり' : span.now}</b></div>
        </div>
        <${Dots} tr=${tr} total=${total} from=${lap0.current} cur=${n} done=${done} onPick=${(k) => go(k, 0, playing)} />
        <p class="pl-span-foot"><span>${span.moved > 0 ? html`今日 <b>${span.moved}本</b> 進んだ` : 'スタートの本を見ています'}</span>
          ${normaLeft != null && html`<span class=${'pl-norma' + (normaLeft ? '' : ' ok')}>${normaLeft ? `ノルマまで あと${normaLeft}本` : 'ノルマ達成'}</span>`}</p>
      </section>

      ${!run && html`<button class="btn primary wide" onClick=${finish}><${Icon} name="flag" size=${16} />${r.current.played ? `ここで終わる(${done || allDone ? `${labelOf(tr, n).text}まで見た` : `${at(tr, n, t)}まで`}を記録)` : 'どこまで見たかを記録する'}</button>`}

      <button class="link pl-listbtn" onClick=${() => setList(!list)} aria-expanded=${list}>${list ? '一覧をしまう' : `全${total}本の一覧から選ぶ`}</button>
      ${list && html`<${ItemList} tr=${tr} cur=${n} onPick=${(k) => { go(k, 0, playing); setList(false); }} />`}

      <div class="pl-foot">
        ${it?.url && html`<a class="btn small" href=${ytUrl} target="_blank" rel="noopener" onClick=${outside}>YouTubeで開く(${at(tr, n, t)}から)</a>`}
        ${ios && !linked && prem !== true && html`<button class="btn small" onClick=${() => { if (!linkYouTube(() => { setNonce((x) => x + 1); toast({ text: 'つなぎました。▶ を押してください' }); })) toast({ text: 'YouTube を開けませんでした。もう一度押してください' }); }}>広告なしにする</button>`}
      </div>
      ${ios && !linked && prem === false && html`<p class="fine">広告が出るときは「広告なしにする」→ 開いた YouTube の何も無いところを1回タップ → ${isApp() ? '左上の「完了」' : 'このタブに戻る'}。Premium がこの画面に届きます(この画面を開くたびに1回)。</p>`}
      <p class="fine">${NATIVE ? prem === true ? '画面を切っても・ほかのアプリに移っても、流れつづけます。止めるときは、ロック画面の ❚❚ かこの画面で。' : '' : mode === 'listen' ? '画面を消して聞くときは「YouTubeで開く」が確実です(速さは YouTube 側で選びます)。' : 'パソコンはキーでも操作できます: スペース=流す/止める、←→=10秒、< >=速さ、N=次の本'}</p>
    </div>
  </div>`;
}
