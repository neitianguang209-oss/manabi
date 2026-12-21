-- v9 (2026-12-21) 周回(ループ)と、動画の途中の位置(分・秒)の記録
--  ・最後の動画まで見終わると、自動で「次の周の1本目」に戻る(study_track_apply の progress)
--  ・何周目か: study_tracks.lap(集中)/ listen_lap(ながら。空なら lap と同じ)
--  ・見終わった周の記録: study_tracks.laps = [{lap, mode, start, end, minutes}]
--  ・ノートの1件ごとに、その周と止めた位置(秒)を残す: study_track_logs.lap / t
--  ・すでに「全部見終わり」で止まっている教材は、action = 'newlap' で次の周へ(アプリの「もう一周する」)
alter table study_tracks add column if not exists lap int not null default 1;
alter table study_tracks add column if not exists listen_lap int;
alter table study_tracks add column if not exists laps jsonb not null default '[]';
alter table study_track_logs add column if not exists lap int;
alter table study_track_logs add column if not exists t int;

-- 見終わった周を laps に足した配列を返す(同じ周・同じ見方がもうあれば、そのまま)
create or replace function study_laps_add(p_id text, p_mode text, p_lap int, p_day date) returns jsonb
language sql security definer set search_path to 'public' as $$
  select case
    when exists (select 1 from study_tracks t, jsonb_array_elements(t.laps) x where t.id = p_id and x->>'mode' = p_mode and (x->>'lap')::int = p_lap)
      then (select laps from study_tracks where id = p_id)
    else (select laps from study_tracks where id = p_id) || jsonb_build_array(jsonb_build_object(
      'lap', p_lap, 'mode', p_mode,
      'start', (select min(day) from study_track_logs where track_id = p_id and mode = p_mode and coalesce(lap, 1) = p_lap),
      'end', p_day,
      'minutes', (select coalesce(sum(minutes), 0) from study_track_logs where track_id = p_id and mode = p_mode and coalesce(lap, 1) = p_lap)))
  end
$$;
revoke all on function study_laps_add(text, text, int, date) from public, anon, authenticated;

create or replace function study_laps_drop(p_laps jsonb, p_lap int, p_mode text) returns jsonb
language sql immutable as $$
  select coalesce((select jsonb_agg(x) from jsonb_array_elements(p_laps) x
    where not ((x->>'lap')::int = p_lap and x->>'mode' = p_mode)), '[]'::jsonb)
$$;
revoke all on function study_laps_drop(jsonb, int, text) from public, anon, authenticated;

-- 今ある関数の文字を1か所ずつ置き換える(見つからない・数が合わないときは何も変えずに止まる)
create or replace function pg_temp.rep(src text, o text, n text, cnt int default 1) returns text language plpgsql as $f$
declare c int;
begin
  c := (length(src) - length(replace(src, o, ''))) / greatest(1, length(o));
  if c <> cnt then raise exception '置き換え先が % 個(期待 %): %', c, cnt, left(o, 90); end if;
  return replace(src, o, n);
end $f$;

