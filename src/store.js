// 勉強の記録。正本は Supabase の study_*(入口は study_api)。端末には控え。
// 読書記録の分は study_load が読むだけで持ってくる(このアプリから読書記録は書き換えない)。
// 押したらすぐ画面に出して、電波がないときは未送信の控え(outbox)にためる
import { rpc, lsSet, lsJson, today, getKey, SB_URL, SB_KEY } from './core.js';
import * as outbox from './outbox.js';
import { learns, lapOf } from './logic.js';

const CACHE = 'manabi:study';
const COVERS = 'manabi:covers';
const FIELDS = ['subjects', 'marks', 'records', 'tracks', 'logs', 'books', 'prefs', 'todo_due', 'syncedAt'];
let state = { subjects: [], marks: [], records: [], tracks: [], logs: [], books: [], prefs: {}, syncedAt: null, ...lsJson(CACHE, {}), covers: lsJson(COVERS, {}), loading: false, error: '' };
const subs = new Set();
const keep = (s) => Object.fromEntries(FIELDS.map((k) => [k, s[k]]));
const set = (patch) => {
  state = { ...state, ...patch };
  if (FIELDS.some((k) => k in patch)) lsSet(CACHE, JSON.stringify(keep(state)));
  subs.forEach((f) => f(state));
};
export const getState = () => state;
export const subscribe = (f) => { subs.add(f); return () => subs.delete(f); };
export const exportData = () => keep(state);

// 送る操作を、手元の中身にも同じように当てはめる
function apply(s, action, a) {
  if (action === 'mark') {
    const same = (m) => m.subject_id === a.subject_id && m.chapter_id === a.chapter_id;
    const m = { ...(s.marks.find(same) || { subject_id: a.subject_id, chapter_id: a.chapter_id }) };
    const col = a.step === 'read' ? 'read_on' : 'solved_on';
    m[col] = a.on ? m[col] || a.day : null;
    return { ...s, marks: [...s.marks.filter((x) => !same(x)), m] };
  }
  if (action === 'record') {
    const rest = s.records.filter((r) => r.id !== a.id);
    return { ...s, records: a.deleted ? rest : [...rest, { ...a }].sort((x, y) => x.day.localeCompare(y.day)) };
  }
  if (action === 'subject') {
    const rest = s.subjects.filter((x) => x.id !== a.id);
    return { ...s, subjects: a.hidden ? rest : [...rest, { ...a }].sort((x, y) => (x.sort ?? 100) - (y.sort ?? 100)) };
  }
  if (action === 'pref') return { ...s, prefs: { ...s.prefs, [a.key]: a.value } };
  if (action === 'master') {
    return { ...s, tracks: s.tracks.map((t) => {
      if (t.id !== a.id) return t;
      const m = { ...(t.mastered || {}) };
      if (a.on) m[a.n] = today(); else delete m[a.n];
      return { ...t, mastered: m };
    }) };
  }
  return s;
}

let writes = 0;
let lastLoad = 0;
export async function load(force = true) {
  if (state.loading || (!force && Date.now() - lastLoad < 30000)) return;
  lastLoad = Date.now();
  set({ loading: true });
  if (outbox.pendingFor('study').length) await outbox.flush();
  const at = writes;
  try {
    const d = await rpc('study_api', 'load');
    if (at !== writes) { set({ loading: false }); load(); return; }
    if (!d.subjects.length && state.subjects.length) { set({ loading: false, error: 'サーバーが空でした。端末の控えを表示しています。' }); return; }
    const merged = outbox.pendingFor('study').reduce((s, it) => apply(s, it.action, it.args), d);
    set({ ...Object.fromEntries(FIELDS.map((k) => [k, merged[k] ?? (k === 'prefs' ? {} : k === 'todo_due' ? 0 : [])])), syncedAt: new Date().toISOString(), loading: false, error: '' });
    loadCovers().catch(() => {});
  } catch (e) { set({ loading: false, error: outbox.isNetErr(e) ? 'つながりませんでした。押したことは端末にためて、つながったら送ります。' : e.message }); }
}

// 本の表紙は重いので、学びに数える本の分だけを1回取って端末に覚える
async function loadCovers() {
  const ids = (state.books || []).filter((b) => b.has_cover && learns(state, b) && !state.covers[b.id]).map((b) => b.id);
  if (!ids.length) return;
  const got = await rpc('study_api', 'covers', { ids: ids.slice(0, 40) });
  const covers = { ...state.covers, ...got };
  try { lsSet(COVERS, JSON.stringify(covers)); } catch { /* 容量いっぱいなら覚えない */ }
  set({ covers });
}

async function send(action, args) {
  const before = keep(state);
  writes += 1;
  set({ ...apply(state, action, args), error: '' });
  // 先に送り待ちがあるときは順番を守って後ろに並べる
  if (!outbox.pendingFor('study').length) {
    try { await rpc('study_api', action, args); return true; } catch (e) {
      if (!outbox.isNetErr(e)) { set(before); throw e; }
    }
  }
  outbox.enqueue('study', 'study_api', action, args);
  outbox.flush();
  return false;
}
outbox.register('study', { fail: (it, e) => { set({ error: `送れなかった勉強の記録があります(${e.message})` }); load(); } });

export const mark = (subjectId, chapterId, step, on) => send('mark', { subject_id: subjectId, chapter_id: chapterId, step, on, day: today() });
export const record = (r) => send('record', r);
export const saveSubject = (s) => send('subject', s);
export const savePref = (key, value) => send('pref', { key, value });
export const master = (id, n, on) => send('master', { id, n, on });

