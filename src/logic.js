// 画面に出す数字の計算(通信はしない)。時間の決まり:
//  ・「勉強」は資格・英語などの科目だけ。趣味の科目と読書は hobby として外に出す(v7)
//  ・集中して見た分を「勉強時間」(目標・ノルマ)に数える
//  ・ながら聞きの分は「ながらの時間」として別に数え、目標にも習得にも入れない
import { addDays, daysBetween, weekStart } from './core.js';
import { stepOf } from './plan.js';

export const PASS = 60; // 過去問の合格の目安(%)
export const MASTER = 80; // 章の問題がこの割合以上なら「身についた」

// 色は科目の並び順で固定(絞り込んでも塗り直さない)。--s7 は本の学びに取っておく
const SLOTS = ['--s1', '--s2', '--s3', '--s4', '--s5', '--s6', '--s8'];
export const colorOf = (s, key) => {
  if (key === 'books') return 'var(--s7)';
  const i = s.subjects.findIndex((x) => x.id === key);
  return i < 0 ? 'var(--ink3)' : `var(${SLOTS[i % SLOTS.length]})`;
};
export const nameOf = (s, key) => (key === 'books' ? '本の学び' : s.subjects.find((x) => x.id === key)?.name || 'ほかの科目');
export const seriesOf = (s) => [...s.subjects.map((x) => x.id), 'books'].map((key) => ({ key, name: nameOf(s, key), color: colorOf(s, key) }));
export const isHobby = (s, key) => key === 'books' || /趣味/.test(s.subjects.find((x) => x.id === key)?.tag || '');

/* ---- 読書の学び ---- */
export const GENRE = {
  'liberal-philosophy': '哲学・思想', 'liberal-psychology': '心理学', 'liberal-history': '歴史・伝記', 'liberal-politics': '政治・国際',
  'liberal-society': '社会', 'liberal-economy': '経済', 'liberal-science': '科学・技術', 'liberal-art': '芸術・文化', 'liberal-language': '言葉',
  'nonfiction-report': 'ルポ', 'nonfiction-bio': '伝記・人物', 'nonfiction-memoir': '体験記',
};
const MAJOR = { novel: '小説', nonfiction: 'ノンフィクション', liberal: '教養', business: 'ビジネス・実用', selfhelp: '自己啓発' };
export const genreOf = (b) => GENRE[(b.minor || [])[0]] || MAJOR[b.maj] || 'その他';
// 指定がなければ 教養・ノンフィクション・新書 を学びに数える
export const autoLearn = (b) => b.maj === 'liberal' || b.maj === 'nonfiction' || (b.format === 'shinsho' && b.maj !== 'novel');
export const learns = (s, b) => s.prefs?.study_books?.[b.id] ?? autoLearn(b);

