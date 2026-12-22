// 絵: 部屋・のぞくかえる・本を読むなかま。読書記録(reading-log-app)と同じ絵を使う
import React, { useState } from 'react';
import { html, lsGet, lsSet } from './core.js';

function roomSVG(){
  const h = new Date().getHours();
  const sky = h >= 5 && h < 10 ? ['#BFE0EA', '#FBE3C4', 'morning'] : h >= 10 && h < 16 ? ['#A9D5EC', '#E4F2F6', 'day'] : h >= 16 && h < 19 ? ['#E9A58E', '#F6D29B', 'evening'] : ['#2C3A5C', '#56648A', 'night'];
  const night = sky[2] === 'night';
  const light = night ? '<circle cx="76" cy="24" r="7" fill="#F4E7B6"/><circle cx="80" cy="21" r="6" fill="' + sky[0] + '"/><g fill="#F4E7B6"><circle cx="30" cy="22" r="1"/><circle cx="48" cy="36" r="1.2"/><circle cx="62" cy="17" r=".9"/></g>'
    : '<circle cx="' + (sky[2] === 'morning' ? 32 : sky[2] === 'day' ? 74 : 68) + '" cy="' + (sky[2] === 'day' ? 24 : 42) + '" r="8" fill="#F7CF6B"/>';
  const fallback = ['#66BA84', '#DB6A91', '#6296BF', '#E5A052', '#AC8BCF', '#5FB0AA', '#B99272'];
  let books_ = '';
  [[132, 45], [132, 83]].forEach(([x0, floor], row) => {
    let x = x0;
    for(let i = 0; i < 7; i++){
      const k = row * 7 + i, w = 6 + (k * 5) % 4, hh = 22 + (k * 7) % 9, c = fallback[k % fallback.length];
      books_ += '<rect x="' + x + '" y="' + (floor - hh) + '" width="' + w + '" height="' + hh + '" rx="1.2" fill="' + c + '"/><rect x="' + x + '" y="' + (floor - hh + 5) + '" width="' + w + '" height="1.6" fill="#FFF" opacity=".55"/>';
      x += w + 1;
    }
  });
  return '<svg class="room" viewBox="0 0 340 100" aria-hidden="true">' +
    // 窓
    '<rect x="14" y="6" width="84" height="76" rx="4" fill="#B99272"/><linearGradient id="roomSky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + sky[0] + '"/><stop offset="1" stop-color="' + sky[1] + '"/></linearGradient>' +
    '<rect x="19" y="11" width="74" height="66" fill="url(#roomSky)"/>' + light +
    '<path d="M19 66q18-16 36-5t38-9v25H19z" fill="' + (night ? '#2F4A45' : '#8CC48A') + '"/>' +
    '<path d="M56 11v66M19 44h74" stroke="#B99272" stroke-width="3"/><rect x="10" y="82" width="92" height="5" rx="2" fill="#A37D5C"/>' +
    // 本棚
    books_ + '<path d="M126 45h72M126 83h72" stroke="#A37D5C" stroke-width="4" stroke-linecap="round"/>' +
    // コーヒー
    '<path class="steam s1" d="M222 56q-6-7 0-13t0-12" /><path class="steam s2" d="M232 57q6-7 0-13t0-12"/>' +
    '<path d="M214 62h26v12a9 9 0 0 1-9 9h-8a9 9 0 0 1-9-9z" fill="#DF7B73"/><path d="M240 65h3a6 6 0 0 1 0 12h-4" fill="none" stroke="#DF7B73" stroke-width="3"/><ellipse cx="227" cy="62" rx="13" ry="3" fill="#6B4A36"/>' +
    '<path d="M208 85h40" stroke="#A37D5C" stroke-width="3" stroke-linecap="round"/>' +
    // レコード
    '<rect x="258" y="42" width="70" height="43" rx="5" fill="#B99272"/>' +
    '<g transform="translate(287 63) scale(1 .98)"><circle r="19" fill="#2B2B28"/><circle r="14" fill="none" stroke="#55534F" stroke-width=".8"/><circle r="10" fill="none" stroke="#55534F" stroke-width=".8"/><g class="spin"><circle r="6.5" fill="#E5A052"/><path d="M0 -6.5v4" stroke="#FFF" stroke-width="1.4"/></g><circle r="1.2" fill="#FFF"/></g>' +
    '<circle cx="318" cy="50" r="3.5" fill="#77726C"/><path d="M318 50q2 15-14 21" fill="none" stroke="#E9E7E0" stroke-width="2.4" stroke-linecap="round"/>' +
    '<path d="M4 90h332" stroke="currentColor" stroke-width="1" opacity=".14"/></svg>';
}

