// 参考書・問題集をバーコードで足す(v8)。読書記録と同じ読み取り(html5-qrcode)と調べ先(openBD → 国会図書館 → Google)。
// 本の情報(表紙・ページ数・ISBN)は hub_prefs.study_setup.tracks[教材id].book に置く(全端末で同じ)
import React, { useEffect, useRef, useState } from 'react';
import { html, Frame } from './core.js';
import { Icon } from './icons.js';
import * as store from './store.js';
import { setupOf } from './setup.js';
import { CoverPick } from './cover.js';
import { statusOf } from './plan.js';
import { today } from './core.js';

const SCAN_LIB_URL = 'https://cdnjs.cloudflare.com/ajax/libs/html5-qrcode/2.3.8/html5-qrcode.min.js';
const NDL = 'https://ndlsearch.ndl.go.jp/api/opensearch';

export const bookOf = (s, tid) => setupOf(s).tracks?.[tid]?.book || null;
export const withBook = (s, tid, book) => {
  const cur = setupOf(s);
  return { ...cur, tracks: { ...cur.tracks, [tid]: { ...cur.tracks?.[tid], book } } };
};
// 表紙: 調べて分かったもの → 国会図書館の書影
// 自分で貼った画像('img:版')は端末に覚えた分から出す
export const coverOf = (b) => (b?.cover?.startsWith('img:') ? store.getState().pics?.[b.cover.slice(4)] || '' : b?.cover) || (b?.isbn ? `https://ndlsearch.ndl.go.jp/thumbnail/${b.isbn}.jpg` : '');

function isbn10to13(x) {
  const core = '978' + x.slice(0, 9);
  let n = 0;
  for (let i = 0; i < 12; i += 1) n += Number(core[i]) * (i % 2 ? 3 : 1);
  return core + ((10 - (n % 10)) % 10);
}
export function normalizeIsbn(raw) {
  const x = String(raw || '').replace(/[^0-9Xx]/g, '').toUpperCase();
  if (/^97[89]\d{10}$/.test(x)) return x;
  if (/^\d{9}[\dX]$/.test(x)) return isbn10to13(x);
  return null;
}

const withTimeout = (p, ms = 10000) => Promise.race([p, new Promise((_, no) => setTimeout(() => no(new Error('timeout')), ms))]);
const cleanTitle = (t) => String(t || '').split(/\s+:\s+/)[0].trim();
const pagesOf = (extent) => {
  const body = String(extent || '').split(/[;+]/)[0];
  if (!/p|ページ/.test(body)) return 0;
  const n = Math.max(0, ...(body.match(/\d+/g) || []).map(Number));
  return n >= 32 && n < 3000 ? n : 0;
};

async function fromOpenBd(isbn) {
  const d = (await (await withTimeout(fetch(`https://api.openbd.jp/v1/get?isbn=${isbn}`))).json())?.[0];
  if (!d?.summary) return null;
  const det = d.onix?.DescriptiveDetail || {};
  return {
    isbn, title: cleanTitle(d.summary.title), author: String(d.summary.author || '').replace(/\/著.*$|／.*$/, '').split(/[,，]/)[0].trim(),
    publisher: d.summary.publisher || '', cover: d.summary.cover || '',
    pages: parseInt((det.Extent || []).find((x) => x.ExtentType === '11')?.ExtentValue, 10) || 0,
  };
}
async function fromNdl(params, again = 2) {
  const res = await withTimeout(fetch(`${NDL}?${new URLSearchParams(params)}`), 12000);
  // 混み合っているときは少し待ってやり直す(2回まで)
  if (res.status === 429 && again) { await new Promise((ok) => setTimeout(ok, again === 2 ? 1500 : 3500)); return fromNdl(params, again - 1); }
  if (!res.ok) throw new Error('busy');
  const xml = new DOMParser().parseFromString(await res.text(), 'application/xml');
  const DC = 'http://purl.org/dc/elements/1.1/', DCNDL = 'http://ndl.go.jp/dcndl/terms/', XSI = 'http://www.w3.org/2001/XMLSchema-instance';
  return [...xml.getElementsByTagName('item')].map((it) => {
    const all = (ns, tag) => [...it.getElementsByTagNameNS(ns, tag)];
    const text = (ns, tag) => all(ns, tag)[0]?.textContent.trim() || '';
    const ids = all(DC, 'identifier');
    const typed = (type) => ids.find((x) => x.getAttributeNS(XSI, 'type') === type)?.textContent.trim() || '';
    const isbn = normalizeIsbn(typed('dcndl:ISBN13') || typed('dcndl:ISBN'));
    const vol = text(DCNDL, 'volume');
    return { isbn, title: cleanTitle(text(DC, 'title')) + (vol ? ` ${vol}` : ''), author: (text(DC, 'creator').split(/\s*,\s*/).slice(0, 2).join('')).replace(/[\s　]+/g, ''), publisher: text(DC, 'publisher'), cover: '', pages: pagesOf(text(DC, 'extent')), year: Number((text('http://purl.org/dc/terms/', 'issued') || text(DC, 'date')).match(/\d{4}/)?.[0]) || 0 };
  }).filter((b) => b.title);
}
async function fromGoogle(q) {
  const res = await withTimeout(fetch(`https://www.googleapis.com/books/v1/volumes?${new URLSearchParams({ q, maxResults: '12', printType: 'books' })}`));
  if (!res.ok) throw new Error('busy');
  return ((await res.json()).items || []).map((v) => {
    const i = v.volumeInfo || {};
    const ids = i.industryIdentifiers || [];
    const th = i.imageLinks?.thumbnail || i.imageLinks?.smallThumbnail || '';
    return { isbn: normalizeIsbn((ids.find((x) => x.type === 'ISBN_13') || ids.find((x) => x.type === 'ISBN_10'))?.identifier), title: i.title || '', author: (i.authors || [])[0] || '', publisher: i.publisher || '', cover: th.replace(/^http:/, 'https:').replace('&edge=curl', ''), pages: i.pageCount || 0 };
  }).filter((b) => b.title);
}
// ISBN から1冊。足りない所はほかの調べ先で埋める
export async function findByIsbn(isbn) {
  let book = null;
  for (const f of [() => fromOpenBd(isbn), () => fromNdl({ isbn, cnt: 5 }).then((l) => l[0] || null), () => fromGoogle(`isbn:${isbn}`).then((l) => l[0] || null)]) {
    try {
      const b = await f();
      if (b) book = book ? Object.fromEntries(Object.entries({ ...b, ...book }).map(([k, v]) => [k, v || b[k]])) : b;
    } catch { /* 次の調べ先へ */ }
    if (book?.title && book.pages && book.cover) break;
  }
  return book ? { ...book, isbn } : null;
}
export async function searchTitle(q) {
  const got = await Promise.allSettled([fromNdl({ title: q, cnt: 50 }), fromGoogle(q)]);
  const [a, b] = got.map((x) => x.value || []);
  a.sort((x, y) => y.year - x.year); // 新しい版を上に
  // どちらかが混んでいて1冊も出ないときは「ない」ではなく「混んでいる」と伝える
  if (!a.length && !b.length && got.some((x) => x.status === 'rejected')) return null;
  const seen = new Set();
  return [...a, ...b].filter((x) => x.isbn && !seen.has(x.isbn) && seen.add(x.isbn)).slice(0, 12);
}