do $do$
declare n text;
begin
  /* ---- study_track_apply ---- */
  n := pg_get_functiondef('study_track_apply(text,jsonb,text)'::regprocedure);
  n := pg_temp.rep(n, $o$v_q text; v_mode text; v_cur int;$o$,
    $n$v_q text; v_mode text; v_cur int; v_lap int; v_wrap boolean := false; v_pn int; v_pt int; v_ptitle text; v_purl text; it1 jsonb;$n$);
  n := pg_temp.rep(n, $o$raise exception 'mode は focus か listen'; end if;$o$,
    $n$raise exception 'mode は focus か listen'; end if;
  v_lap := (case when v_mode = 'listen' then coalesce(tr.listen_lap, tr.lap) else tr.lap end);$n$);
  -- ノートに、その周と止めた位置(秒)を残す
  n := pg_temp.rep(n, $o$by_who, record_id, mode)$o$, $n$by_who, record_id, mode, lap, t)$n$, 2);
  n := pg_temp.rep(n, $o$nullif(left(a->>'note',500),''), p_by, v_rec, v_mode);$o$, $n$nullif(left(a->>'note',500),''), p_by, v_rec, v_mode, v_lap, null);$n$);
  n := pg_temp.rep(n, $o$v_note, p_by, v_rec, v_mode);$o$, $n$v_note, p_by, v_rec, v_mode, v_lap, (case when v_wrap then null else v_t end));$n$);
  -- 場所だけ直すとき(quiet)は、周も指定で直せる
  n := pg_temp.rep(n, $o$listen_n = v_n, listen_t = v_t, updated_at = now()$o$,
    $n$listen_n = v_n, listen_t = v_t, listen_lap = coalesce(nullif(a->>'lap','')::int, listen_lap), updated_at = now()$n$, 2);
  n := pg_temp.rep(n, $o$next_url = v_url, next_t = v_t, updated_at = now() where id = tr.id; end if;$o$,
    $n$next_url = v_url, next_t = v_t, lap = coalesce(nullif(a->>'lap','')::int, lap), updated_at = now() where id = tr.id; end if;$n$);
  -- 最後まで見終わったら、次の周の1本目へ
  n := pg_temp.rep(n, $o$v_note := nullif(left(btrim(coalesce(a->>'note','')),500),'');$o$,
    $n$v_wrap := v_cnt > 0 and v_n is not null and v_n > v_cnt and coalesce(v_cur, 1) <= v_cnt;
  if v_wrap then
    select x into it1 from jsonb_array_elements(tr.items) x where (x->>'n')::int = 1 limit 1;
    v_pn := 1; v_pt := null; v_ptitle := it1->>'title'; v_purl := it1->>'url';
  else
    v_pn := v_n; v_pt := v_t; v_ptitle := v_title; v_purl := v_url;
  end if;
  v_note := nullif(left(btrim(coalesce(a->>'note','')),500),'');$n$);
  n := pg_temp.rep(n, $o$update study_tracks set listen_n = v_n, listen_t = v_t, started_at = null, started_mode = null, updated_at = now() where id = tr.id;$o$,
    $n$update study_tracks set listen_n = v_pn, listen_t = v_pt, listen_lap = (case when v_wrap then v_lap + 1 else coalesce(listen_lap, lap) end),
      laps = (case when v_wrap then study_laps_add(tr.id, v_mode, v_lap, v_day) else laps end), started_at = null, started_mode = null, updated_at = now() where id = tr.id;$n$);
  n := pg_temp.rep(n, $o$update study_tracks set next_n = v_n, next_title = v_title, next_url = v_url, next_t = v_t, started_at = null, started_mode = null, updated_at = now() where id = tr.id;$o$,
    $n$update study_tracks set next_n = v_pn, next_title = v_ptitle, next_url = v_purl, next_t = v_pt, lap = (case when v_wrap then v_lap + 1 else lap end),
      laps = (case when v_wrap then study_laps_add(tr.id, v_mode, v_lap, v_day) else laps end), started_at = null, started_mode = null, updated_at = now() where id = tr.id;$n$);
  n := pg_temp.rep(n, $o$'from_n', v_from, 'next_n', v_n, 'next_title', v_title,$o$, $n$'from_n', v_from, 'next_n', v_pn, 'next_title', v_ptitle,$n$);
  n := pg_temp.rep(n, $o$'next_url', v_url, 'minutes', v_min, 'ask_minutes', v_ask, 'total', v_cnt);$o$,
    $n$'next_url', v_purl, 'minutes', v_min, 'ask_minutes', v_ask, 'total', v_cnt, 'lapped', v_wrap, 'lap', (case when v_wrap then v_lap + 1 else v_lap end));$n$);
  -- もう一周する(いまの周を見終わった周として laps に残し、1本目に戻す)
  n := pg_temp.rep(n, $o$if p_action <> 'progress' then raise exception 'unknown action %', p_action; end if;$o$,
    $n$if p_action = 'newlap' then
    v_cnt := jsonb_array_length(tr.items);
    if v_cnt = 0 then raise exception '周を数えるのは動画の再生リストがあるカードだけです'; end if;
    select x into it1 from jsonb_array_elements(tr.items) x where (x->>'n')::int = 1 limit 1;
    if v_mode = 'listen' then
      update study_tracks set laps = study_laps_add(tr.id, 'listen', v_lap, v_day), listen_n = 1, listen_t = null, listen_lap = v_lap + 1, updated_at = now() where id = tr.id;
    else
      update study_tracks set laps = study_laps_add(tr.id, 'focus', v_lap, v_day), next_n = 1, next_title = it1->>'title', next_url = it1->>'url', next_t = null, lap = v_lap + 1,
        started_at = null, started_mode = null, paused_at = null, updated_at = now() where id = tr.id;
    end if;
    return jsonb_build_object('ok', true, 'mode', v_mode, 'track', tr.name, 'lap', v_lap + 1);
  end if;

  if p_action <> 'progress' then raise exception 'unknown action %', p_action; end if;$n$);
  execute n;

  /* ---- 取り消し: 周も元に戻す ---- */
  n := pg_get_functiondef('study_track_undo(jsonb)'::regprocedure);
  n := pg_temp.rep(n, $o$listen_n = l.from_n, listen_t = v_t,$o$,
    $n$listen_n = l.from_n, listen_t = v_t, listen_lap = coalesce(l.lap, listen_lap),
      laps = (case when l.lap is not null and l.lap < coalesce(tr.listen_lap, tr.lap) then study_laps_drop(laps, l.lap, 'listen') else laps end),$n$);
  n := pg_temp.rep(n, $o$next_n = l.from_n, next_title =$o$,
    $n$lap = coalesce(l.lap, lap), laps = (case when l.lap is not null and l.lap < tr.lap then study_laps_drop(laps, l.lap, 'focus') else laps end),
      next_n = l.from_n, next_title =$n$);
  execute n;

  /* ---- 入り口(アプリ・Muse)に newlap を通す ---- */
  n := pg_get_functiondef('study_api(text,text,jsonb)'::regprocedure);
  n := pg_temp.rep(n, $o$('track','start','stop','progress','minutes','speed','master')$o$, $n$('track','start','stop','progress','minutes','speed','master','newlap')$n$);
  execute n;
  n := pg_get_functiondef('study_muse(text,jsonb)'::regprocedure);
  n := pg_temp.rep(n, $o$('progress','start','stop','minutes','track','speed','master')$o$, $n$('progress','start','stop','minutes','track','speed','master','newlap')$n$);
  n := pg_temp.rep(n, $o$/ minutes / track / master'$o$, $n$/ minutes / track / master / newlap'$n$);
  execute n;
