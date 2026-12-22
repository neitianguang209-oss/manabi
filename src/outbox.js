// 未送信の控え。電波がないときに押したこと(記録・印・目標)をここにためて、
// つながったら順番に送る。端末を閉じても消えない(localStorage)。サーバーに断られたものは捨てて知らせる
import { rpc, lsJson, lsSet } from './core.js';

const KEY = 'manabi:outbox';
let q = lsJson(KEY, []);
// 足したものの仮の番号 → サーバーの番号
let idMap = lsJson(KEY + ':ids', {});
const subs = new Set();
const handlers = {};
const save = () => { lsSet(KEY, JSON.stringify(q)); lsSet(KEY + ':ids', JSON.stringify(idMap)); subs.forEach((f) => f(q)); };

export const items = () => q;
export const subscribe = (f) => { subs.add(f); return () => subs.delete(f); };
// kind ごとに、送れたとき(data)・断られたとき(error)の後始末を決める
export const register = (kind, h) => { handlers[kind] = h; };
export const realId = (id) => idMap[id] || id;

export function enqueue(kind, fn, action, args, extra = {}) {
  q = [...q, { kind, fn, action, args, at: Date.now(), ...extra }];
  save();
}
// 仮の番号のものに後から変更を足す(足す前に完了・期限変更したとき)
export const pendingFor = (kind) => q.filter((x) => x.kind === kind);

// つながらない・サーバーが一時的に混んでいる(あとで送れば通る)
export const isNetErr = (e) => !!e && (e.status === 0 || e.status === 408 || e.status === 429 || e.status >= 502);

let running = null;
let again = 0;
export function flush() {
  if (running) return running;
  if (!q.length) return Promise.resolve(0);
  running = (async () => {
    let sent = 0;
    while (q.length) {
      const it = q[0];
      const args = { ...it.args };
      if (args.id && idMap[args.id]) args.id = idMap[args.id];
      if (String(args.id || '').startsWith('tmp:')) { q = q.slice(1); save(); continue; } // 足すのに失敗したものへの変更
      try {
        const data = await rpc(it.fn, it.action, args);
        q = q.slice(1);
        if (it.tmp && data?.task?.id) idMap[it.tmp] = data.task.id;
        save();
        sent += 1;
        try { handlers[it.kind]?.done?.(it, data); } catch { /* 表示の後始末だけ */ }
      } catch (e) {
        if (isNetErr(e)) { // まだつながらない。画面を見ている間は少しあとにもう一度(見ていないときは戻ったとき)
          clearTimeout(again);
          again = setTimeout(() => { if (document.visibilityState === 'visible') flush(); }, 6000);
          break;
        }
        q = q.slice(1);
        save();
        try { handlers[it.kind]?.fail?.(it, e); } catch { /* 同上 */ }
      }
    }
    return sent;
  })().finally(() => { running = null; });
  return running;
}

// つながったとき・画面に戻ったときに送る
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => flush());
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') flush(); });
  window.addEventListener('pageshow', () => flush());
}