/* ---- 時間の一覧 ---- */
// {day, min, mode:'focus'|'listen'|'book', key: 科目id か 'books', r?: 記録, book?: 本}
// 秒まで残した記録(v16)は秒で、昔の記録は分で数える
export const secOf = (r) => r.secs ?? (r.minutes || 0) * 60;
export const fmtSec = (x) => {
  const n = Math.max(0, Math.round(x)), h = Math.floor(n / 3600), m = Math.floor(n / 60) % 60, c = n % 60;
  return [h ? `${h}時間` : '', m ? `${m}分` : '', c || !n ? `${c}秒` : ''].join('');
};
// 1件の時間。秒があれば「12分34秒」、なければ「12分」
export const recTime = (r) => (r.secs != null ? fmtSec(r.secs) : fmtMin(r.minutes || 0));
// 一覧に出す記録。時間なしでページだけ残したものも入れる(押して直せるように)。並びは記録した順
export function rowsOf(s) {
  const byRec = new Map(s.logs.filter((l) => l.record_id).map((l) => [l.record_id, l]));
  const out = entries(s).filter((e) => e.r).map((e) => { const log = byRec.get(e.r.id); return { ...e, log, at: log?.created_at || e.r.updated_at || '' }; });
  s.logs.forEach((l) => {
    const tr = !l.record_id && !l.minutes && l.from_n !== l.to_n && s.tracks.find((x) => x.id === l.track_id);
    if (tr) out.push({ day: l.day, min: 0, mode: l.mode === 'listen' ? 'listen' : 'focus', key: tr.subject_id, hobby: isHobby(s, tr.subject_id), r: { id: `log:${l.id}`, track_id: tr.id }, log: l, at: l.created_at || '' });
  });
  return out.sort((a, b) => a.day.localeCompare(b.day) || a.at.localeCompare(b.at));
}
export function entries(s) {
  const out = [];
  s.records.forEach((r) => {
    if (r.kind === 'daily' && r.minutes > 0) out.push({ day: r.day, min: secOf(r) / 60, mode: r.mode === 'listen' ? 'listen' : 'focus', key: r.subject_id, hobby: isHobby(s, r.subject_id), r });
  });
  (s.books || []).forEach((b) => {
    if (!learns(s, b)) return;
    Object.entries(b.days || {}).forEach(([day, m]) => out.push({ day, min: Number(m), mode: 'book', key: 'books', hobby: true, book: b }));
  });
  return out.sort((a, b) => a.day.localeCompare(b.day));
}
export const counted = (e) => !e.hobby && e.mode !== 'listen';
export const heard = (e) => !e.hobby && e.mode === 'listen';
export const studied = (e) => !e.hobby;
// 動画 / 参考書・問題 / 教材なし のどれか(同じ科目でも分けて数える。v15)
export const KIND_LABEL = { video: '動画', book: '参考書・問題', none: '教材なし' };
export const kindOfEntry = (s, e) => {
  const tr = e.r?.track_id && s.tracks.find((x) => x.id === e.r.track_id);
  return tr ? (tr.kind === 'video' ? 'video' : 'book') : e.r?.way === '動画' ? 'video' : 'none';
};
// ながらの時間は測らず、動画の長さから出した目安だけ(v15)。数字の前に「約」を付ける
export const about = (m) => `約${fmtMin(m)}`;
// 「1時間20分 ・ ながら 約45分」。勉強時間は集中だけ
export const timeText = (list) => { const f = sum(list.filter(counted)), l = sum(list.filter(heard)); return [f ? fmtMin(f) : '', l ? `ながら ${about(l)}` : ''].filter(Boolean).join(' ・ '); };
export const sum = (list) => Math.round(list.reduce((a, e) => a + e.min, 0));
export const fmtMin = (m) => {
  const n = Math.round(m);
  return n >= 60 ? `${Math.floor(n / 60)}時間${n % 60 ? `${n % 60}分` : ''}` : `${n}分`;
};
export function streak(list, t) {
  const days = new Set(list.filter(counted).map((e) => e.day));
  let n = 0;
  for (let d = days.has(t) ? t : addDays(t, -1); days.has(d); d = addDays(d, -1)) n += 1;
  return n;
}
export const goalOf = (s) => ({ day: 60, week: 360, ...(s.prefs?.study_goal || {}) });

// 期間の中の記録。unit = day / week / month / year / all
export function within(list, unit, anchor) {
  if (unit === 'all') return list;
  if (unit === 'day') return list.filter((e) => e.day === anchor);
  if (unit === 'week') { const a = weekStart(anchor), b = addDays(a, 6); return list.filter((e) => e.day >= a && e.day <= b); }
  const p = anchor.slice(0, unit === 'month' ? 7 : 4);
  return list.filter((e) => e.day.startsWith(p));
}

// グラフの1本ずつ。unit = week(7日) / month(その月の日) / year(12か月)
export function buckets(list, unit, anchor) {
  const out = [];
  if (unit === 'week') {
    const from = weekStart(anchor);
    for (let i = 0; i < 7; i += 1) { const d = addDays(from, i); out.push({ id: d, label: '月火水木金土日'[i], title: `${+d.slice(5, 7)}/${+d.slice(8)}`, list: list.filter((e) => e.day === d) }); }
  } else if (unit === 'month') {
    const ym = anchor.slice(0, 7);
    for (let d = `${ym}-01`; d.startsWith(ym); d = addDays(d, 1)) { const n = +d.slice(8); out.push({ id: d, label: n === 1 || n % 5 === 0 ? String(n) : '', title: `${+d.slice(5, 7)}/${n}`, list: list.filter((e) => e.day === d) }); }
  } else {
    for (let m = 1; m <= 12; m += 1) { const ym = `${anchor.slice(0, 4)}-${String(m).padStart(2, '0')}`; out.push({ id: ym, label: String(m), title: `${m}月`, list: list.filter((e) => e.day.startsWith(ym)) }); }
  }
  return out;
}

