// 教材の表紙を自分で入れる(v14)。写真から選ぶ・コピーした画像を貼り付ける(パソコンは Ctrl+V でもよい)。
// 縮めた JPEG にしてから store.putCover で送る(画像は DB の study_covers、教材の設定には 'img:版' だけ)
import React, { useEffect, useRef, useState } from 'react';
import { html, Sheet } from './core.js';
import { Icon } from './icons.js';
import * as store from './store.js';
import { bookOf, withBook, BookCover } from './book.js';

const MAX = 480; // 長い辺(px)。いちばん大きく出す所でもぼやけない大きさ
async function shrink(blob) {
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('この画像は読めませんでした。スクショか JPEG の写真で試してください')); i.src = url; });
    const k = Math.min(1, MAX / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); // 透けた画像が黒くならないように
    g.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.82);
  } finally { URL.revokeObjectURL(url); }
}

const HOW = '写真やスクショを「コピー」してから、もう一度押してください';

// 入れ口の部品。onPick(画像の文字列。はずすときは '') を呼ぶ
export function CoverPick({ b, onPick, toast, busy }) {
  const file = useRef(null);
  const [work, setWork] = useState(false);
  const use = async (blob) => {
    setWork(true);
    try { await onPick(await shrink(blob)); } catch (err) { toast({ text: err.message }); }
    setWork(false);
  };
  const latest = useRef(use); latest.current = use;
  useEffect(() => {
    const f = (e) => {
      const it = [...(e.clipboardData?.items || [])].find((x) => x.type.startsWith('image/'));
      if (!it) return; // 文字の貼り付けはふつうどおり
      e.preventDefault(); latest.current(it.getAsFile());
    };
    document.addEventListener('paste', f);
    return () => document.removeEventListener('paste', f);
  }, []);
  const paste = async () => {
    if (!navigator.clipboard?.read) { toast({ text: 'この端末では貼り付けられません。「写真から選ぶ」を使ってください' }); return; }
    try {
      for (const it of await navigator.clipboard.read()) {
        const type = it.types.find((x) => x.startsWith('image/'));
        if (type) { await use(await it.getType(type)); return; }
      }
      toast({ text: `画像がコピーされていません。${HOW}` });
    } catch { toast({ text: `貼り付けられませんでした。${HOW}` }); }
  };
  const off = busy || work;
  return html`<div class="coverpick"><${BookCover} b=${b} big=${true} /><div class="grow">
    <button type="button" class="btn wide" disabled=${off} onClick=${() => file.current.click()}>写真から選ぶ</button>
    <button type="button" class="btn wide" disabled=${off} onClick=${paste}>${work ? '入れています…' : '画像を貼り付ける'}</button>
    ${b?.cover && html`<button type="button" class="link" disabled=${off} onClick=${() => onPick('')}>画像をはずす</button>`}
    <input ref=${file} type="file" accept="image/*" hidden aria-label="表紙の画像" onChange=${(e) => { const f = e.target.files[0]; e.target.value = ''; if (f) use(f); }} />
  </div></div>`;
}

// 教材の画面で表紙を押したときの窓。選んだらすぐ保存する
export function CoverSheet({ s, tr, onClose, toast }) {
  const b = bookOf(s, tr.id) || {};
  const pick = async (img) => {
    const before = b.cover || '';
    const put = (cover) => store.savePref('study_setup', withBook(store.getState(), tr.id, { ...(bookOf(store.getState(), tr.id) || {}), cover }));
    try {
      await put(await store.putCover(tr.id, img));
      onClose();
      toast({ text: img ? '表紙を入れました' : '画像をはずしました', ...(img ? {} : { undo: () => put(before).catch((err) => toast({ text: err.message })) }) });
    } catch (err) { toast({ text: `表紙を保存できませんでした(${err.message})` }); }
  };
  return html`<${Sheet} title="表紙の画像" onClose=${onClose}><p class="fine">${tr.name}</p><${CoverPick} b=${b} onPick=${pick} toast=${toast} /><//>`;
}
