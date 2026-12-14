-- まなび(勉強アプリの独立): 集中/ながらで「ここまで」を別々に持つ・身についた印・読書の学び時間。欄を足すだけで、前の記録は消さない
alter table study_tracks add column if not exists listen_n int;
alter table study_tracks add column if not exists listen_t int;
alter table study_tracks add column if not exists started_mode text;
alter table study_tracks add column if not exists mastered jsonb not null default '{}'::jsonb;
alter table study_track_logs add column if not exists mode text not null default 'focus';
alter table study_records add column if not exists mode text not null default 'focus';
alter table study_records add column if not exists note text;
alter table study_records add column if not exists chapter_id text;

create or replace function study_track_apply(p_action text, p_args jsonb, p_by text default 'app')
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare a jsonb := coalesce(p_args,'{}'); tr study_tracks; it jsonb; v_n int; v_url text; v_title text; v_t int;
  v_min int; v_ask boolean := false; v_day date; v_rec uuid; v_from int; v_note text; v_cnt int; v_q text; v_mode text; v_cur int;
  today date := (now() at time zone 'Asia/Tokyo')::date;
begin
  v_day := coalesce(nullif(a->>'day','')::date, today);
  if p_action = 'track' then
    if coalesce(a->>'id','') = '' or btrim(coalesce(a->>'name','')) = '' or coalesce(a->>'subject_id','') = '' then
      raise exception 'id・name・subject_id が必要です'; end if;
    if jsonb_typeof(coalesce(a->'items','[]')) <> 'array' then raise exception 'items は配列'; end if;
    select * into tr from study_tracks where id = a->>'id';
    insert into study_tracks(id, subject_id, name, kind, source_url, items, next_n, sort)
    values (a->>'id', a->>'subject_id', left(btrim(a->>'name'),80), coalesce(nullif(a->>'kind',''),'video'),
      nullif(a->>'source_url',''), coalesce(a->'items','[]'), coalesce(nullif(a->>'next_n','')::int, 1), coalesce(nullif(a->>'sort','')::int, 100))
    on conflict (id) do update set subject_id = excluded.subject_id, name = excluded.name, kind = excluded.kind,
      source_url = coalesce(excluded.source_url, study_tracks.source_url),
      items = case when jsonb_array_length(excluded.items) > 0 then excluded.items else study_tracks.items end,
      sort = excluded.sort,
      hidden = case when p_by ilike 'muse%' then study_tracks.hidden else coalesce((a->>'hidden')::boolean, false) end,
      updated_at = now();
    if tr.id is null or a ? 'next_n' then
      perform study_track_apply('progress', jsonb_build_object('id', a->>'id', 'next_n', coalesce(nullif(a->>'next_n','')::int, 1), 'mode', 'focus', 'quiet', true), p_by);
    end if;
    return jsonb_build_object('ok', true);
  end if;

  select * into tr from study_tracks where id = a->>'id';
  if tr.id is null then
    select * into tr from study_tracks where not hidden and study_fold(name) like '%' || study_fold(a->>'name') || '%' and coalesce(a->>'name','') <> '' order by updated_at desc limit 1;
  end if;
  if tr.id is null then raise exception '続きカードが見つかりません(id か name)'; end if;

  -- mode: focus=集中して見た / listen=ながら聞き。指定がなければ、測り始めたときの方、それもなければ集中
  v_mode := coalesce(nullif(a->>'mode',''), case when tr.started_at is not null then tr.started_mode end, 'focus');
  if v_mode not in ('focus','listen') then raise exception 'mode は focus か listen'; end if;

  if p_action = 'speed' then
    update study_tracks set speed = least(2, greatest(0.25, nullif(a->>'speed','')::numeric)), updated_at = now() where id = tr.id;
    return jsonb_build_object('ok', true);
  end if;

  if p_action = 'master' then
    v_n := nullif(a->>'n','')::int;
    if v_n is null then raise exception 'n が必要です'; end if;
    update study_tracks set mastered = case when coalesce((a->>'on')::boolean, true)
      then mastered || jsonb_build_object(v_n::text, v_day) else mastered - v_n::text end, updated_at = now() where id = tr.id;
    return jsonb_build_object('ok', true);
  end if;

  if p_action = 'start' then
    update study_tracks set started_at = now(), started_mode = v_mode, updated_at = now() where id = tr.id;
    if v_mode = 'listen' and tr.listen_n is not null then
      return jsonb_build_object('ok', true, 'mode', v_mode, 'n', tr.listen_n, 't', tr.listen_t);
    end if;
    return jsonb_build_object('ok', true, 'mode', v_mode, 'url', tr.next_url, 't', tr.next_t);
  end if;

  if p_action = 'stop' then
    v_min := nullif(a->>'minutes','')::int;
    if v_min is null and tr.started_at is not null then v_min := ceil(extract(epoch from now() - tr.started_at) / 60); end if;
    if v_min is not null and v_min > 0 then
      v_cur := case when v_mode = 'listen' then coalesce(tr.listen_n, tr.next_n) else tr.next_n end;
      v_rec := gen_random_uuid();
      insert into study_records(id, subject_id, kind, day, minutes, track_id, mode) values (v_rec, tr.subject_id, 'daily', v_day, least(v_min, 1440), tr.id, v_mode);
      insert into study_track_logs(track_id, day, from_n, to_n, minutes, note, by_who, record_id, mode)
      values (tr.id, v_day, v_cur, v_cur, least(v_min, 1440), nullif(left(a->>'note',500),''), p_by, v_rec, v_mode);
    end if;
    update study_tracks set started_at = null, started_mode = null, updated_at = now() where id = tr.id;
    return jsonb_build_object('ok', true, 'minutes', v_min, 'mode', v_mode);
  end if;

  if p_action = 'minutes' then
    v_min := nullif(a->>'minutes','')::int;
    if v_min is null or v_min <= 0 or v_min > 1440 then raise exception 'minutes は 1〜1440'; end if;
    select day, mode into v_day, v_mode from study_track_logs where id = (a->>'log_id')::uuid and track_id = tr.id and minutes is null;
    if v_day is null then raise exception 'その記録はもう時間が入っています'; end if;
    v_rec := gen_random_uuid();
    insert into study_records(id, subject_id, kind, day, minutes, track_id, mode) values (v_rec, tr.subject_id, 'daily', v_day, v_min, tr.id, v_mode);
    update study_track_logs set minutes = v_min, record_id = v_rec where id = (a->>'log_id')::uuid;
    return jsonb_build_object('ok', true);
  end if;

  if p_action <> 'progress' then raise exception 'unknown action %', p_action; end if;

  -- どこへ進むか: next_n(番号)> next_title(題で再生リストから探す)> next_url だけ
  v_cur := case when v_mode = 'listen' then coalesce(tr.listen_n, tr.next_n) else tr.next_n end;
  v_cnt := jsonb_array_length(tr.items);
  v_n := nullif(a->>'next_n','')::int;
  if v_n is null and coalesce(a->>'next_title','') <> '' and v_cnt > 0 then
    v_q := study_fold(a->>'next_title');
    select (x->>'n')::int into v_n from jsonb_array_elements(tr.items) x where study_fold(x->>'title') = v_q limit 1;
    if v_n is null then
      select (x->>'n')::int into v_n from jsonb_array_elements(tr.items) x
       where length(v_q) >= 4 and (study_fold(x->>'title') like '%' || v_q || '%' or v_q like '%' || study_fold(x->>'title') || '%')
       order by abs(length(study_fold(x->>'title')) - length(v_q)) limit 1;
    end if;
  end if;
  if v_n is null and coalesce(a->>'next_url','') <> '' and v_cnt > 0 then
    select (x->>'n')::int into v_n from jsonb_array_elements(tr.items) x
     where x->>'url' <> '' and position(substring(x->>'url' from 'v=([A-Za-z0-9_-]{11})') in a->>'next_url') > 0 limit 1;
  end if;
  if v_n is null and coalesce(a->>'next_title','') = '' and coalesce(a->>'next_url','') = '' and nullif(a->>'next_page','') is null then
    raise exception '次の場所(next_n・next_title・next_url・next_page のどれか)が必要です。題で見つからないときは load の items から番号を選んでください';
  end if;
  if v_n is null and coalesce(a->>'next_title','') <> '' and v_cnt > 0 and nullif(a->>'next_url','') is null then
    raise exception '「%」を再生リストの中で見つけられませんでした。load の items から番号(next_n)を選んで送ってください', a->>'next_title';
  end if;
  if v_mode = 'listen' and v_cnt = 0 then raise exception 'ながらは動画の再生リストがあるカードだけです'; end if;

  if v_n is not null then
    select x into it from jsonb_array_elements(tr.items) x where (x->>'n')::int = v_n limit 1;
    v_title := coalesce(it->>'title', nullif(a->>'next_title',''), case when v_cnt > 0 and v_n > v_cnt then '全部終わりました' end);
    v_url := coalesce(nullif(a->>'next_url',''), it->>'url', case when v_n > v_cnt then tr.source_url end);
  else
    v_title := coalesce(nullif(a->>'next_title',''), case when a ? 'next_page' then 'p.' || (a->>'next_page') end);
    v_url := coalesce(nullif(a->>'next_url',''), tr.next_url, tr.source_url);
    v_n := nullif(a->>'next_page','')::int;
  end if;
  v_t := nullif(a->>'t','')::int;
  v_from := v_cur;

  if coalesce((a->>'quiet')::boolean, false) then
    if v_mode = 'listen' then update study_tracks set listen_n = v_n, listen_t = v_t, updated_at = now() where id = tr.id;
    else update study_tracks set next_n = v_n, next_title = v_title, next_url = v_url, next_t = v_t, updated_at = now() where id = tr.id; end if;
    return jsonb_build_object('ok', true);
  end if;

  if v_n is not null and v_n = v_cur and tr.started_at is null and nullif(a->>'minutes','') is null then
    if v_t is not null then
      if v_mode = 'listen' then update study_tracks set listen_n = v_n, listen_t = v_t, updated_at = now() where id = tr.id;
      else update study_tracks set next_t = v_t, updated_at = now() where id = tr.id; end if;
    end if;
    return jsonb_build_object('ok', true, 'same', true, 'mode', v_mode, 'track', tr.name, 'next_n', v_n, 'next_title', v_title, 'total', v_cnt,
      'note', 'もうこの場所まで記録されています');
  end if;

  -- 時間: 指定があればそれ。測っていたら押してから今まで(長すぎたら分からない扱いで、あとで聞く)
  v_min := nullif(a->>'minutes','')::int;
  if v_min is null and tr.started_at is not null and coalesce(tr.started_mode,'focus') = v_mode then
    v_min := ceil(extract(epoch from now() - tr.started_at) / 60);
    if v_min > (case when v_mode = 'listen' then 600 else 180 end) then v_min := null; v_ask := true; end if;
  elsif v_min is null and v_mode = 'focus' then v_ask := true;
  end if;
  if v_min is not null and v_min > 0 then
    v_rec := gen_random_uuid();
    insert into study_records(id, subject_id, kind, day, minutes, track_id, mode) values (v_rec, tr.subject_id, 'daily', v_day, least(v_min, 1440), tr.id, v_mode);
  end if;
  v_note := nullif(left(btrim(coalesce(a->>'note','')),500),'');
  insert into study_track_logs(track_id, day, from_n, to_n, minutes, note, by_who, record_id, mode)
  values (tr.id, v_day, v_from, v_n, case when v_min > 0 then least(v_min,1440) end, v_note, p_by, v_rec, v_mode);

  if v_mode = 'listen' then
    -- ながら聞きは「聞いた場所」だけ動かす。章の印も集中の位置も変えない
    update study_tracks set listen_n = v_n, listen_t = v_t, started_at = null, started_mode = null, updated_at = now() where id = tr.id;
  else
    update study_tracks set next_n = v_n, next_title = v_title, next_url = v_url, next_t = v_t, started_at = null, started_mode = null, updated_at = now() where id = tr.id;
    if v_n is not null and v_cnt > 0 then
      insert into study_marks(subject_id, chapter_id, read_on)
      select tr.subject_id, c.chapter_id, v_day from (
        select x->>'chapter_id' chapter_id, max((x->>'n')::int) last_n from jsonb_array_elements(tr.items) x
         where coalesce(x->>'chapter_id','') <> '' group by 1) c
       where c.last_n < v_n
      on conflict (subject_id, chapter_id) do update set read_on = coalesce(study_marks.read_on, excluded.read_on), updated_at = now();
    end if;
  end if;

  return jsonb_build_object('ok', true, 'mode', v_mode, 'track', tr.name, 'from_n', v_from, 'next_n', v_n, 'next_title', v_title,
    'next_url', v_url, 'minutes', v_min, 'ask_minutes', v_ask, 'total', v_cnt);