/* ---- 進み具合と習得 ---- */
export const chapterPassed = (s, subjectId, chapterId) => !!chapterId && s.records.some((r) => r.kind === 'score' && r.subject_id === subjectId && r.chapter_id === chapterId && r.total > 0 && (r.correct / r.total) * 100 >= MASTER);
// ながらで いちばん先まで聞いたところ(その周の分)
const heardCache = new WeakMap();
function heardTo(s, tr) {
  if (!heardCache.has(s.logs)) {
    const m = {};
    s.logs.forEach((l) => { if (l.mode === 'listen') { const k = `${l.track_id}:${l.lap || 1}`; m[k] = Math.max(m[k] || 0, l.to_n || 0); } });
    heardCache.set(s.logs, m);
  }
  // 周が変わったら「聞いた」も その周の分だけ数える
  return Math.max(tr.listen_n || 0, heardCache.get(s.logs)[`${tr.id}:${lapOf(tr, 'listen')}`] || 0);
}
// 1本ごとの状態: mastered(身についた) > seen(集中で見た) > heard(聞いただけ) > none
export function itemState(s, tr, it) {
  if (tr.mastered?.[it.n] || chapterPassed(s, tr.subject_id, it.chapter_id)) return 'mastered';
  if (it.n < (tr.next_n || 1)) return 'seen';
  if (it.n < heardTo(s, tr)) return 'heard';
  return 'none';
}
export const STATE_LABEL = { mastered: '身についた', seen: '集中で見た', heard: '聞いただけ', none: 'まだ' };
export function countStates(s, tr) {
  const c = { mastered: 0, seen: 0, heard: 0, none: 0 };
  (tr.items || []).forEach((it) => { c[itemState(s, tr, it)] += 1; });
  return c;
}

// 目標日までの残りと、間に合わせるための1週間の章の数
export function paceOf(sub, done, t) {
  if (!sub.exam_date) return null;
  const left = daysBetween(t, sub.exam_date);
  const total = sub.chapters.length;
  const rest = total - done;
  const from = sub.start_date && sub.start_date > t ? sub.start_date : t;
  const weeks = Math.max(1, Math.ceil(daysBetween(from, sub.exam_date) / 7));
  const span = sub.start_date ? daysBetween(sub.start_date, sub.exam_date) : 0;
  const should = span > 0 ? Math.floor(total * Math.min(1, Math.max(0, daysBetween(sub.start_date, t) / span))) : 0;
  return { left, rest, perWeek: Math.ceil(rest / weeks), late: Math.max(0, should - done), notYet: !!sub.start_date && sub.start_date > t };
}

/* ---- 動画の場所 ---- */
export const shortTitle = (x) => String(x || '').replace(/【[^】]*】/g, '').trim() || x || '';
export const withT = (url, t) => (url && t ? url + (url.includes('?') ? '&' : '?') + `t=${t}s` : url);
export const mmss = (t) => (t ? `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}` : '');
export const parseTime = (text) => {
  const p = String(text || '').trim().replace(/：/g, ':');
  if (!p) return null;
  if (!/^(\d{1,2}:)?\d{1,3}:\d{1,2}$|^\d{1,4}$/.test(p)) return undefined;
  const a = p.split(':').map(Number);
  return a.length === 1 ? a[0] * 60 : a.reduce((x, y) => x * 60 + y, 0);
};
// 集中 / ながら それぞれの「次はここから」
export function lane(tr, mode) {
  const items = tr.items || [];
  const listen = mode === 'listen';
  const fresh = listen && !tr.listen_n;
  const n = listen ? tr.listen_n || tr.next_n : tr.next_n;
  const t = listen ? (fresh ? null : tr.listen_t) : tr.next_t;
  const it = items.find((x) => x.n === n);
  const url = withT(listen ? it?.url || (fresh ? tr.next_url : '') : it?.url || tr.next_url, t);
  return { n, t, fresh, url: url || '', title: listen ? it?.title || '' : it?.title || tr.next_title || '', finished: items.length > 0 && n > items.length, lap: lapOf(tr, mode) };
}

