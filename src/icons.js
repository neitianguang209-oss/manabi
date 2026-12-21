// 線の絵(絵文字は使わない)。色はまわりの文字色
import { html } from './core.js';

const P = {
  film: 'M4 5h16v14H4zM4 9h16M8 5v14M16 5v14',
  check: 'M4 4h16v16H4zM8 12.5l3 3 5.5-6.5',
  gear: 'M4 7h9M19 7h1M4 17h1M11 17h9M16 4.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5zM8 14.5a2.5 2.5 0 1 1 0 5 2.5 2.5 0 0 1 0-5z',
  reload: 'M19 12a7 7 0 1 1-2.1-5M17 3v4.5h-4.5',
  filter: 'M4 6h16M7 12h10M10 18h4',
  pin: 'M9 4h6l-1 6 3 3v2H7v-2l3-3zM12 15v6',
  plus: 'M12 5v14M5 12h14',
  x: 'M6 6l12 12M18 6L6 18',
  book: 'M12 6.5C10 5 7 4.5 4 5v13c3-.5 6 0 8 1.5 2-1.5 5-2 8-1.5V5c-3-.5-6 0-8 1.5zM12 6.5v13',
  right: 'M9 5l7 7-7 7',
  heart: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z',
  search: 'M10.5 4a6.5 6.5 0 1 1 0 13 6.5 6.5 0 0 1 0-13zM15.5 15.5L20 20',
  copy: 'M9 9h10v11H9zM5 15V4h10',
  cal: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20.5h4',
  play: 'M8 5.5v13l10.5-6.5z',
  flag: 'M7 4h10v16l-5-4-5 4z',
  done: 'M5 12.5l4.5 4.5L19 7.5',
  pen: 'M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4',
  home: 'M4 11l8-7 8 7M6 10v10h12V10M10 20v-6h4v6',
  next: 'M5 6l8 6-8 6zM15 6h3v12h-3z',
  prev: 'M19 6l-8 6 8 6zM9 6H6v12h3z',
  map: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  chart: 'M4 20h16M6 20v-7M12 20V5M18 20v-10',
  clock: 'M12 4a8 8 0 1 1 0 16 8 8 0 0 1 0-16zM12 7.5V12l3 2',
  medal: 'M8 3l4 6 4-6M12 9a6 6 0 1 1 0 12 6 6 0 0 1 0-12zM12 12.5l.9 1.8 2 .3-1.4 1.4.3 2-1.8-1-1.8 1 .3-2-1.4-1.4 2-.3z',
  web: 'M4 5h16v14H4zM4 9h16',
  ear: 'M7 10a5 5 0 0 1 10 0c0 3.5-3 4-3 7a2.5 2.5 0 0 1-5 0M9.5 10a2.5 2.5 0 0 1 5 0c0 1.5-1.5 2-2 3',
  scan: 'M4 7V4h3M17 4h3v3M20 17v3h-3M7 20H4v-3M8 8v8M11 8v8M13.5 8v8M16 8v8',
  fire: 'M12 21c-3.5 0-6-2.4-6-5.6 0-3.4 2.6-5 3.4-8.4C11 8.5 12 10 12 11.5c1-1.2 1.6-3 1.4-5.5C17 8.2 18 12 18 15.4 18 18.6 15.5 21 12 21z',
  pause: 'M8 5v14M16 5v14',
  cart:'M3 4h2.5l2.2 11h10.6l2-8H7M9.5 19.5a1 1 0 1 0 0 .1M17 19.5a1 1 0 1 0 0 .1',
};

export const Icon = ({ name, size = 22 }) => html`<svg class="ic" width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d=${P[name]} /></svg>`;