let libPromise = null;
const loadLib = () => {
  if (window.Html5Qrcode) return Promise.resolve();
  if (!libPromise) {
    libPromise = new Promise((ok, no) => {
      const sc = document.createElement('script');
      sc.src = SCAN_LIB_URL;
      sc.onload = ok;
      sc.onerror = () => { libPromise = null; no(new Error('読み取りの部品を読み込めませんでした')); };
      document.head.appendChild(sc);
    });
  }
  return libPromise;
};

// カメラでバーコードを読む。読めたら onIsbn(isbn)
function Scanner({ onIsbn, onClose }) {
  const [note, setNote] = useState('カメラを起動しています…');
  const done = useRef(false);
  useEffect(() => {
    let sc = null, gone = false;
    (async () => {
      try { await loadLib(); } catch (err) { setNote(`${err.message}。下の欄に ISBN か題を入れてください。`); return; }
      if (gone) return;
      try {
        sc = new window.Html5Qrcode('m-scan', { formatsToSupport: [window.Html5QrcodeSupportedFormats.EAN_13], verbose: false });
        await sc.start({ facingMode: 'environment' }, { fps: 10, qrbox: (w, h) => ({ width: Math.floor(w * 0.85), height: Math.max(60, Math.floor(Math.min(w, h) * 0.4)) }) }, (text) => {
          if (done.current) return;
          const isbn = /^97[89]/.test(text) ? normalizeIsbn(text) : null;
          if (!isbn) { setNote('上の段のバーコード(978 から始まる方)を映してください'); return; }
          done.current = true;
          onIsbn(isbn);
        }, () => {});
        if (gone) { sc.stop().catch(() => {}); return; }
        setNote('本の裏の「978」から始まるバーコードを枠に合わせてください');
      } catch { setNote('カメラを使えませんでした。カメラを許可するか、下の欄に ISBN か題を入れてください。'); }
    })();
    return () => { gone = true; if (sc?.isScanning) sc.stop().then(() => sc.clear()).catch(() => {}); };
  }, []);
  return html`<div class="scan"><div id="m-scan" class="scan-v"></div><p class="fine center">${note}</p>
    <button type="button" class="link" onClick=${onClose}>カメラを閉じる</button></div>`;
}