// 進んだ範囲を言葉にする(続きカードの記録 1件)。番号がある再生リストは「A03〜A05」、なければ「3〜5本目」
export function spanText(tr, a, b) {
  const x = labelOf(tr, a), y = labelOf(tr, b);
  if (a === b) return x.text;
  return x.code || y.code ? `${x.text}〜${y.text}` : `${a}〜${b}本目`;
}
// 場所を動かさず、その1本をくり返しただけの記録(v19)
export const isReplay = (l) => !!l?.reps && l.from_n != null && l.from_n === l.to_n;
// 何回見たか(集中とながらを合わせた数。サーバーが記録から数える)
export const playsOf = (tr, n) => tr.plays?.[n] || 0;
export function moved(tr, l) {
  const { from_n: from, to_n: to } = l;
  if (isReplay(l)) return `${labelOf(tr, from).text}を${l.reps}回くり返し`;
  if (from == null || to == null) return '';
  if (tr?.kind === 'web') return from !== to ? `${from}→${to}` : '';
  if (tr?.kind !== 'video') {
    const w = stepOf(tr), p = w ? 'No.' : 'p.';
    return to > from ? `${to - from}${w ? '語' : 'ページ'}進んだ(${p}${from}〜${to - w})` : from !== to ? `${p}${to}に戻した` : '';
  }
  const total = tr.items?.length || 0;
  const name = (n) => labelOf(tr, n).text;
  const end = l.t ? `${name(to)}の${mmss(l.t)}まで` : '';
  if (to === from) return end || `${name(from)}の途中まで`;
  if (to < from) return `${name(to)}に戻した`;
  const last = total && to > total ? total : to - 1;
  const done = `${spanText(tr, Math.min(from, last), last)}${total && to > total ? '(最後まで)' : ''}`;
  return `${end ? `${done} → ${end}` : done}${l.reps > 1 ? ` ×${l.reps}回` : ''}`;
}

/* ---- 周回(v9) ---- */
// いま何周目か(集中 / ながら別。ながらは聞き始めるまでは集中と同じ、聞き始めたあと周を決めていなければ1周目)
export const lapOf = (tr, mode) => (mode === 'listen' ? tr.listen_lap ?? (tr.listen_n ? 1 : tr.lap) : tr.lap) || 1;
// 見終わった周の記録(新しい周が上)
export const lapsDone = (tr, mode) => (tr.laps || []).filter((x) => !mode || x.mode === mode).sort((a, b) => b.lap - a.lap);
// 「集中 2周目(1周 見終わり)」のような言葉。周を回していない見方は出さない
export function lapLine(tr) {
  return ['focus', 'listen'].map((m) => {
    const lap = lapOf(tr, m), n = lapsDone(tr, m).length;
    if (lap <= 1 && !n) return '';
    return `${m === 'listen' ? 'ながら' : '集中'} ${lap}周目${n ? `(${n}周 見終わり)` : ''}`;
  }).filter(Boolean).join(' ・ ');
}

// 動画の続きカード: 直近14日の進み方から、見終わる日の見込み(読書記録の「読み終わる日」と同じ考え方)
export function forecast(s, tr, t) {
  const total = tr.items?.length || 0;
  if (!total) return null;
  const rest = Math.max(0, total - ((tr.next_n || 1) - 1));
  if (!rest) return { rest: 0 };
  const from = addDays(t, -13);
  const n = s.logs.filter((l) => l.track_id === tr.id && l.mode !== 'listen' && l.day >= from)
    .reduce((a, l) => a + Math.max(0, (l.to_n || 0) - (l.from_n || 0)), 0);
  if (!n) return { rest, none: true };
  const perDay = n / 14;
  return { rest, perWeek: Math.round(perDay * 7 * 10) / 10, eta: addDays(t, Math.ceil(rest / perDay)) };
}

