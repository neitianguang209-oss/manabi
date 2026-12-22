// 計画の計算(通信はしない): 今やっている学びと積んでおく学び・今日のノルマ・今日できそうな時間・1か月前との比較
import { addDays, daysBetween } from './core.js';
import { entries, counted, sum, paceOf } from './logic.js';

// 積んでおく置き場: 呼び名が「候補・積み・次の」か、始める日がまだ先でまだ何も記録がない科目
export const isStash = (s, sub, t) => /候補|積み|次の/.test(sub.tag || '')
  || (!!sub.start_date && sub.start_date > t && !s.records.some((r) => r.subject_id === sub.id));
// now=勉強中 / next=これから / done=合格・終わった。資格の画面で決めたものが先、なければ呼び名と始める日から
export const statusOf = (s, sub, t) => s.prefs?.study_setup?.subjects?.[sub.id]?.status || (isStash(s, sub, t) ? 'next' : 'now');
export const activeSubjects = (s, t) => s.subjects.filter((x) => statusOf(s, x, t) === 'now');
export const stashSubjects = (s, t) => s.subjects.filter((x) => statusOf(s, x, t) === 'next');
export const doneSubjects = (s, t) => s.subjects.filter((x) => statusOf(s, x, t) === 'done');

// 過去問に残しておく日数
export const REVIEW_DAYS = 14;

// 今日のノルマ: 試験日がいちばん近い、今やっている科目で考える
export function normaOf(s, t) {
  const sub = activeSubjects(s, t).filter((x) => x.exam_date && daysBetween(t, x.exam_date) >= 0).sort((a, b) => a.exam_date.localeCompare(b.exam_date))[0];
  if (!sub) return null;
  const tr = s.tracks.find((x) => x.subject_id === sub.id && x.kind === 'video' && x.items?.length);
  if (tr) {
    const rest = Math.max(0, tr.items.length - ((tr.next_n || 1) - 1));
    const done = s.logs.filter((l) => l.track_id === tr.id && l.day === t && l.mode !== 'listen')
      .reduce((a, l) => a + Math.max(0, (l.to_n || 0) - (l.from_n || 0)), 0);
    if (!rest && !done) return { sub, finished: true };
    const days = Math.max(1, daysBetween(t, sub.exam_date) - REVIEW_DAYS);
    const per = Math.ceil((rest + done) / days);
    return { sub, unit: '本', per, done, left: Math.max(0, per - done) };
  }
  if (!sub.chapters.length) return null;
  const solved = s.marks.filter((m) => m.subject_id === sub.id && m.solved_on).length;
  const p = paceOf(sub, solved, t);
  return p ? { sub, unit: '章', week: p.perWeek, rest: p.rest } : null;
}

// 予定の時間帯から、このあと勉強に使えそうな時間の目安(分)。
// 8時〜24時から、予定と前後の移動(ひとかたまりの前後30分ずつ)・今日が期限の ToDo(1件30分)を引いた空きの2割
export function estimateOf(busy, t, nowMin, todoDue = 0) {
  const list = busy?.days?.[t];
  if (!list || !busy.at || Date.now() - new Date(busy.at).getTime() > 36 * 3600e3) return null;
  const from = Math.max(8 * 60, nowMin);
  const blocks = [];
  [...list].sort((a, b) => a[0] - b[0]).forEach(([a, b]) => {
    const last = blocks.at(-1);
    if (last && a <= last[1] + 60) last[1] = Math.max(last[1], b);
    else blocks.push([a, b]);
  });
  let used = 0;
  blocks.forEach(([a, b]) => { used += Math.max(0, Math.min(24 * 60, b + 30) - Math.max(from, a - 30)); });
  const free = Math.max(0, 24 * 60 - from - used - todoDue * 30);
  const min = Math.min(240, Math.round((free * 0.2) / 15) * 15);
  return { min, list: list.filter(([, b]) => b > nowMin) };
}
export const hm = (m) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`;

// 直近30日と、その前の30日(1か月前の自分)
export function monthCompare(s, t) {
  const all = entries(s).filter(counted);
  const range = (a, b) => sum(all.filter((e) => e.day >= a && e.day <= b));
  const first = all[0]?.day;
  return {
    now: range(addDays(t, -29), t),
    before: range(addDays(t, -59), addDays(t, -30)),
    ready: !!first && first <= addDays(t, -30),
    from: first ? addDays(first, 30) : null,
  };
}

// 参考書の「次はここ」: 章の番号(1から)とページ(金のフレーズは単語の番号)
export function bookPlace(tr) {
  const title = tr.next_title || '';
  const ch = title.match(/^(\d+)章/);
  const pg = title.match(/(?:p\.|No\.)\s*(\d+)/);
  return { chapter: ch ? Number(ch[1]) : null, page: pg ? Number(pg[1]) : null };
}

// 『金のフレーズ』の語数
export const WORDS = { 'toeic-kinfure': 1000 };
// 記録した所と「次はここから」の差(v17)。ページは同じページの続きから始めるので0、単語の番号は次の番号からなので1
export const stepOf = (tr) => (WORDS[tr?.id] ? 1 : 0);
