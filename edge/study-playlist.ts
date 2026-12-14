// 勉強タブ「続きから」: YouTube の再生リストの中身(題と動画のリンク)を読む。
// 本体: POST {"urls":["https://www.youtube.com/playlist?list=…", …]}  ヘッダー x-kb-key(合言葉。アプリ・Muse 共通)
// 返り: {"lists":[{"list":ID,"title":再生リストの題,"items":[{"title","url"}]}]}  (複数の再生リストは渡した順につなぐのはアプリ側)
// YouTube の公開ページを読むだけで、書き込みはしない。正本: hub/edge/study-playlist.ts(Supabase へは MCP の deploy で上げる)
const URL_ = Deno.env.get('SUPABASE_URL')!;
const SR = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type, x-kb-key, apikey, authorization',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' } });
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

// deno-lint-ignore no-explicit-any
type Any = any;

async function keyOk(key: string) {
  const r = await fetch(`${URL_}/rest/v1/rpc/study_key_ok`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SR, Authorization: `Bearer ${SR}` },
    body: JSON.stringify({ p_key: key }),
  });
  return r.ok && (await r.json()) === true;
}

const listId = (u: string) => (u.match(/[?&]list=([A-Za-z0-9_-]+)/) || [])[1] || (/^(PL|OL|UU|FL)[A-Za-z0-9_-]{10,}$/.test(u) ? u : '');

// 画面の作りが変わっても拾えるように、動画の箱(lockupViewModel / playlistVideoRenderer)を全部たどる
function collect(o: Any, out: { id: string; title: string }[], conts: string[]) {
  if (Array.isArray(o)) { o.forEach((v) => collect(v, out, conts)); return; }
  if (!o || typeof o !== 'object') return;
  if (o.lockupViewModel) {
    const l = o.lockupViewModel;
    const t = l?.metadata?.lockupMetadataViewModel?.title?.content;
    if (/^[A-Za-z0-9_-]{11}$/.test(l.contentId || '') && t) out.push({ id: l.contentId, title: t });
  }
  if (o.playlistVideoRenderer) {
    const p = o.playlistVideoRenderer;
    const t = p?.title?.runs?.map((r: Any) => r.text).join('') || p?.title?.simpleText;
    if (p.videoId && t) out.push({ id: p.videoId, title: t });
  }
  if (o.continuationItemRenderer) {
    const tok = o.continuationItemRenderer?.continuationEndpoint?.continuationCommand?.token;
    if (tok) conts.push(tok);
  }
  for (const k in o) if (k !== 'lockupViewModel' && k !== 'playlistVideoRenderer') collect(o[k], out, conts);
}

async function readList(id: string) {
  const r = await fetch(`https://www.youtube.com/playlist?list=${id}&hl=ja&gl=JP`, { headers: { 'User-Agent': UA, 'Accept-Language': 'ja,en;q=0.5', Cookie: 'CONSENT=YES+1' } });
  const s = await r.text();
  const m = s.match(/var ytInitialData = (\{.*?\});<\/script>/s);
  if (!m) throw new Error('再生リストを開けませんでした(非公開か、URL が違うかも)');
  const d = JSON.parse(m[1]);
  const title = d?.metadata?.playlistMetadataRenderer?.title || d?.header?.pageHeaderRenderer?.pageTitle || '';
  // 再生リスト本体の部分だけ見る(おすすめ欄の動画を拾わない)
  const body = d?.contents?.twoColumnBrowseResultsRenderer?.tabs?.[0]?.tabRenderer?.content || d;
  const out: { id: string; title: string }[] = [];
  let conts: string[] = [];
  collect(body, out, conts);
  const apiKey = (s.match(/"INNERTUBE_API_KEY":"([^"]+)"/) || [])[1];
  const ver = (s.match(/"clientVersion":"([^"]+)"/) || [])[1] || '2.20261210.00.00';
  // 100本を超える分は続きを読む(最大10回)
  for (let i = 0; i < 10 && conts.length && apiKey; i++) {
    const tok = conts[0];
    const rr = await fetch(`https://www.youtube.com/youtubei/v1/browse?key=${apiKey}&prettyPrint=false`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'User-Agent': UA },
      body: JSON.stringify({ context: { client: { clientName: 'WEB', clientVersion: ver, hl: 'ja', gl: 'JP' } }, continuation: tok }),
    });
    if (!rr.ok) break;
    const dd = await rr.json();
    conts = [];
    collect(dd?.onResponseReceivedActions || dd, out, conts);
  }
  const seen = new Set<string>();
  const items = out.filter((v) => !seen.has(v.id) && seen.add(v.id)).map((v) => ({
    title: v.title, url: `https://www.youtube.com/watch?v=${v.id}&list=${id}`,
  }));
  if (!items.length) throw new Error('再生リストの中の動画を読めませんでした');
  return { list: id, title, items };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const key = (req.headers.get('x-kb-key') || '').trim();
  if (key.length < 6 || !(await keyOk(key))) return json({ error: 'bad key' }, 401);
  let b: Any = {};
  try { b = await req.json(); } catch { return json({ error: 'JSONが読めません' }, 400); }
  const urls: string[] = (Array.isArray(b.urls) ? b.urls : [b.url]).map((u: unknown) => String(u || '').trim()).filter(Boolean).slice(0, 12);
  if (!urls.length) return json({ error: 'urls が必要です' }, 400);
  const lists = [];
  for (const u of urls) {
    const id = listId(u);
    if (!id) return json({ error: `再生リストの URL ではありません: ${u}` }, 400);
    try { lists.push(await readList(id)); } catch (e) { return json({ error: `${u}: ${(e as Error).message}` }, 400); }
  }
  return json({ lists });
});
