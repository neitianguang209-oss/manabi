-- v14 (2026-12-22) 測り始めの時刻を端末から受け取る・教材の表紙の画像
--  ・start / pause / resume に at(押した時刻)を渡せる。電波が切れてあとから送り直しても、押した時刻のまま測れる
--    (at がなければ今まで通り now()。未来の時刻と36時間より前は受け付けず、近い方に寄せる)
--  ・study_covers: 貼り付けた表紙の画像(縮めた JPEG)。study_setup.tracks[id].book.cover には 'img:版' だけを置く
--  ・週1の控え(app_backups_dump_part)の対象に study_covers を足す
create table if not exists study_covers (
  track_id text primary key,
  ver text not null,
  image text not null check (image like 'data:image/%' and length(image) <= 400000),
  updated_at timestamptz not null default now()
);
alter table study_covers enable row level security;
revoke all on study_covers from anon, authenticated;

do $do$
declare d text; o text;
begin
  -- 1) 測り始め
  d := pg_get_functiondef('public.study_track_apply(text,jsonb,text)'::regprocedure);
  o := 'update study_tracks set started_at = now(), paused_at = null, started_mode = v_mode';
  if position(o in d) = 0 then raise exception 'start の場所が見つかりません'; end if;
  execute replace(d, o, 'update study_tracks set started_at = greatest(now() - interval ''36 hours'', least(now(), coalesce(nullif(a->>''at'','''')::timestamptz, now()))), paused_at = null, started_mode = v_mode');

  -- 2) 一時停止・再開・表紙
  d := pg_get_functiondef('public.study_api(text,text,jsonb)'::regprocedure);
  o := 'set paused_at = now(), updated_at = now() where id';
  if position(o in d) = 0 then raise exception 'pause の場所が見つかりません'; end if;
  d := replace(d, o, 'set paused_at = greatest(started_at, least(now(), coalesce(nullif(a->>''at'','''')::timestamptz, now()))), updated_at = now() where id');
  o := 'set started_at = started_at + (now() - paused_at), paused_at = null';
  if position(o in d) = 0 then raise exception 'resume の場所が見つかりません'; end if;
  d := replace(d, o, 'set started_at = started_at + (greatest(paused_at, least(now(), coalesce(nullif(a->>''at'','''')::timestamptz, now()))) - paused_at), paused_at = null');
  o := '  if v_label ilike ''muse%'' then raise exception';
  if position(o in d) = 0 then raise exception 'muse の場所が見つかりません'; end if;
  d := replace(d, o, $x$  if p_action = 'pics' then
    return coalesce((select jsonb_object_agg(c.ver, c.image) from study_covers c
      where c.ver in (select jsonb_array_elements_text(coalesce(a->'vers','[]')))), '{}');
  end if;
$x$ || o);
  o := '  if p_action = ''undo'' then return study_track_undo(a); end if;';
  if position(o in d) = 0 then raise exception 'undo の場所が見つかりません'; end if;
  d := replace(d, o, o || $x$
  if p_action = 'pic' then
    if coalesce(a->>'id','') = '' or coalesce(a->>'ver','') = '' or coalesce(a->>'image','') = '' then raise exception 'id・ver・image が必要です'; end if;
    insert into study_covers(track_id, ver, image) values (a->>'id', a->>'ver', a->>'image')
    on conflict (track_id) do update set ver = excluded.ver, image = excluded.image, updated_at = now();
    return jsonb_build_object('ok', true);
  end if;$x$);
  execute d;

  -- 3) 週1の控え
  select pg_get_functiondef(oid) into d from pg_proc where proname = 'app_backups_dump_part' and pronamespace = 'public'::regnamespace;
  if position('''study_covers''' in d) = 0 then
    o := '''study_track_logs'',';
    if position(o in d) = 0 then raise exception '控えの一覧が見つかりません'; end if;
    execute replace(d, o, o || '''study_covers'',');
  end if;
end $do$;
