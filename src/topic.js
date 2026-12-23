// 動画の分類(v19): 文法・スピーキングなど。教材1枚に1つ(study_tracks.topic)。
//  再生リストは1つ=1枚、単体の動画は「文法の動画」のように分類ごとの1枚へ順に足す(サーバーの study_video_add。Muse も同じ入口)
import React, { useEffect, useRef, useState } from 'react';
import { html, lsGet, lsSet, Sheet } from './core.js';
import * as store from './store.js';
import { shortTitle, mmss } from './logic.js';
import { vidOf } from './player.js';

const PRESET = ['文法', 'スピーキング', 'リスニング', '単語', '発音', '長文'];
export const NONE = '-'; // 「分類なし」を選んだときの印
export const isLoose = (tr) => /^v-/.test(tr?.id || ''); // 単体の動画を集めた教材
export const topicsOf = (list) => [...new Set(list.map((x) => x.topic).filter(Boolean))];
const isEnglish = (sub) => /英|TOEIC|TOEFL|IELTS/i.test(sub?.name || '');

// 題から分類を予想する(選び直せる)。科目で使っている分類の名前が題に入っていれば、それを先に
const GUESS = [['文法', /文法|grammar/i], ['スピーキング', /スピーキング|英会話|speaking|話せる|瞬間英作文/i], ['リスニング', /リスニング|listening|聞き取|聞き流し|シャドーイング/i], ['発音', /発音|pronunciation/i], ['単語', /単語|語彙|熟語|vocab|フレーズ/i], ['長文', /長文|リーディング|reading/i]];
export const guessTopic = (text, have, english) => have.find((t) => text.includes(t)) || (english && GUESS.find(([, re]) => re.test(text))?.[0]) || '';

// 絞り込みの並び。分類が1つもなければ何も出さない
export function TopicTabs({ list, value, onChange }) {
  const topics = topicsOf(list);
  if (!topics.length) return null;
  const rest = list.some((x) => !x.topic);
  return html`<div class="topics" role="group" aria-label="分類">${[['', 'すべて'], ...topics.map((t) => [t, t]), ...(rest ? [[NONE, '分類なし']] : [])].map(([k, l]) => html`<button type="button" key=${k} class=${'chip' + (value === k ? ' on' : '')} aria-pressed=${value === k} onClick=${() => onChange(k)}>${l}</button>`)}</div>`;
}
export const inTopic = (tr, v) => !v || (v === NONE ? !tr.topic : tr.topic === v);
// 選んでいた分類がなくなっていたら「すべて」
export const liveTopic = (list, v) => (v && list.some((x) => inTopic(x, v)) ? v : '');
const KEY = 'manabi:topic';
export function useTopic(sid) {
  const read = () => { try { return JSON.parse(lsGet(KEY) || '{}'); } catch { return {}; } };
  const [all, setAll] = useState(read);
  return [all[sid] || '', (v) => { const next = { ...read(), [sid]: v }; setAll(next); lsSet(KEY, JSON.stringify(next)); }];
}

// 分類を選ぶ: 今ある分類 → よくある分類(英語だけ) → 自分で書く
export function TopicPick({ s, sid, value, onChange }) {
  const have = topicsOf(s.tracks.filter((x) => x.subject_id === sid));
  const sub = s.subjects.find((x) => x.id === sid);
  const list = [...new Set([...have, ...(isEnglish(sub) ? PRESET : [])])];
  const [own, setOwn] = useState(false);
  const typing = own || (!!value && !list.includes(value)) || !list.length;
  return html`<div class="tpick"><p class="tpick-h">分類</p>
    <div class="chips wrap" role="group" aria-label="分類">${list.map((t) => html`<button type="button" key=${t} class=${'chip' + (!typing && value === t ? ' on' : '')} aria-pressed=${!typing && value === t} onClick=${() => { setOwn(false); onChange(value === t ? '' : t); }}>${t}</button>`)}
      ${list.length > 0 && html`<button type="button" class=${'chip' + (typing ? ' on' : '')} aria-pressed=${typing} onClick=${() => { setOwn(true); onChange(''); }}>ほかの名前</button>`}</div>
    ${typing && html`<input value=${value} maxlength="20" onInput=${(e) => onChange(e.target.value)} placeholder="例：過去問の解説(なくてもよい)" aria-label="分類の名前" />`}</div>`;
}

const URLS = (text) => [...new Set(String(text).split(/\s+/).filter((x) => vidOf(x) || /[?&]list=/.test(x)))];
const both = (u) => vidOf(u) && /[?&]list=(?!RD)/.test(u);