/* ---- 最近使った順(v7) ---- */
// 教材を最後に使ったとき。mode を渡すと その見方で使ったときだけ
export function lastUsed(s, tr, mode) {
  if (tr.started_at) return '9';
  const l = s.logs.find((x) => x.track_id === tr.id && (!mode || (x.mode === 'listen') === (mode === 'listen')));
  const r = s.records.findLast?.((x) => x.track_id === tr.id && (!mode || (x.mode === 'listen') === (mode === 'listen')));
  const a = l ? l.created_at || l.day : '', b = r?.day || '';
  return a > b ? a : b;
}
export const byRecent = (s, list, mode) => [...list].map((tr) => [tr, mode ? lastUsed(s, tr, mode) : '', lastUsed(s, tr)])
  .sort((a, b) => b[1].localeCompare(a[1]) || b[2].localeCompare(a[2]) || (a[0].sort ?? 100) - (b[0].sort ?? 100)).map((x) => x[0]);
export function subjectUsed(s, sub) {
  const r = s.records.filter((x) => x.subject_id === sub.id).at(-1)?.day || '';
  return s.tracks.filter((x) => x.subject_id === sub.id).reduce((a, tr) => { const u = lastUsed(s, tr); return u > a ? u : a; }, r);
}

/* ---- 動画の長さから、かかった時間を出す(v7。長さ d は秒) ---- */
export function estMinutes(tr, from, to, { startT = 0, endT = null, speed = 1 } = {}) {
  const items = tr.items || [];
  const known = items.filter((x) => x.d);
  if (!known.length || to < from) return null;
  const avg = known.reduce((a, x) => a + x.d, 0) / known.length;
  let sec = 0;
  for (let n = from; n <= to; n += 1) { const d = items[n - 1]?.d || avg; sec += n === to && endT != null ? Math.min(endT, d) : d; }
  return Math.max(1, Math.round(Math.max(0, sec - (startT || 0)) / speed / 60));
}
// 概算は5分きざみにそろえる(細かい数字を気にしなくていいように)
export const roundMin = (m) => (m == null ? null : m >= 10 ? Math.round(m / 5) * 5 : m);
// 測った時間なら、何本目まで見たはずか(半分以上入っていれば、その本まで見たとみなす)
export function guessTo(tr, from, minutes, { startT = 0, speed = 1 } = {}) {
  const items = tr.items || [];
  if (!items.some((x) => x.d) || !minutes) return from;
  let left = minutes * 60 * speed + (startT || 0), n = from;
  for (; n <= items.length; n += 1) { const d = items[n - 1].d || 600; if (left < d * 0.5) break; left -= d; }
  return Math.min(items.length, Math.max(from, n - 1));
}

/* ---- 動画の題の中の番号(v11) ----
   「（完全A02）」「part13」「#5」「第3回」などを、再生リスト全体を見て決める。
   どの動画にも同じ記号が付いている(「N1」「Part5」など)ときは番号とみなさず、「3本目」と出す */