end $$;
revoke all on function study_track_apply(text, jsonb, text) from public, anon, authenticated;

-- 読む。読書記録(reading_log_records)は読むだけ: 本ごと・日ごとの読んだ分数を集める(表紙の絵は別に取る)
create or replace function study_load() returns jsonb language sql stable security definer set search_path to 'public' as $$
  select jsonb_build_object(
    'subjects', coalesce((select jsonb_agg(to_jsonb(s) order by s.sort, s.name) from study_subjects s where not s.hidden), '[]'),
    'marks', coalesce((select jsonb_agg(to_jsonb(m)) from study_marks m), '[]'),
    'records', coalesce((select jsonb_agg(to_jsonb(r) order by r.day, r.updated_at) from study_records r where not r.deleted), '[]'),
    'tracks', coalesce((select jsonb_agg(to_jsonb(t) order by t.sort, t.updated_at) from study_tracks t where not t.hidden), '[]'),
    'logs', coalesce((select jsonb_agg(to_jsonb(l) order by l.created_at desc) from (
      select * from study_track_logs where created_at > now() - interval '120 days' order by created_at desc limit 300) l), '[]'),
    'books', coalesce((select jsonb_agg(b) from (
      select r.id, r.data->>'title' title, r.data->>'author' author, r.data->>'majorCategory' maj,
             coalesce(r.data->'minorCategories', '[]'::jsonb) minor, r.data->>'format' format, r.data->>'status' status,
             coalesce(r.data->>'cover','') <> '' has_cover,
             (select jsonb_object_agg(q.d, q.m) from (
                select to_char(to_timestamp((x->>'start')::numeric / 1000) at time zone 'Asia/Tokyo', 'YYYY-MM-DD') d,
                       round(sum(coalesce((x->>'elapsed')::numeric, 0)) / 60000.0, 1) m
                  from jsonb_array_elements(r.data->'plus'->'sessions') x where x ? 'start'
                 group by 1 having sum(coalesce((x->>'elapsed')::numeric, 0)) >= 30000) q) days
        from reading_log_records r
       where not r.deleted and jsonb_typeof(r.data->'plus'->'sessions') = 'array') b where b.days is not null), '[]'),
    'prefs', coalesce((select jsonb_object_agg(key, value) from hub_prefs where key in ('study_books','study_goal')), '{}'))
