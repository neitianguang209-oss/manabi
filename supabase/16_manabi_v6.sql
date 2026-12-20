-- まなび v6(2026-12-20): 勉強のしかた(単語・文法・座学など)の欄、科目ごとの設定、「何本見た」の取り消し。何度流しても同じ結果になる
alter table study_records add column if not exists way text;

-- 続きカードの直前の記録(10分以内のいちばん新しい1件)を取り消して、場所と計測を元に戻す
create or replace function study_track_undo(a jsonb) returns jsonb
language plpgsql security definer set search_path to 'public' as $$
declare l study_track_logs; tr study_tracks; it jsonb; v_t int := nullif(a->>'t','')::int;
  v_at timestamptz := nullif(a->>'started_at','')::timestamptz;
begin
  select * into tr from study_tracks where id = a->>'id' for update;
  if tr.id is null then raise exception '続きカードが見つかりません'; end if;
  select * into l from study_track_logs where track_id = tr.id order by created_at desc limit 1;
  if l.id is null or l.id <> (a->>'log_id')::uuid or l.created_at < now() - interval '10 minutes' then
    raise exception 'もう取り消せません。記録の画面から直してください'; end if;
  if v_at > now() then v_at := now(); end if;
  if l.record_id is not null then update study_records set deleted = true, updated_at = now() where id = l.record_id; end if;
  if l.mode = 'listen' then
    update study_tracks set listen_n = l.from_n, listen_t = v_t, started_at = v_at, paused_at = null,
      started_mode = case when v_at is not null then 'listen' end, updated_at = now() where id = tr.id;
  else
    select x into it from jsonb_array_elements(tr.items) x where (x->>'n')::int = l.from_n limit 1;
    update study_tracks set next_n = l.from_n, next_title = coalesce(it->>'title', next_title), next_url = coalesce(it->>'url', next_url), next_t = v_t,
      started_at = v_at, paused_at = null, started_mode = case when v_at is not null then 'focus' end, updated_at = now() where id = tr.id;
    -- この記録で付いた章の「読んだ」だけ外す
    update study_marks m set read_on = null, updated_at = now()
      from (select x->>'chapter_id' c, max((x->>'n')::int) last_n from jsonb_array_elements(tr.items) x where coalesce(x->>'chapter_id','') <> '' group by 1) q
     where m.subject_id = tr.subject_id and m.chapter_id = q.c and m.read_on = l.day and q.last_n >= l.from_n and q.last_n < l.to_n;
  end if;
  delete from study_track_logs where id = l.id;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function study_track_undo(jsonb) from public, anon, authenticated;

do $do$
declare d text;
begin
  d := pg_get_functiondef('study_api(text,text,jsonb)'::regprocedure);
  if position('study_track_undo' in d) = 0 then
    d := replace(d, $q$  if p_action in ('track',$q$, $q$  if p_action = 'undo' then return study_track_undo(a); end if;
  if p_action in ('track',$q$);
    d := replace(d, $q$minutes, track_id, mode, note, chapter_id)$q$, $q$minutes, track_id, mode, note, chapter_id, way)$q$);
    d := replace(d, $q$nullif(a->>'chapter_id',''))$q$, $q$nullif(a->>'chapter_id',''), nullif(left(a->>'way',30),''))$q$);
    d := replace(d, $q$chapter_id = excluded.chapter_id,$q$, $q$chapter_id = excluded.chapter_id, way = excluded.way,$q$);
    d := replace(d, $q$not in ('study_books','study_goal') then raise exception 'key は study_books か study_goal'$q$, $q$not in ('study_books','study_goal','study_setup') then raise exception 'key は study_books・study_goal・study_setup'$q$);
    if position('study_track_undo' in d) = 0 or position('way = excluded.way' in d) = 0 or position('chapter_id, way)' in d) = 0
      or position($q$'way',30$q$ in d) = 0 or position('study_setup' in d) = 0 then raise exception 'study_api を書き換えられませんでした'; end if;
    execute d;
  end if;
  d := pg_get_functiondef('study_load()'::regprocedure);
  if position('study_setup' in d) = 0 then
    d := replace(d, $q$'study_goal','study_busy'$q$, $q$'study_goal','study_busy','study_setup'$q$);
    if position('study_setup' in d) = 0 then raise exception 'study_load を書き換えられませんでした'; end if;
    execute d;
  end if;
end $do$;