const WORDS_NUM = ['part', 'lesson', 'day', 'chapter', 'unit', 'vol', 'ep', 'episode', 'no'];
const CODE_RE = [
  /[(【[「]\s*(?:完全|講義|第)?\s*([A-Z])[-ー]?(\d{1,3})\s*[)】\]」]/,
  /(?:^|[^A-Za-z0-9])([A-Z])-?(\d{1,3})(?![A-Za-z0-9])/,
  ...WORDS_NUM.map((w) => new RegExp(`(?:^|[^A-Za-z])(${w})\\s*[.\\-]?\\s*(\\d{1,3})(?!\\d)`, 'i')),
  /(#)\s*(\d{1,3})(?!\d)/,
  /(第)\s*(\d{1,3})\s*(回|話|講|章|弾|夜|課)/,
  /(その)\s*(\d{1,3})(?!\d)/,
  /()(\d{1,3})\s*(回目|日目|時間目|限目|本目)/,
  /^()(\d{1,3})(?=[.:_、)\]\s-])/,
  /[(【[]()(\d{1,3})(?:\s*\/\s*\d{1,3})?[)】\]]/,
  /()(\d{1,3})\s*$/,
];
const codeCache = new WeakMap();
function codesOf(items) {
  if (codeCache.has(items)) return codeCache.get(items);
  const titles = items.map((x) => String(x.title || '').normalize('NFKC'));
  let best = null;
  CODE_RE.forEach((re) => {
    const got = titles.map((t) => {
      const m = t.match(re);
      if (!m) return null;
      const pre = m[1] || '', post = m[3] || (pre ? '' : '番');
      return { text: `${pre}${m[2]}${post}`, pre, no: m[2], post, letter: /^[A-Z]$/.test(pre) ? pre : '', num: +m[2] };
    });
    const count = {};
    got.forEach((c) => { if (c) count[c.text] = (count[c.text] || 0) + 1; });
    const score = got.filter((c) => c && count[c.text] === 1).length; // どれだけ番号が重ならないか
    const seen = new Set();
    const list = got.map((c) => (c && !seen.has(c.text) && seen.add(c.text) ? c : null)); // かぶったら最初の1つだけ番号を残す
    if (score > (best?.score || 0)) best = { score, list };
  });
  const out = best && best.score >= Math.max(2, items.length * 0.5) ? best.list : items.map(() => null);
  codeCache.set(items, out);
  return out;
}
// n 本目の呼び名。{text:'A02', pre:'A', no:'02', post:'', code:true} / 番号がなければ {text:'3本目', no:'3', post:'本目'}
export function labelOf(tr, n) {
  const items = tr?.items || [];
  const i = Math.min(Math.max(1, n || 1), Math.max(1, items.length)) - 1;
  const c = items.length ? codesOf(items)[i] : null;
  return c ? { ...c, code: true } : { text: `${i + 1}本目`, pre: '', no: String(i + 1), post: '本目', letter: '', num: i + 1, code: false };
}
export const hasCodes = (tr) => (tr?.items || []).length > 0 && codesOf(tr.items).some(Boolean);
// 一覧で飛べる見出し: A・B・C… のように分かれていればその記号、なければ10本ごと
export function jumpsOf(tr) {
  const items = tr.items || [];
  const letters = [];
  items.forEach((x, i) => { const l = labelOf(tr, i + 1).letter; if (l && !letters.some((y) => y.text === l)) letters.push({ text: l, n: i + 1 }); });
  if (letters.length > 1) return letters;
  if (items.length <= 15) return [];
  return Array.from({ length: Math.ceil(items.length / 10) }, (_, i) => ({ text: `${i * 10 + 1}〜`, n: i * 10 + 1 }));
}
// いまの動画の「区切りの中での位置」: FP の講義なら F=6つめの章(相続)の 17/22 本目
export function sectionOf(s, tr, n) {
  const c = labelOf(tr, n);
  if (!c.letter) return null;
  const same = tr.items.map((x, i) => labelOf(tr, i + 1)).filter((x) => x.letter === c.letter);
  if (same.length === tr.items.length) return null;
  const chapters = s.subjects.find((x) => x.id === tr.subject_id)?.chapters || [];
  const own = tr.items[Math.min(tr.items.length, n || 1) - 1]?.chapter_id;
  const ch = chapters.find((x) => x.id === own) || (jumpsOf(tr).length === chapters.length ? chapters[c.letter.charCodeAt(0) - 65] : null);
  return { letter: c.letter, at: same.findIndex((x) => x.text === c.text) + 1, of: same.length, chapter: ch?.name?.replace(/^\d+[.．、\s]*/, '') || '' };
}

/* ---- 教材ごとの合計(v10): 細かい記録を見なくても「この教材にどれだけ」が分かる ---- */
export function trackTotals(s, tr, t) {
  const o = { focus: 0, listen: 0, todayFocus: 0, todayListen: 0, n: 0 };
  s.records.forEach((r) => {
    if (r.kind !== 'daily' || r.track_id !== tr.id || !(r.minutes > 0)) return;
    const k = r.mode === 'listen' ? 'listen' : 'focus';
    o[k] += secOf(r) / 60; o.n += 1;
    if (r.day === t) o[k === 'listen' ? 'todayListen' : 'todayFocus'] += secOf(r) / 60;
  });
  return o;
}
// 1日の中の「ながら」を、科目×教材ごとに1つへまとめる(細かい分割記録は開くと見える)
export function mergeListen(list) {
  const out = [], at = new Map();
  list.forEach((e) => {
    if (e.mode !== 'listen' || !e.r) { out.push(e); return; }
    const k = `${e.key}|${e.r.track_id || ''}|${e.r.way || ''}`;
    const g = at.get(k);
    if (!g) { const m = { ...e, group: [e] }; at.set(k, m); out.push(m); return; }
    g.group.push(e); g.min += e.min;
  });
  return out;
}
