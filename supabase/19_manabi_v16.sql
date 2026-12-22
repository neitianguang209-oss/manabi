-- まなび v16: 時間を秒まで残す・記録をあとから直す
alter table study_records add column if not exists secs int check (secs >= 0 and secs <= 86400);
alter table study_track_logs add column if not exists secs int check (secs >= 0 and secs <= 86400);

create or replace function public.study_fix(a jsonb) returns jsonb
language plpgsql security definer set search_path to 'public' as $function$
-- 記録1件を直す・消す。a.back を渡すと、直す前の中身に戻す(取り消し)
declare b jsonb := a->'back'; l study_track_logs; r study_records; tr study_tracks; it jsonb; before jsonb;
  v_del boolean := coalesce((a->>'deleted')::boolean, false); v_sec int := nullif(a->>'secs','')::int; v_min int := nullif(a->>'minutes','')::int;
  v_day date; v_mode text; v_note text; v_from int; v_to int; v_t int; v_cur int; v_own boolean := false; v_new uuid; v_pos int;
begin
  if b is not null then
    if nullif(b->>'new_rec','') is not null then update study_records set deleted = true, updated_at = now() where id = (b->>'new_rec')::uuid; end if;
    if jsonb_typeof(b->'record') = 'object' then
      delete from study_records where id = (b->'record'->>'id')::uuid;
      insert into study_records select (jsonb_populate_record(null::study_records, b->'record')).*;
    end if;
    if jsonb_typeof(b->'log') = 'object' then
      delete from study_track_logs where id = (b->'log'->>'id')::uuid;
      insert into study_track_logs select (jsonb_populate_record(null::study_track_logs, b->'log')).*;
      if nullif(b->>'moved_to','') is not null then
        if b->'log'->>'mode' = 'listen' then
          update study_tracks set listen_n = (b->'track'->>'listen_n')::int, listen_t = (b->'track'->>'listen_t')::int, updated_at = now()
           where id = b->'log'->>'track_id' and listen_n = (b->>'moved_to')::int;
        else
          update study_tracks set next_n = (b->'track'->>'next_n')::int, next_t = (b->'track'->>'next_t')::int, next_title = b->'track'->>'next_title', next_url = b->'track'->>'next_url', updated_at = now()
           where id = b->'log'->>'track_id' and next_n = (b->>'moved_to')::int;
        end if;
      end if;
    end if;
    return jsonb_build_object('ok', true);
  end if;

  if nullif(a->>'log_id','') is not null then select * into l from study_track_logs where id = (a->>'log_id')::uuid for update; end if;
  if nullif(a->>'id','') is not null then
    select * into r from study_records where id = (a->>'id')::uuid and not deleted for update;
    if l.id is null then select * into l from study_track_logs where record_id = r.id for update; end if;
  end if;
  if l.id is null and r.id is null then raise exception 'その記録が見つかりません。読み込み直してください'; end if;
  if v_sec is not null then
    if v_sec < 0 or v_sec > 86400 then raise exception '時間は24時間までです'; end if;
    v_min := case when v_sec = 0 then 0 else greatest(1, round(v_sec / 60.0)::int) end;
  end if;
  v_day := coalesce(nullif(a->>'day','')::date, r.day, l.day);
  v_mode := coalesce(nullif(a->>'mode',''), l.mode, r.mode);
  v_note := nullif(left(btrim(coalesce(a->>'note','')), 500), '');
  before := jsonb_build_object('log', to_jsonb(l), 'record', to_jsonb(r));
  if l.id is null then before := before || '{"log":null}'; end if;
  if r.id is null then before := before || '{"record":null}'; end if;

  if l.id is not null then
    select * into tr from study_tracks where id = l.track_id for update;
    before := before || jsonb_build_object('track', to_jsonb(tr) - 'items' - 'mastered' - 'laps');
    v_from := coalesce(nullif(a->>'from_n','')::int, l.from_n);
    v_to := coalesce(nullif(a->>'to_n','')::int, l.to_n);
    v_t := case when a ? 't' then nullif(a->>'t','')::int else l.t end;
    if v_from < 1 or v_to < 1 then raise exception 'ページは1からです'; end if;
    -- いまの「次はここから」がこの記録で決まったものなら、場所も一緒に直す
    v_cur := case when l.mode = 'listen' then tr.listen_n else tr.next_n end;
    v_own := l.to_n is not null and v_cur = l.to_n and not exists (select 1 from study_track_logs x where x.track_id = l.track_id and x.mode = l.mode
      and x.created_at > l.created_at and x.to_n = l.to_n and x.from_n is distinct from x.to_n);
    v_pos := case when v_del then l.from_n else v_to end;
    if v_own and v_mode = l.mode and v_pos is not null and (v_pos <> v_cur or (not v_del and v_t is distinct from l.t)) then
      if l.mode = 'listen' then
        update study_tracks set listen_n = v_pos, listen_t = case when v_del then null else v_t end, updated_at = now() where id = tr.id;
      else
        select x into it from jsonb_array_elements(tr.items) x where (x->>'n')::int = v_pos limit 1;
        update study_tracks set next_n = v_pos, next_t = case when v_del then null else v_t end,
          next_title = case when it is not null then it->>'title'
            when jsonb_array_length(tr.items) > 0 then '全部終わりました'
            when next_title ~ '(p\.|No\.)\s*\d+' then regexp_replace(next_title, '(p\.|No\.)\s*\d+', '\1' || v_pos)
            else 'p.' || v_pos end,
          next_url = coalesce(it->>'url', next_url), updated_at = now() where id = tr.id;
        -- 動画を少なく直したときは、この記録で付いた章の「読んだ」も外す
        if jsonb_array_length(tr.items) > 0 and v_pos < l.to_n then
          update study_marks m set read_on = null, updated_at = now()
            from (select x->>'chapter_id' c, max((x->>'n')::int) last_n from jsonb_array_elements(tr.items) x where coalesce(x->>'chapter_id','') <> '' group by 1) q
           where m.subject_id = tr.subject_id and m.chapter_id = q.c and m.read_on = l.day and q.last_n >= v_pos and q.last_n < l.to_n;
        end if;
      end if;
      before := before || jsonb_build_object('moved_to', v_pos);
    end if;
  end if;

  if v_del then
    if r.id is not null then update study_records set deleted = true, updated_at = now() where id = r.id; end if;
    if l.id is not null then delete from study_track_logs where id = l.id; end if;
    return jsonb_build_object('ok', true, 'before', before);
  end if;

  if r.id is null and v_min > 0 then
    v_new := gen_random_uuid();
    insert into study_records(id, subject_id, kind, day, minutes, secs, track_id, mode) values (v_new, tr.subject_id, 'daily', v_day, v_min, v_sec, tr.id, v_mode);
    before := before || jsonb_build_object('new_rec', v_new);
  elsif r.id is not null and v_min = 0 then
    if l.id is null then raise exception '時間を入れてください。いらない記録なら「この記録を消す」を押してください'; end if;
    update study_records set deleted = true, updated_at = now() where id = r.id;
  elsif r.id is not null then
    update study_records set day = v_day, mode = v_mode, minutes = coalesce(v_min, minutes), secs = case when v_min is null then secs else v_sec end,
      subject_id = case when l.id is null and track_id is null then coalesce(nullif(a->>'subject_id',''), subject_id) else subject_id end,
      way = case when a ? 'way' then nullif(left(a->>'way',30),'') else way end,
      note = case when l.id is null then v_note end, updated_at = now() where id = r.id;
  end if;
  if l.id is not null then
    update study_track_logs set day = v_day, mode = v_mode, from_n = v_from, to_n = v_to, t = v_t, note = v_note,
      minutes = case when v_min is null then minutes else nullif(v_min, 0) end, secs = case when v_min is null then secs else nullif(v_sec, 0) end,
      record_id = case when v_min = 0 then null else coalesce(v_new, record_id) end where id = l.id;
  end if;
  return jsonb_build_object('ok', true, 'before', before);
