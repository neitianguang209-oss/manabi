// 勉強タブ「続きから」: YouTube の再生リストの中身(題と動画のリンク)を読む。
// 本体: POST {"urls":["https://www.youtube.com/playlist?list=…", …]}  ヘッダー x-kb-key(合言葉。アプリ・Muse 共通)
// 返り: {"lists":[{"list":ID,"title":再生リストの題,"items":[{"title","url","d":長さ(秒。分かるときだけ)}]}]}  動画1本の URL もそのまま渡せる(1本だけの lists になる。single:true)  (複数の再生リストは渡した順につなぐのはアプリ側)
// YouTube の公開ページを読むだけ。読んだ題と長さは study_yt_meta に控える(Muse の登録で長さと再生リスト名を補うため。v19)。正本: manabi/edge/study-playlist.ts(Supabase へは MCP の deploy で上げる)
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

// ミックス(RD…)は人ごとに中身が変わるので、再生リストとしては読まない
const videoId = (u: string) => (u.match(/(?:[?&]v=|youtu\.be\/|\/shorts\/|\/live\/|\/embed\/)([A-Za-z0-9_-]{11})/) || [])[1] || '';
const secOf = (t: unknown) => (/^(\d+:)?\d{1,2}:\d{2}$/.test(String(t || '')) ? String(t).split(':').reduce((a, x) => a * 60 + Number(x), 0) : 0);
// サムネイルの右下の「9:10」を探す
function badge(o: Any): number {
  if (!o || typeof o !== 'object') return 0;
  if (o.thumbnailBadgeViewModel) return secOf(o.thumbnailBadgeViewModel.text);
  for (const k in o) { const v = badge(o[k]); if (v) return v; }
  return 0;
}
type Vid = { id: string; title: string; d: number };

// 画面の作りが変わっても拾えるように、動画の箱(lockupViewModel / playlistVideoRenderer)を全部たどる
function collect(o: Any, out: Vid[], conts: string[]) {
  if (Array.isArray(o)) { o.forEach((v) => collect(v, out, conts)); return; }
  if (!o || typeof o !== 'object') return;
  if (o.lockupViewModel) {
    const l = o.lockupViewModel;
    const t = l?.metadata?.lockupMetadataViewModel?.title?.content;
    if (/^[A-Za-z0-9_-]{11}$/.test(l.contentId || '') && t) out.push({ id: l.contentId, title: t, d: badge(l.contentImage) });
  }
  if (o.playlistVideoRenderer) {
    const p = o.playlistVideoRenderer;
    const t = p?.title?.runs?.map((r: Any) => r.text).join('') || p?.title?.simpleText;
    if (p.videoId && t) out.push({ id: p.videoId, title: t, d: Number(p.lengthSeconds) || 0 });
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
  const out: Vid[] = [];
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
    title: v.title, url: `https://www.youtube.com/watch?v=${v.id}&list=${id}`, ...(v.d ? { d: v.d } : {}),
  }));
  if (!items.length) throw new Error('再生リストの中の動画を読めませんでした');
  return { list: id, title, items };
}

// 動画1本: 題は oEmbed、長さは動画のページから(読めなければ長さなし)
async function readVideo(id: string) {
  const url = `https://www.youtube.com/watch?v=${id}`;
  const o = await fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(url)}`, { headers: { 'User-Agent': UA, 'Accept-Language': 'ja' } });
  if (!o.ok) throw new Error('動画を開けませんでした(非公開か、URL が違うかも)');
  const title = (await o.json()).title || '動画';
  let d = 0;
  try {
    const s = await (await fetch(`${url}&hl=ja`, { headers: { 'User-Agent': UA, 'Accept-Language': 'ja', Cookie: 'CONSENT=YES+1' } })).text();
    d = Number((s.match(/"lengthSeconds":"(\d+)"/) || [])[1]) || 0;
  } catch { /* 長さは無くてもよい */ }
  return { list: id, title, single: true, items: [{ title, url, ...(d ? { d } : {}) }] };
}

// 題と長さの控え。失敗しても読み込みは止めない
async function keepMeta(lists: Any[]) {
  const rows = new Map<string, Any>();
  for (const l of lists) {
    if (!l.single) rows.set(l.list, { id: l.list, title: l.title || null, d: null });
    for (const it of l.items) { const v = videoId(it.url); if (v) rows.set(v, { id: v, title: it.title, d: it.d || null }); }
  }
  try {
    await fetch(`${URL_}/rest/v1/study_yt_meta`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SR, Authorization: `Bearer ${SR}`, Prefer: 'resolution=merge-duplicates,return=minimal' },
      body: JSON.stringify([...rows.values()]),
    });
  } catch { /* 控えられなくてもよい */ }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405);
  const key = (req.headers.get('x-kb-key') || '').trim();
  if (key.length < 6 || !(await keyOk(key))) return json({ error: 'bad key' }, 401);
  let b: Any = {};
  try { b = await req.json(); } catch { return json({ error: 'JSONが読めません' }, 400); }
  const urls: string[] = (Array.isArray(b.urls) ? b.urls : [b.url]).map((u: unknown) => String(u || '').trim()).filter(Boolean).slice(0, 20);
  if (!urls.length) return json({ error: 'urls が必要です' }, 400);
  const lists = [];
  for (const u of urls) {
    const id = listId(u), v = videoId(u);
    if (!v && (!id || id.startsWith('RD'))) return json({ error: `YouTube の動画か再生リストの URL ではありません: ${u}` }, 400);
    try { lists.push(id && !id.startsWith('RD') ? await readList(id) : await readVideo(v)); } catch (e) { return json({ error: `${u}: ${(e as Error).message}` }, 400); }
  }
  await keepMeta(lists);
  return json({ lists });
});