const frogPeekSVG = () => '<svg class="frog frog-peek" viewBox="160 156 292 232" aria-hidden="true">' +
  '<circle cx="238" cy="208" r="44" fill="#8CC48A"/><circle cx="374" cy="208" r="44" fill="#8CC48A"/>' +
  '<ellipse cx="306" cy="292" rx="130" ry="89" fill="#8CC48A"/>' +
  '<circle cx="238" cy="210" r="21" fill="#fff"/><circle cx="374" cy="210" r="21" fill="#fff"/>' +
  '<circle cx="238" cy="214" r="12" fill="#1F3522"/><circle cx="374" cy="214" r="12" fill="#1F3522"/>' +
  '<circle cx="214" cy="300" r="17" fill="#D9A592"/><circle cx="398" cy="300" r="17" fill="#D9A592"/>' +
  '<path d="M267 300q39 33 78 0" fill="none" stroke="#1F3522" stroke-width="9" stroke-linecap="round"/>' +
  '<ellipse cx="226" cy="366" rx="30" ry="21" fill="#7AB578"/><ellipse cx="386" cy="366" rx="30" ry="21" fill="#7AB578"/>' +
  '</svg>';

const eye = (x, y) => '<g class="m-eye"><circle cx="' + x + '" cy="' + y + '" r="5" fill="#2B2B28"/><circle cx="' + (x + 1.6) + '" cy="' + (y - 1.8) + '" r="1.5" fill="#fff"/></g>';
const cheeks = (y, dx) => '<circle cx="' + (100 - dx) + '" cy="' + y + '" r="6" fill="#E8A08C" opacity=".75"/><circle cx="' + (100 + dx) + '" cy="' + y + '" r="6" fill="#E8A08C" opacity=".75"/>';
const smile = y => '<path d="M92 ' + y + 'q8 7 16 0" fill="none" stroke="#2B2B28" stroke-width="2.6" stroke-linecap="round"/>';
const MASCOTS = {
  frog: { name: 'かえる', hand: '#8CC48A', body: '#D2944A', head:
    '<circle cx="74" cy="36" r="16" fill="#8CC48A"/><circle cx="126" cy="36" r="16" fill="#8CC48A"/><ellipse cx="100" cy="62" rx="48" ry="34" fill="#8CC48A"/><circle cx="74" cy="37" r="9" fill="#fff"/><circle cx="126" cy="37" r="9" fill="#fff"/>' + eye(74, 38) + eye(126, 38) + cheeks(68, 32) + smile(66) },
  cat: { name: 'ねこ', hand: '#F2C58A', body: '#7FA8C9', head:
    '<path d="M60 52L62 14l28 22zM140 52l-2-38-28 22z" fill="#F2C58A"/><ellipse cx="100" cy="60" rx="45" ry="37" fill="#F2C58A"/><path d="M90 26v13M100 24v15M110 26v13" stroke="#D99A55" stroke-width="3.5" stroke-linecap="round"/>' + eye(82, 58) + eye(118, 58) + cheeks(72, 30) +
    '<path d="M96 68h8l-4 5z" fill="#C77C6A"/><path d="M92 76q4 4 8 0q4 4 8 0" fill="none" stroke="#2B2B28" stroke-width="2.2" stroke-linecap="round"/><path d="M52 66l18 3M52 77l18-3M148 66l-18 3M148 77l-18-3" stroke="#B98A5A" stroke-width="1.8" stroke-linecap="round"/>' },
  bear: { name: 'くま', hand: '#B98B66', body: '#9DBF8E', head:
    '<circle cx="66" cy="34" r="15" fill="#B98B66"/><circle cx="134" cy="34" r="15" fill="#B98B66"/><circle cx="66" cy="34" r="7" fill="#E5C4A3"/><circle cx="134" cy="34" r="7" fill="#E5C4A3"/><ellipse cx="100" cy="60" rx="45" ry="38" fill="#B98B66"/><ellipse cx="100" cy="73" rx="19" ry="14" fill="#F1DDC4"/>' + eye(80, 56) + eye(120, 56) + cheeks(70, 32) +
    '<ellipse cx="100" cy="67" rx="6" ry="4.5" fill="#2B2B28"/>' + smile(76) },
  rabbit: { name: 'うさぎ', hand: '#F4EFE6', body: '#E3A3A8', head:
    '<ellipse cx="80" cy="22" rx="11" ry="27" fill="#F4EFE6" transform="rotate(-8 80 22)"/><ellipse cx="120" cy="22" rx="11" ry="27" fill="#F4EFE6" transform="rotate(14 120 22)"/><ellipse cx="80" cy="22" rx="5" ry="18" fill="#EFC3BD" transform="rotate(-8 80 22)"/><ellipse cx="120" cy="22" rx="5" ry="18" fill="#EFC3BD" transform="rotate(14 120 22)"/><ellipse cx="100" cy="63" rx="43" ry="34" fill="#F4EFE6"/>' + eye(83, 60) + eye(117, 60) + cheeks(72, 28) +
    '<path d="M96 68h8l-4 4z" fill="#C77C6A"/>' + smile(74) },
  penguin: { name: 'ぺんぎん', hand: '#3E5566', body: '#3E5566', head:
    '<ellipse cx="100" cy="60" rx="43" ry="39" fill="#3E5566"/><path d="M100 36c18-18 38 6 30 24-6 16-18 24-30 24s-24-8-30-24c-8-18 12-42 30-24z" fill="#FAF7EC"/>' + eye(85, 56) + eye(115, 56) + cheeks(70, 27) + '<path d="M89 66h22l-11 11z" fill="#E9A23B"/>' }
};
function mascotSVG(key){
  const m = MASCOTS[key] || MASCOTS.frog;
  return '<svg class="mascot" viewBox="22 -8 156 170" role="img" aria-label="本を読む' + m.name + '">' +
    '<ellipse cx="100" cy="155" rx="58" ry="6" fill="#000" opacity=".1"/>' +
    '<path d="M72 84q28-10 56 0l22 66q-50 14-100 0z" fill="' + m.body + '"/>' +
    '<g class="m-head">' + m.head + '</g>' +
    // 開いた本と、めくれるページ
    '<path d="M44 100q30-8 56 6q26-14 56-6v42q-30-6-56 8q-26-14-56-8z" fill="#2F5A4F"/>' +
    '<path d="M50 99q27-6 50 7v38q-23-12-50-8zM150 99q-27-6-50 7v38q23-12 50-8z" fill="#FAF7EC"/>' +
    '<path d="M60 110q16-2 30 4M60 119q16-2 30 4M60 128q16-2 30 4M140 110q-16-2-30 4M140 119q-16-2-30 4M140 128q-16-2-30 4" fill="none" stroke="#B9B2A2" stroke-width="1.8" stroke-linecap="round"/>' +
    '<path class="m-page" d="M100 106q23-13 50-7v37q-27-4-50 8z" fill="#FFFDF6" stroke="#D8D0BC" stroke-width="1"/>' +
    '<ellipse cx="47" cy="124" rx="11" ry="9" fill="' + m.hand + '"/><ellipse cx="153" cy="124" rx="11" ry="9" fill="' + m.hand + '"/>' +
    '</svg>';
}

const raw = (tag, cls, svg) => React.createElement(tag, { className: cls, dangerouslySetInnerHTML: { __html: svg } });
export const Room = () => raw('div', 'roombox', roomSVG());
export const FrogPeek = () => raw('span', 'peek', frogPeekSVG());

// 測っている間のなかま。押すと交代する
export function Mascot({ rest }) {
  const keys = Object.keys(MASCOTS);
  const [k, setK] = useState(() => (MASCOTS[lsGet('manabi:mascot')] ? lsGet('manabi:mascot') : 'frog'));
  const swap = () => { const n = keys[(keys.indexOf(k) + 1) % keys.length]; setK(n); lsSet('manabi:mascot', n); };
  return html`<button type="button" class=${'mascot-btn' + (rest ? ' rest' : '')} onClick=${swap} aria-label="なかまを交代する">${raw('span', '', mascotSVG(k))}</button>`;
}