// 参考書を足す窓: バーコード → 本が出る → 科目を選んで足す
export function BookSheet({ s, subjectId, onClose, toast, page }) {
  const t = today();
  const subs = s.subjects.filter((x) => statusOf(s, x, t) !== 'done');
  const [scan, setScan] = useState(false);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState('');
  const [hits, setHits] = useState(null);
  const [crowded, setCrowded] = useState(false); // 調べ先が混み合っていた
  const [book, setBook] = useState(null);
  const [sid, setSid] = useState(subjectId || subs[0]?.id || '');
  const [kind, setKind] = useState('book');
  const pick = async (isbn) => {
    setScan(false); setHits(null); setBusy('本を調べています…');
    const b = await findByIsbn(isbn).catch(() => null);
    setBusy('');
    if (!b) { setBook({ isbn, title: '', pages: 0 }); toast({ text: '本が見つかりませんでした。題を入れてください' }); return; }
    setBook(b);
    if (/問題集|過去問|問題/.test(b.title)) setKind('drill');
  };
  const find = async (e) => {
    e?.preventDefault();
    const isbn = normalizeIsbn(q);
    if (isbn) { pick(isbn); return; }
    if (!q.trim()) return;
    setScan(false); setHits(null); setBusy('探しています…');
    const l = await searchTitle(q.trim()).catch(() => null);
    setBusy(''); setCrowded(!l); setHits(l || []);
  };
  const save = async () => {
    if (!book?.title?.trim()) { toast({ text: '題を入れてください' }); return; }
    if (!sid) { toast({ text: '科目を選んでください' }); return; }
    const id = `t${Date.now().toString(36)}`;
    try {
      const cover = await store.putCover(id, book.cover);
      await store.saveTrack({ id, subject_id: sid, name: book.title.trim().slice(0, 80), kind, source_url: '', sort: 100, hidden: false, items: [] });
      await store.savePref('study_setup', withBook(store.getState(), id, { isbn: book.isbn || '', cover, pages: Number(book.pages) || 0, author: book.author || '', publisher: book.publisher || '' }));
      onClose(id); toast({ text: `「${book.title}」を登録しました` });
    } catch (err) { toast({ text: err.message }); }
  };
  return html`<${Frame} page=${page} title="参考書・問題集を登録" onClose=${onClose}>
    ${!book && html`<div class="form">
      ${scan ? html`<${Scanner} onIsbn=${pick} onClose=${() => setScan(false)} />` : html`<button type="button" class="scanbtn" onClick=${() => { setHits(null); setScan(true); }}><${Icon} name="scan" size=${40} /><b>バーコードを読む</b><small>本の裏の「978」から始まる方</small></button><p class="or">または</p>`}
      <form class="row-in" onSubmit=${find}><input value=${q} onChange=${(e) => setQ(e.target.value)} placeholder="ISBN か 題(例：FPの教科書 2級)" aria-label="ISBN か題" /><button class="btn">探す</button></form>
      ${busy && html`<p class="fine center">${busy}</p>`}
      ${hits && (hits.length ? html`<div class="picklist">${hits.map((b) => html`<button key=${b.isbn} class="pick book-hit" onClick=${() => pick(b.isbn)}><${BookCover} b=${b} /><span class="grow"><b>${b.title}</b><span class="fine">${[b.year ? `${b.year}年` : '', b.author, b.publisher].filter(Boolean).join(' ・ ')}</span></span></button>`)}</div>`
        : html`<div class="nohit"><p>${crowded ? '本の調べ先が混み合っていて、探せませんでした。バーコードならすぐ見つかります。' : '見つかりませんでした。'}</p><button class="btn wide" onClick=${() => setBook({ isbn: '', title: q, pages: 0 })}>「${q}」のまま登録する</button></div>`)}
    </div>`}
    ${book && html`<div class="form">
      <div class="book-found"><div class="grow">
        <label>題<textarea rows="2" value=${book.title} onChange=${(e) => setBook({ ...book, title: e.target.value })}></textarea></label>
        <p class="fine">${[book.author, book.publisher, book.isbn && `ISBN ${book.isbn}`].filter(Boolean).join(' ・ ')}</p></div></div>
      <${CoverPick} b=${book} onPick=${(cover) => setBook((x) => ({ ...x, cover }))} toast=${toast} />
      <label>ページ数(分からなければ空)<input type="number" inputmode="numeric" value=${book.pages || ''} onChange=${(e) => setBook({ ...book, pages: e.target.value })} /></label>
      <div class="seg">${[['book', '参考書'], ['drill', '問題集']].map(([k, l]) => html`<button type="button" key=${k} class=${kind === k ? 'on' : ''} aria-pressed=${kind === k} onClick=${() => setKind(k)}>${l}</button>`)}</div>
      <label>科目<select value=${sid} onChange=${(e) => setSid(e.target.value)}>${subs.map((x) => html`<option key=${x.id} value=${x.id}>${x.name}</option>`)}</select></label>
      <button class="btn primary" onClick=${save}>この本を登録する</button>
      <button type="button" class="link" onClick=${() => { setBook(null); setScan(false); }}>ちがう本にする</button>
    </div>`}
  <//>`;
}

export function BookCover({ b, big }) {
  const [bad, setBad] = useState(''); // 読めなかった絵(別の絵に変わったらもう一度ためす)
  const src = coverOf(b);
  return html`<span class=${'bcover' + (big ? ' big' : '')}>${src && bad !== src ? html`<img src=${src} alt="" loading="lazy" onError=${() => setBad(src)} />` : html`<${Icon} name="book" size=${big ? 28 : 20} />`}</span>`;
}
