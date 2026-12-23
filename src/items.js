// 動画の番号と一覧(v11)。題の中の番号(A02・part13 など)を大きく出して、一目で選べるようにする
import React, { useEffect, useRef } from 'react';
import { html } from './core.js';
import { labelOf, jumpsOf, shortTitle, mmss, playsOf } from './logic.js';

// 番号。記号が長いとき(part・第…回)は数字だけ大きくする
export function Code({ tr, n, big }) {
  const c = labelOf(tr, n);
  return html`<b class=${'code num' + (big ? ' big' : '')}>${c.pre && html`<span class=${c.letter || c.pre === '#' ? '' : 'sm'}>${c.pre}</span>`}${c.no}${c.post && html`<span class="sm">${c.post}</span>`}</b>`;
}

// 一覧。from〜to は蛍光ペンの色、cur は「次はここ」。上の記号を押すとそこまで飛ぶ
// tag を渡すと「次はここ」の代わりに、その札を出す(記録の窓)
export function ItemList({ tr, from, to, cur, focus, tag, onPick }) {
  const box = useRef(null);
  const jumps = jumpsOf(tr);
  const top = (n) => { const el = box.current?.querySelector(`[data-n="${n}"]`); return el ? el.offsetTop : 0; };
  const jump = (n) => { if (box.current) box.current.scrollTop = Math.max(0, top(n) - 2); };
  const at = focus || to || cur || 1;
  // 開いたときは いまの1つ前から見せる。数を増やして外へ出たら追いかける
  const first = useRef(true);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const y = top(at);
    if (first.current) { first.current = false; el.scrollTop = Math.max(0, top(Math.max(1, (from || at) - 1))); if (y + 60 > el.scrollTop + el.clientHeight) el.scrollTop = y - el.clientHeight + 90; return; }
    if (y < el.scrollTop || y + 60 > el.scrollTop + el.clientHeight) el.scrollTop = Math.max(0, y - el.clientHeight / 2);
  }, [at]);
  return html`<div class="items">
    ${jumps.length > 0 && html`<div class="jumps" role="group" aria-label="飛ぶ">${jumps.map((j) => html`<button type="button" key=${j.n} class="num" onClick=${() => jump(j.n)}>${j.text}</button>`)}</div>`}
    <div class="itemlist" ref=${box}>${tr.items.map((it, i) => {
      const n = i + 1, c = labelOf(tr, n);
      const on = to ? n === to : n === cur;
      const mark = tag ? tag(n) : n === cur ? '次はここ' : '';
      return html`<button type="button" key=${n} data-n=${n} class=${'item' + (from && n >= from && n <= to ? ' span' : '') + (on ? ' on' : '') + (mark === '次回ここから' ? ' after' : '')} aria-pressed=${on} aria-label=${`${c.text} ${shortTitle(it.title)}`} onClick=${() => onPick(n)}>
        <${Code} tr=${tr} n=${n} />
        <span class="item-t">${shortTitle(it.title)}</span>
        <span class="item-r num">${mark ? html`<em>${mark}</em>` : ''}${it.d ? mmss(it.d) : ''}${playsOf(tr, n) > 0 && html`<i>${playsOf(tr, n)}回</i>`}</span></button>`;
    })}</div></div>`;
}