/* ---- 動画を登録するページ: リンクを貼る → 中身が出る → 分類を選ぶ → 登録 ---- */
export function AddVideo({ s, subjectId, topic0, toast }) {
  const [text, setText] = useState('');
  const [whole, setWhole] = useState(false); // 再生リストの中の1本を貼ったとき、リストごと入れるか
  const [sid, setSid] = useState(subjectId || lsGet('manabi:sub') || s.subjects[0]?.id || '');
  const [topic, setTopicS] = useState(topic0 || '');
  const touched = useRef(!!topic0);
  const [lists, setLists] = useState(null), [err, setErr] = useState(''), [busy, setBusy] = useState(false), [saving, setSaving] = useState(false);
  const sub = s.subjects.find((x) => x.id === sid) || s.subjects[0];
  const urls = URLS(text), mixed = urls.some(both);
  const use = urls.map((u) => (both(u) && !whole ? `https://www.youtube.com/watch?v=${vidOf(u)}` : u));
  const key = use.join('\n');
  // 貼ったらすぐ中身を読む(題を見て確かめられるように)
  useEffect(() => {
    setLists(null); setErr('');
    if (!key) { setBusy(false); return undefined; }
    let gone = false;
    setBusy(true);
    const id = setTimeout(() => store.readPlaylists(use).then((ls) => { if (!gone) setLists(ls); }).catch((e) => { if (!gone) setErr(e.message); }).finally(() => { if (!gone) setBusy(false); }), 500);
    return () => { gone = true; clearTimeout(id); };
  }, [key]);
  useEffect(() => {
    if (!lists || touched.current) return;
    setTopicS(guessTopic(lists.map((l) => `${l.title} ${l.items[0]?.title || ''}`).join(' '), topicsOf(s.tracks.filter((x) => x.subject_id === sub?.id)), isEnglish(sub)));
  }, [lists, sub?.id]);
  const setTopic = (v) => { touched.current = true; setTopicS(v); };
  const paste = async () => {
    try { const t = await navigator.clipboard.readText(); if (URLS(t).length) setText((x) => [x.trim(), t.trim()].filter(Boolean).join('\n')); else toast({ text: 'コピーした中に YouTube のリンクがありません' }); } catch { toast({ text: '枠を長押しして「ペースト」を押してください' }); }
  };
  const save = async () => {
    setSaving(true);
    try {
      const r = await store.addVideos({ subject_id: sub.id, topic: topic.trim(), items: lists.flatMap((l) => l.items), ...(lists.length === 1 && !lists[0].single ? { name: lists[0].title } : {}) });
      const to = r.cards.at(-1), names = [...new Set(r.cards.map((c) => c.name))];
      toast({ text: r.added ? `${r.added}本を「${names.slice(0, 2).join('」「')}」に入れました${r.already ? `(${r.already}本は登録済み)` : ''}` : `もう「${names[0]}」に入っています` });
      location.hash = `#/shelf/${encodeURIComponent(to.id)}`;
    } catch (e) { setSaving(false); toast({ text: e.message }); }
  };
  const n = lists ? lists.reduce((a, l) => a + l.items.length, 0) : 0;
  return html`<div class="page"><div class="form">
    <label>YouTube のリンク(動画でも再生リストでも。いくつでも)<textarea rows="3" value=${text} onInput=${(e) => setText(e.target.value)} placeholder="https://youtu.be/…"></textarea></label>
    <button type="button" class="btn wide" onClick=${paste}>コピーしたリンクを貼る</button>
    ${mixed && html`<div class="seg">${[[false, 'この動画だけ'], [true, '再生リストごと']].map(([k, l]) => html`<button type="button" key=${l} class=${whole === k ? 'on' : ''} aria-pressed=${whole === k} onClick=${() => setWhole(k)}>${l}</button>`)}</div>`}
    ${busy && html`<p class="hint">中身を読んでいます…</p>`}${err && html`<p class="notice">${err}</p>`}
    ${lists && html`<div class="card list addv">${lists.map((l, i) => html`<div class="addv-r" key=${l.list + i}><span class="thumb"><img src=${`https://i.ytimg.com/vi/${vidOf(l.items[0].url)}/mqdefault.jpg`} alt="" /></span><span class="grow"><b>${shortTitle(l.title) || '再生リスト'}</b><small class="num">${l.single ? `動画${l.items[0].d ? ` ・ ${mmss(l.items[0].d)}` : ''}` : `再生リスト ・ ${l.items.length}本`}</small></span></div>`)}</div>`}
    <label>科目<select value=${sub?.id} onChange=${(e) => { setSid(e.target.value); touched.current = false; setTopicS(''); }}>${s.subjects.map((x) => html`<option key=${x.id} value=${x.id}>${x.name}</option>`)}</select></label>
    <${TopicPick} key=${sub?.id} s=${s} sid=${sub?.id} value=${topic} onChange=${setTopic} />
    <button class="btn primary" disabled=${!lists || saving} onClick=${save}>${saving ? '登録しています…' : lists ? `${n}本を${topic.trim() ? `「${topic.trim()}」に` : ''}登録する` : '登録する'}</button>
    <p class="fine">動画1本ずつのものは、分類ごとに1つの教材へ順に足していきます。再生リストは、そのまま1つの教材になります。</p>
    <a class="link" href=${`#/add/video?full=1${sub ? `&s=${encodeURIComponent(sub.id)}` : ''}`}>いくつかの再生リストを1つの教材にまとめる・章を当てる</a>
  </div></div>`;
}

// 単体の動画を別の分類へ移す・外す(まだ見ていない動画だけ)
export function MoveTopicSheet({ s, tr, n, toast, onClose }) {
  const [v, setV] = useState(''), [busy, setBusy] = useState(false);
  const it = tr.items[n - 1];
  const go = async (more, text) => { setBusy(true); try { await store.moveItem({ id: tr.id, n, ...more }); onClose(); toast({ text }); } catch (e) { setBusy(false); toast({ text: e.message }); } };
  return html`<${Sheet} title="この動画の分類" onClose=${onClose}><div class="form"><p class="pre">${it?.title}</p><p class="fine">いまは ${tr.topic || '分類なし'}</p>
    <${TopicPick} s=${s} sid=${tr.subject_id} value=${v} onChange=${setV} />
    <button class="btn primary" disabled=${busy || !v.trim() || v.trim() === tr.topic} onClick=${() => go({ topic: v.trim() }, `「${v.trim()}」に移しました`)}>${v.trim() ? `「${v.trim()}」に移す` : '移す分類を選ぶ'}</button>
    <button class="btn danger" disabled=${busy} onClick=${() => go({ remove: true }, 'この動画を外しました')}>この動画を教材から外す</button></div><//>`;
}