$$;
revoke all on function study_load() from public, anon, authenticated;

create or replace function study_muse(p_action text, p_args jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path to 'public' as $$
declare d jsonb;
begin
  if p_action = 'load' then
    d := study_load() - 'books' - 'prefs';
    if not coalesce((p_args->>'full')::boolean, false) then
      d := jsonb_set(d, '{tracks}', coalesce((select jsonb_agg(to_jsonb(t) - 'items' || jsonb_build_object('items_total', jsonb_array_length(t.items),
        'items_near', (select coalesce(jsonb_agg(x order by (x->>'n')::int), '[]') from jsonb_array_elements(t.items) x
           where (x->>'n')::int between coalesce(t.next_n,1) - 2 and coalesce(t.next_n,1) + 3
              or (t.listen_n is not null and (x->>'n')::int between t.listen_n - 2 and t.listen_n + 3))))
        from study_tracks t where not t.hidden), '[]'));
      d := d - 'records' - 'marks';
    end if;
    return d;
  end if;
  if p_action not in ('progress','start','stop','minutes','track','speed','master') then raise exception 'study で使える action: load / progress / start / stop / minutes / track / master'; end if;
  return study_track_apply(p_action, p_args, 'muse');
end $$;
revoke all on function study_muse(text, jsonb) from public, anon, authenticated;
grant execute on function study_muse(text, jsonb) to service_role;

create or replace function study_api(p_key text, p_action text, p_args jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions' as $$
declare v_label text; a jsonb := coalesce(p_args,'{}'); v_id text; v_day date;
  today date := (now() at time zone 'Asia/Tokyo')::date;
begin
  select label into v_label from jibun_access where token_hash = encode(extensions.digest(coalesce(p_key,''), 'sha256'), 'hex');
  if v_label is null then raise exception 'bad key'; end if;
  if p_action = 'load' then return study_load(); end if;
  -- 本の表紙(学びに数える本だけ、端末が覚えていないものを取りに来る)
  if p_action = 'covers' then
    return coalesce((select jsonb_object_agg(r.id, r.data->>'cover') from reading_log_records r
      where r.id in (select jsonb_array_elements_text(coalesce(a->'ids','[]'))) and coalesce(r.data->>'cover','') <> ''), '{}');
  end if;
  if v_label ilike 'muse%' then raise exception 'Muse はこの操作を使えません'; end if;
  if p_action in ('track','start','stop','progress','minutes','speed','master') then
    return study_track_apply(p_action, a, 'app');
  end if;
  v_day := coalesce(nullif(a->>'day','')::date, today);
  if p_action = 'mark' then
    if coalesce(a->>'step','') not in ('read','solved') then raise exception 'step は read か solved'; end if;
    insert into study_marks(subject_id, chapter_id) values (a->>'subject_id', a->>'chapter_id') on conflict do nothing;
    update study_marks set
      read_on = case when a->>'step' = 'read' then case when coalesce((a->>'on')::boolean, true) then coalesce(read_on, v_day) end else read_on end,
      solved_on = case when a->>'step' = 'solved' then case when coalesce((a->>'on')::boolean, true) then coalesce(solved_on, v_day) end else solved_on end,
      updated_at = now()
     where subject_id = a->>'subject_id' and chapter_id = a->>'chapter_id';
  elsif p_action = 'record' then
    insert into study_records(id, subject_id, kind, day, correct, total, minutes, track_id, mode, note, chapter_id)
    values ((a->>'id')::uuid, a->>'subject_id', a->>'kind', v_day, (a->>'correct')::int, (a->>'total')::int, (a->>'minutes')::int,
      nullif(a->>'track_id',''), coalesce(nullif(a->>'mode',''),'focus'), nullif(left(a->>'note',300),''), nullif(a->>'chapter_id',''))
    on conflict (id) do update set subject_id = excluded.subject_id, day = excluded.day, correct = excluded.correct, total = excluded.total,
      minutes = excluded.minutes, mode = excluded.mode, note = excluded.note, chapter_id = excluded.chapter_id,
      deleted = coalesce((a->>'deleted')::boolean, false), updated_at = now();
  elsif p_action = 'subject' then
    v_id := nullif(a->>'id','');
    if v_id is null or btrim(coalesce(a->>'name','')) = '' then raise exception 'id と name が必要です'; end if;
    insert into study_subjects(id, name, kind, tag, start_date, exam_date, material, chapters, sort)
    values (v_id, left(btrim(a->>'name'),60), coalesce(nullif(a->>'kind',''),'chapters'), nullif(a->>'tag',''),
      nullif(a->>'start_date','')::date, nullif(a->>'exam_date','')::date, nullif(left(a->>'material',300),''),
      coalesce(a->'chapters','[]'), coalesce((a->>'sort')::int, 100))
    on conflict (id) do update set name = excluded.name, tag = excluded.tag, start_date = excluded.start_date,
      exam_date = excluded.exam_date, material = excluded.material, chapters = excluded.chapters,
      hidden = coalesce((a->>'hidden')::boolean, false), updated_at = now();
  elsif p_action = 'pref' then
    -- study_books: {本のid: 学びに数えるか} / study_goal: {day: 分, week: 分}
    if coalesce(a->>'key','') not in ('study_books','study_goal') then raise exception 'key は study_books か study_goal'; end if;
    insert into hub_prefs(key, value, updated_at) values (a->>'key', coalesce(a->'value','{}'), now())
    on conflict (key) do update set value = excluded.value, updated_at = now();
  else
    raise exception 'unknown action %', p_action;
  end if;
  return jsonb_build_object('ok', true);
end $$;
grant execute on function study_api(text, text, jsonb) to anon, authenticated;

-- 12/14 の「バイトで聞いた分」を、集中の位置から ながら の位置へ移す
update study_tracks t set listen_n = 88, listen_t = 590, next_n = 68, next_t = null,
  next_title = (select x->>'title' from jsonb_array_elements(t.items) x where (x->>'n')::int = 68),
  next_url = (select x->>'url' from jsonb_array_elements(t.items) x where (x->>'n')::int = 68), updated_at = now()
 where t.id = 'fp2-honda' and t.next_n = 88 and t.next_t = 590;
update study_track_logs set mode = 'listen' where track_id = 'fp2-honda' and to_n = 88 and from_n = 68 and note like 'バイト中の音声ながら%';
delete from study_marks where subject_id = 'fp2' and chapter_id = 'c4' and read_on = '2026-12-14' and solved_on is null
  and exists (select 1 from study_tracks where id = 'fp2-honda' and next_n = 68);
