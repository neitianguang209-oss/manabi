// iPhone・iPad の専用アプリ(ios/)の中で動いているときだけ使う部品(v21)。
//  専用アプリは window.mnNative に印を付けて、この画面を開く。頼みごとは ask で送る(受ける側は ios/App/WebController.swift)
//  ・アプリの中の YouTube に1回ログインすると、動画に自分の Premium が届く(広告なし・画面を切っても流せる)
//  ・「画面を切っても流しつづける」を頼むのは、プレーヤーが backgroundable(Premium の特典)と言っているときだけ
import React, { useEffect, useState } from 'react';
import { html, rpc, getKey, lsSet, lsJson } from './core.js';

export const NATIVE = !!window.mnNative;
export const BUILD = window.mnNative?.build || '';
const ask = (t, more) => window.webkit.messageHandlers.mn.postMessage({ t, ...more });

/* ---- YouTube のログイン(パスワードは Google の画面に直接入れる。まなびは読まない) ---- */
export const ytStatus = () => ask('status').then((r) => !!r?.login);
export const ytLogin = () => ask('login').then((r) => !!r?.login);

// ログインの案内とボタン。prem: true 届いている / false 届いていない / null まだ分からない
export function YtLogin({ prem, toast, onDone, quiet }) {
  const [login, setLogin] = useState(null);
  useEffect(() => { ytStatus().then(setLogin, () => {}); }, []);
  const go = () => ytLogin().then((ok) => { setLogin(ok); if (ok) onDone?.(); else toast({ text: 'まだ YouTube にログインしていません' }); }, () => toast({ text: 'YouTube の画面を開けませんでした' }));
  if (login == null || (quiet && login && prem !== false)) return null;
  const text = !login ? 'YouTube に1回ログインすると、広告なしで、画面を切っても流れます'
    : prem === true ? '自分の Premium で流れています(広告なし・画面を切っても流れます)'
    : prem === false ? 'ログイン済みですが、Premium が届いていません。Premium に入っているアカウントか確かめてください'
    : 'YouTube にログイン済みです';
  return html`<div class=${'ytlogin' + (login && prem !== false ? '' : ' need')}><p>${text}</p>
    <button class=${'btn' + (login ? '' : ' primary')} onClick=${go}>${login ? 'YouTube のアカウントを見る' : 'YouTube にログイン'}</button></div>`;
}

/* ---- 画面を切っても・ほかのアプリに移っても流しつづける ---- */
// 作戦の中身(意味は ios/App/Keep.swift)。アプリを入れ直さなくても直せるように、こちらから渡す
const PLAN = { ways: ['page', 'js'], waits: [0, 0.12, 0.35, 0.8, 1.6, 3, 5, 8], steady: 1.5, linger: 1200, silent: 1 };
// refused を渡すのは「画面を見ながら止めた」とき。アプリがもう裏に回っていたら、端末が止めた分なので断られて refused が呼ばれる
export const keepPlaying = (on, refused) => { if (NATIVE) ask('keep', on ? { on: true, plan: PLAN } : { on: false, seen: !!refused }).then((r) => { if (r?.kept) refused?.(); }, () => {}); };
// アプリの側から ▶ を押してもらう(見えていない画面が自分で流そうとすると、iPhone に断られることがある)
export const pressPlay = () => { if (NATIVE) ask('play').catch(() => {}); };

// 裏でどうなったかの記録を、戻ってきたときに送る(次に直すときの手がかり。動画の題や住所は入れない)
const LOG = 'manabi:bglog';
async function sendLog() {
  if (!getKey()) return;
  try {
    const r = await ask('log');
    const log = [...lsJson(LOG, []), ...(r?.log || [])].slice(-600);
    if (!log.length) return;
    lsSet(LOG, JSON.stringify(log)); // 送れるまで残す
    await rpc('study_bglog_add', 'add', { ios: r.ios, pad: r.pad, build: r.build, log });
    lsSet(LOG, null);
  } catch { /* 次に開いたときに送る */ }
}
if (NATIVE) {
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') setTimeout(sendLog, 2500); });
  setTimeout(sendLog, 6000); // 前回、裏でアプリが終わらされていたときの分
}

/* ---- 画面が暗くならないようにする(動画を流している・時間を測っているあいだ) ---- */
let awakes = 0; // 頼んでいる画面の数(勉強中の画面の上にプレーヤーが重なるので、両方やめるまで明るいままにする)
const awake = (d) => { const was = awakes > 0; awakes += d; if (was !== awakes > 0) ask('awake', { on: awakes > 0 }).catch(() => {}); };
export function useAwake(on) {
  useEffect(() => {
    if (!on) return undefined;
    if (NATIVE) { awake(1); return () => awake(-1); }
    if (!navigator.wakeLock) return undefined;
    let lock = null, gone = false;
    const get = () => { if (document.visibilityState === 'visible') navigator.wakeLock.request('screen').then((l) => { if (gone) l.release(); else lock = l; }).catch(() => {}); };
    get();
    document.addEventListener('visibilitychange', get);
    return () => { gone = true; lock?.release().catch(() => {}); document.removeEventListener('visibilitychange', get); };
  }, [on]);
}

/* ---- いちばん上(時計の行)の色を、いま出している暗い画面に合わせる ---- */
const bars = []; // 重なっている暗い画面の色(最後に出たものを使う。外れる順番が前後しても元に戻る)
let bar0 = [];
const paintBar = () => bar0.forEach(([m, c]) => { m.content = bars.length ? bars[bars.length - 1].color : c; });
export function useBarColor(on, color) {
  useEffect(() => {
    if (!on) return undefined;
    if (!bars.length) bar0 = [...document.querySelectorAll('meta[name="theme-color"]')].map((m) => [m, m.content]);
    const me = { color };
    bars.push(me); paintBar();
    return () => { bars.splice(bars.indexOf(me), 1); paintBar(); };
  }, [on]);
}

/* ---- 動画の開き方(専用アプリ) ---- */
// 専用アプリでは、どの動画もアプリの中で流すのが基本。「YouTube」を選んだ教材だけ、この端末で覚える(ほかの端末の設定は変えない)
const OUT = 'manabi:outyt';
export const nativeHow = (tid) => (lsJson(OUT, {})[tid] ? 'yt' : 'app');
export const setNativeHow = (tid, how) => {
  const m = lsJson(OUT, {});
  if (how === 'yt') m[tid] = 1; else delete m[tid];
  lsSet(OUT, JSON.stringify(m));
};
