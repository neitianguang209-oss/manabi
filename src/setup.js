// 勉強のしかたの設定(hub_prefs.study_setup。全端末で同じ)
//  subjects[科目id].ways = [{ name, min }]  … 科目ごとの「やり方」(動画・単語・文法…)と1日の目安(分。なくてよい)
//  tracks[教材id].how    = 'yt' | 'app'      … 動画の開き方(YouTube へ飛ぶ / アプリの中で流す)。決めていなければ YouTube
import { today } from './core.js';
import { NATIVE, nativeHow } from './native.js';

export const setupOf = (s) => s.prefs?.study_setup || {};
export const waysOf = (s, sid) => setupOf(s).subjects?.[sid]?.ways || [];
//  how … まだ決めていない教材の開き方(最後に選んだもの。v20)
export const howOf = (s, tid) => (NATIVE ? nativeHow(tid) : (setupOf(s).tracks?.[tid]?.how || setupOf(s).how) === 'app' ? 'app' : 'yt');
export const PRESET_WAYS = ['動画', '単語', '文法', 'リスニング', '問題演習', '読む'];

// 「単語 15」のような行を {name, min} に。空行はとばす
export function parseWays(text) {
  const seen = new Set();
  return String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
    const m = l.match(/^(.*?)[\s　:：]+(\d{1,3})\s*分?$/);
    return m ? { name: m[1].trim().slice(0, 12), min: Math.min(600, Number(m[2])) } : { name: l.slice(0, 12), min: 0 };
  }).filter((w) => w.name && !seen.has(w.name) && seen.add(w.name)).slice(0, 8);
}
export const waysText = (ways) => (ways || []).map((w) => (w.min ? `${w.name} ${w.min}` : w.name)).join('\n');

// 今日そのやり方でやった分(集中の記録だけ)
export const wayToday = (s, sid, name, t = today()) => Math.round(s.records
  .filter((r) => r.kind === 'daily' && r.subject_id === sid && r.way === name && r.day === t && r.mode !== 'listen')
  .reduce((a, r) => a + (r.secs ?? (r.minutes || 0) * 60), 0) / 60);

// 保存する中身をつくる(ほかの科目・教材の設定は残す)
export const withSubjectWays = (s, sid, ways) => {
  const cur = setupOf(s);
  return { ...cur, subjects: { ...cur.subjects, [sid]: { ...cur.subjects?.[sid], ways } } };
};
export const withStatus = (s, sid, status, day) => {
  const cur = setupOf(s);
  return { ...cur, subjects: { ...cur.subjects, [sid]: { ...cur.subjects?.[sid], status, ...(status === 'done' ? { done_on: day } : {}) } } };
};
export const doneOn = (s, sid) => setupOf(s).subjects?.[sid]?.done_on || '';
export const withTrackHow = (s, tid, how) => {
  const cur = setupOf(s);
  return { ...cur, how, tracks: { ...cur.tracks, [tid]: { ...cur.tracks?.[tid], how } } };
};

/* ---- 見直しメモ(動画の「ここ大事」。study_setup.tracks[教材id].memos = [{id, n, t, text, day}]) ---- */
export const memosOf = (s, tid) => setupOf(s).tracks?.[tid]?.memos || [];
export const withMemo = (s, tid, memo) => {
  const cur = setupOf(s);
  const list = [...memosOf(s, tid), memo].slice(-200);
  return { ...cur, tracks: { ...cur.tracks, [tid]: { ...cur.tracks?.[tid], memos: list } } };
};
export const withoutMemo = (s, tid, id) => {
  const cur = setupOf(s);
  return { ...cur, tracks: { ...cur.tracks, [tid]: { ...cur.tracks?.[tid], memos: memosOf(s, tid).filter((m) => m.id !== id) } } };
};
// 時間つきのリンク(YouTube は ?t=秒s)
export const memoUrl = (url, t) => (url && t ? url + (url.includes('?') ? '&' : '?') + `t=${Math.floor(t)}s` : url);