end $do$;

-- 17b: ながらの周は、聞き始めていない間だけ集中に合わせ、聞き始めたあとは(決めるまで)1周目とする
create or replace function pg_temp.rep2(src text, o text, n text, cnt int default 1) returns text language plpgsql as $f$
declare c int;
begin
  c := (length(src) - length(replace(src, o, ''))) / greatest(1, length(o));
  if c <> cnt then raise exception '置き換え先が % 個(期待 %): %', c, cnt, left(o, 90); end if;
  return replace(src, o, n);
end $f$;
do $do$
declare n text;
begin
  n := pg_get_functiondef('study_track_apply(text,jsonb,text)'::regprocedure);
  n := pg_temp.rep2(n, $o$coalesce(tr.listen_lap, tr.lap)$o$, $n$coalesce(tr.listen_lap, case when tr.listen_n is null then tr.lap else 1 end)$n$);
  n := pg_temp.rep2(n, $o$coalesce(listen_lap, lap)$o$, $n$coalesce(listen_lap, case when listen_n is null then lap else 1 end)$n$);
  execute n;
  n := pg_get_functiondef('study_track_undo(jsonb)'::regprocedure);
  n := pg_temp.rep2(n, $o$coalesce(tr.listen_lap, tr.lap)$o$, $n$coalesce(tr.listen_lap, case when tr.listen_n is null then tr.lap else 1 end)$n$);
  n := pg_temp.rep2(n, $o$listen_lap = coalesce(l.lap, listen_lap)$o$, $n$listen_lap = coalesce(l.lap, listen_lap, case when listen_n is null then lap else 1 end)$n$);
  execute n;
end $do$;