end $function$;
revoke all on function public.study_fix(jsonb) from public, anon, authenticated;

do $do$
declare d text; o text;
begin
  d := pg_get_functiondef('public.study_track_apply(text,jsonb,text)'::regprocedure);
  o := 'v_purl text; it1 jsonb;';
  if position(o in d) = 0 then raise exception '宣言が見つかりません'; end if;
  d := replace(d, o, o || ' v_sec int;');
  o := '  if p_action = ''track'' then';
  if position(o in d) = 0 then raise exception 'track が見つかりません'; end if;
  d := replace(d, o, $x$  -- 秒で届いたら、分もそろえる(v16)
  if nullif(a->>'secs','') is not null then
    v_sec := least(86400, greatest(0, (a->>'secs')::int));
    a := a || jsonb_build_object('minutes', case when v_sec = 0 then 0 else greatest(1, round(v_sec / 60.0)::int) end);
  end if;
$x$ || o);
  o := 'if v_min is null and tr.started_at is not null then v_min := ceil(extract(epoch from now() - tr.started_at) / 60); end if;
    if v_min is not null and v_min > 0 then';
  if position(o in d) = 0 then raise exception 'stop が見つかりません'; end if;
  d := replace(d, o, 'if v_min is null and tr.started_at is not null then v_sec := greatest(1, least(86400, round(extract(epoch from now() - tr.started_at))::int)); v_min := greatest(1, round(v_sec / 60.0)::int); end if;
    if coalesce(v_min, 0) > 0 or nullif(a->>''to_n'','''') is not null then');
  o := '      v_rec := gen_random_uuid();
      insert into study_records(id, subject_id, kind, day, minutes, track_id, mode) values (v_rec, tr.subject_id, ''daily'', v_day, least(v_min, 1440), tr.id, v_mode);
      insert into study_track_logs(track_id, day, from_n, to_n, minutes, note, by_who, record_id, mode, lap, t)
      values (tr.id, v_day, v_cur, v_cur, least(v_min, 1440), nullif(left(a->>''note'',500),''''), p_by, v_rec, v_mode, v_lap, null);';
  if position(o in d) = 0 then raise exception 'stop の記録が見つかりません'; end if;
  d := replace(d, o, '      if v_min > 0 then
        v_rec := gen_random_uuid();
        insert into study_records(id, subject_id, kind, day, minutes, secs, track_id, mode) values (v_rec, tr.subject_id, ''daily'', v_day, least(v_min, 1440), v_sec, tr.id, v_mode);
      end if;
      insert into study_track_logs(track_id, day, from_n, to_n, minutes, secs, note, by_who, record_id, mode, lap, t)
      values (tr.id, v_day, coalesce(nullif(a->>''from_n'','''')::int, v_cur), coalesce(nullif(a->>''to_n'','''')::int, v_cur), nullif(least(v_min, 1440), 0), nullif(v_sec, 0), nullif(left(a->>''note'',500),''''), p_by, v_rec, v_mode, v_lap, null);');
  o := 'return jsonb_build_object(''ok'', true, ''minutes'', v_min, ''mode'', v_mode);';
  if position(o in d) = 0 then raise exception 'stop の返事が見つかりません'; end if;
  d := replace(d, o, 'return jsonb_build_object(''ok'', true, ''minutes'', v_min, ''secs'', v_sec, ''mode'', v_mode);');
  o := '    v_min := ceil(extract(epoch from now() - tr.started_at) / 60);
    if v_min > (case when v_mode = ''listen'' then 600 else 180 end) then v_min := null; v_ask := true; end if;';
  if position(o in d) = 0 then raise exception 'progress の時間が見つかりません'; end if;
  d := replace(d, o, '    v_sec := greatest(1, least(86400, round(extract(epoch from now() - tr.started_at))::int)); v_min := greatest(1, round(v_sec / 60.0)::int);
    if v_min > (case when v_mode = ''listen'' then 600 else 180 end) then v_min := null; v_sec := null; v_ask := true; end if;');
  o := '    v_rec := gen_random_uuid();
    insert into study_records(id, subject_id, kind, day, minutes, track_id, mode) values (v_rec, tr.subject_id, ''daily'', v_day, least(v_min, 1440), tr.id, v_mode);';
  if position(o in d) = 0 then raise exception 'progress の記録が見つかりません'; end if;
  d := replace(d, o, '    v_rec := gen_random_uuid();
    insert into study_records(id, subject_id, kind, day, minutes, secs, track_id, mode) values (v_rec, tr.subject_id, ''daily'', v_day, least(v_min, 1440), v_sec, tr.id, v_mode);');
  o := '  insert into study_track_logs(track_id, day, from_n, to_n, minutes, note, by_who, record_id, mode, lap, t)
  values (tr.id, v_day, v_from, v_n, (case when v_min > 0 then least(v_min,1440) end), v_note,';
  if position(o in d) = 0 then raise exception 'progress の足あとが見つかりません'; end if;
  d := replace(d, o, '  insert into study_track_logs(track_id, day, from_n, to_n, minutes, secs, note, by_who, record_id, mode, lap, t)
  values (tr.id, v_day, coalesce(nullif(a->>''from_n'','''')::int, v_from), v_n, (case when v_min > 0 then least(v_min,1440) end), nullif(v_sec, 0), v_note,');
  execute d;

  d := pg_get_functiondef('public.study_api(text,text,jsonb)'::regprocedure);
  o := '  if p_action = ''undo'' then return study_track_undo(a); end if;';
  if position(o in d) = 0 then raise exception 'undo が見つかりません'; end if;
  d := replace(d, o, o || '
  if p_action = ''fix'' then return study_fix(a); end if;');
  o := 'insert into study_records(id, subject_id, kind, day, correct, total, minutes, track_id,';
  if position(o in d) = 0 then raise exception 'record が見つかりません'; end if;
  d := replace(d, o, 'insert into study_records(id, subject_id, kind, day, correct, total, minutes, secs, track_id,');
  o := '(a->>''total'')::int, (a->>''minutes'')::int,';
  if position(o in d) = 0 then raise exception 'record の値が見つかりません'; end if;
  d := replace(d, o, '(a->>''total'')::int, coalesce((a->>''minutes'')::int, greatest(1, round((a->>''secs'')::int / 60.0)::int)), (a->>''secs'')::int,');
  o := 'minutes = excluded.minutes, mode = excluded.mode,';
  if position(o in d) = 0 then raise exception 'record の上書きが見つかりません'; end if;
  d := replace(d, o, 'minutes = excluded.minutes, secs = coalesce(excluded.secs, case when study_records.minutes = excluded.minutes then study_records.secs end), mode = excluded.mode,');
  execute d;
end $do$;