// ---- 続きカード。電波が要る操作なので、送ってから読み直す ----
async function trackCall(action, args) {
  writes += 1;
  const r = await rpc('study_api', action, args);
  await load();
  return r;
}
// 押した瞬間に画面を「計測中」にしてから送る(リンクはすぐ開きたいので待たない)
export function startTrack(id, mode) {
  set({ tracks: state.tracks.map((t) => (t.id === id ? { ...t, started_at: new Date().toISOString(), started_mode: mode, paused_at: null } : t)) });
  return trackCall('start', { id, mode });
}
export const stopTrack = (id, minutes, more = {}) => trackCall('stop', { id, ...(minutes != null ? { minutes } : {}), ...more });
export const progressTrack = (args) => trackCall('progress', args);
// もう一周する(いまの周を「見終わった周」に残して、次の周の1本目に戻す)
export const newLap = (id, mode = 'focus') => trackCall('newlap', { id, mode });
// 一時停止・再開(押した瞬間に画面を変えてから送る)
export function pauseTrack(id, on) {
  set({ tracks: state.tracks.map((t) => {
    if (t.id !== id) return t;
    if (on) return { ...t, paused_at: new Date().toISOString() };
    const gap = t.paused_at ? Date.now() - new Date(t.paused_at).getTime() : 0;
    return { ...t, paused_at: null, started_at: new Date(new Date(t.started_at).getTime() + gap).toISOString() };
  }) });
  return trackCall(on ? 'pause' : 'resume', { id });
}
// 速さ(教材ごと・全端末で同じ)。押した瞬間に画面を変えてから送る。送れなくても流すのは止めない
export function setSpeed(id, speed) {
  writes += 1;
  set({ tracks: state.tracks.map((t) => (t.id === id ? { ...t, speed } : t)) });
  return rpc('study_api', 'speed', { id, speed }).catch(() => {});
}
// 続きカードを進める。直前の状態を覚えておき、10分以内なら取り消せる(押しまちがえても手間にならないように)
export async function moveTrack(args) {
  const tr = state.tracks.find((x) => x.id === args.id);
  const listen = args.mode === 'listen';
  const prev = { t: tr ? (listen ? tr.listen_t : tr.next_t) ?? null : null, started_at: tr?.started_at || null };
  const r = await progressTrack(args);
  const log = r.same ? null : state.logs.find((l) => l.track_id === args.id);
  return { r, undo: log ? () => trackCall('undo', { id: args.id, log_id: log.id, ...prev }) : null };
}
// 動画を何本かまとめて記録する(v7)。
//  from … 見始めた本。いまの「次はここ」と違うときは、先に場所だけ合わせる
//  集中で前の本を見直したとき(次の場所が後ろに戻るとき)は、記録だけ残して「次はここ」は動かさない
export async function bulkMove({ from, ...args }) {
  const tr = state.tracks.find((x) => x.id === args.id);
  const listen = args.mode === 'listen';
  const orig = { n: (listen ? tr.listen_n : tr.next_n) ?? null, t: (listen ? tr.listen_t : tr.next_t) ?? null };
  const started = tr.started_at || null;
  const base = orig.n || tr.next_n || 1;
  const shifted = from !== base;
  const review = !listen && args.next_n < base;
  const origLap = lapOf(tr, args.mode);
  const back = () => trackCall('progress', { id: args.id, mode: args.mode, quiet: true, next_n: base, lap: origLap, ...(orig.t ? { t: orig.t } : {}) });
  // 全部見終わりで止まっていて、1本目から記録するときは、新しい周として始める
  const finished = (tr.items?.length || 0) > 0 && base > tr.items.length;
  if (shifted) await rpc('study_api', finished && from === 1 ? 'newlap' : 'progress', finished && from === 1 ? { id: args.id, mode: args.mode } : { id: args.id, mode: args.mode, quiet: true, next_n: from });
  let mv;
  try { mv = await moveTrack(args); } catch (e) { if (shifted) await back().catch(() => {}); throw e; }
  // 取り消しは、始めた時刻と元の場所まで戻す
  const log = mv.undo && state.logs.find((l) => l.track_id === args.id);
  if (review) await back();
  return { r: mv.r, review, undo: log ? async () => {
    await trackCall('undo', { id: args.id, log_id: log.id, t: orig.t, started_at: started });
    if (shifted || review) await back();
  } : null };
}
export const setMinutes = (id, logId, minutes) => trackCall('minutes', { id, log_id: logId, minutes });
export const saveTrack = (t) => trackCall('track', t);

// ---- 教材なしのタイマー(端末に持つ) ----
const TIMER = 'manabi:timer';
export const getTimer = () => lsJson(TIMER, null);
export function setTimer(v) { lsSet(TIMER, v ? JSON.stringify(v) : null); subs.forEach((f) => f({ ...state })); }

// YouTube の再生リストの中身を読む(Edge Function study-playlist)
export async function readPlaylists(urls) {
  const r = await fetch(`${SB_URL}/functions/v1/study-playlist`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: SB_KEY, 'x-kb-key': getKey() },
    body: JSON.stringify({ urls }),
  });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error === 'bad key' ? '合言葉がちがいます' : d.error || `エラー ${r.status}`);
  return d.lists;
}
