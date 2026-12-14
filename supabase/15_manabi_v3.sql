-- まなび v3: 計測の一時停止 / 予定から「今日できそうな時間」 / 目標日と ToDo の期限をそろえる / 金のフレーズのカード・簿記2級(積んでおく)
-- 欄と関数を足すだけ。前の記録は消さない。何度流してもよい

-- 1) 一時停止: 再開のときに開始時刻を後ろへずらすので、時間の計算はそのまま使える
alter table study_tracks add column if not exists paused_at timestamptz;

do $$ declare d text; begin
  d := pg_get_functiondef('study_track_apply(text,jsonb,text)'::regprocedure);
  if position('paused_at' in d) = 0 then
    d := replace(d, 'set started_at = now(), started_mode = v_mode,', 'set started_at = now(), paused_at = null, started_mode = v_mode,');
    d := replace(d, E'  if p_action = ''speed'' then', E'  -- 一時停止中に記録したときは、止めていた分を時間に入れない\n  if p_action in (''stop'',''progress'') and tr.paused_at is not null then\n    update study_tracks set started_at = started_at + (now() - paused_at), paused_at = null where id = tr.id returning * into tr;\n  end if;\n\n  if p_action = ''speed'' then');
    if position('止めていた分' in d) = 0 or position('paused_at = null, started_mode' in d) = 0 then raise exception 'study_track_apply を書き換えられませんでした'; end if;
    execute d;
  end if;

  d := pg_get_functiondef('study_api(text,text,jsonb)'::regprocedure);
  if position('''pause''' in d) = 0 then
    d := replace(d, E'  if p_action in (''track'',', E'  if p_action = ''pause'' then\n    update study_tracks set paused_at = now(), updated_at = now() where id = a->>''id'' and started_at is not null and paused_at is null;\n    return jsonb_build_object(''ok'', true);\n  elsif p_action = ''resume'' then\n    update study_tracks set started_at = started_at + (now() - paused_at), paused_at = null, updated_at = now() where id = a->>''id'' and paused_at is not null;\n    return jsonb_build_object(''ok'', true);\n  end if;\n  if p_action in (''track'',');
    if position('''pause''' in d) = 0 then raise exception 'study_api を書き換えられませんでした'; end if;
    execute d;
  end if;

  -- 読み込みに、予定の時間帯(study_busy)と今日が期限の ToDo の数を足す
  d := pg_get_functiondef('study_load()'::regprocedure);
  if position('study_busy' in d) = 0 then
    d := replace(d, $q$key in ('study_books','study_goal')), '{}'))$q$, $q$key in ('study_books','study_goal','study_busy')), '{}'),
    'todo_due', (select count(*) from todo_tasks where status in ('未着手','依頼中') and list_name = 'To Doリスト' and due_date = (now() at time zone 'Asia/Tokyo')::date))$q$);
    if position('todo_due' in d) = 0 then raise exception 'study_load を書き換えられませんでした'; end if;
    execute d;
  end if;
end $$;

-- 2) 予定の時間帯を受け取る口(Google 側の小さなプログラムが1時間ごとに呼ぶ。件名は受け取らない)
create table if not exists study_cal_secret (token_hash text primary key);
alter table study_cal_secret enable row level security;

create or replace function study_busy_push(p_token text, p_days jsonb)
returns jsonb language plpgsql security definer set search_path to 'public', 'extensions' as $$
begin
  if not exists (select 1 from study_cal_secret where token_hash = encode(extensions.digest(coalesce(p_token,''), 'sha256'), 'hex')) then
    raise exception 'bad token'; end if;
  if jsonb_typeof(p_days) <> 'object' or length(p_days::text) > 20000 then raise exception 'days の形がちがいます'; end if;
  insert into hub_prefs(key, value, updated_at) values ('study_busy', jsonb_build_object('at', now(), 'days', p_days), now())
  on conflict (key) do update set value = excluded.value, updated_at = now();
  return jsonb_build_object('ok', true);
end $$;
grant execute on function study_busy_push(text, jsonb) to anon;

-- 3) 目標日(study_subjects.exam_date)と ToDo「…合格する」の期限を、どちらを直してもそろえる
create or replace function study_exam_from_todo() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if pg_trigger_depth() > 1 or new.due_date is null or new.status not in ('未着手','依頼中') then return new; end if;
  update study_subjects set exam_date = new.due_date, updated_at = now()
   where not hidden and position(name in new.title) > 0 and position('合格' in new.title) > 0 and exam_date is distinct from new.due_date;
  return new;
end $$;
drop trigger if exists study_exam_from_todo_trg on todo_tasks;
create trigger study_exam_from_todo_trg after insert or update of due_date on todo_tasks for each row execute function study_exam_from_todo();

create or replace function study_exam_to_todo() returns trigger language plpgsql security definer set search_path to 'public' as $$
begin
  if pg_trigger_depth() > 1 or new.exam_date is null or new.exam_date is not distinct from old.exam_date then return new; end if;
  update todo_tasks set due_date = new.exam_date, updated_at = now()
   where status in ('未着手','依頼中') and list_name = 'To Doリスト' and position(new.name in title) > 0 and position('合格' in title) > 0
     and due_date is distinct from new.exam_date;
  return new;
end $$;
drop trigger if exists study_exam_to_todo_trg on study_subjects;
create trigger study_exam_to_todo_trg after update of exam_date on study_subjects for each row execute function study_exam_to_todo();

-- 4) 英語の専用表示のもと(金のフレーズの続きカード)と、まだ始めない簿記2級
insert into study_tracks(id, subject_id, name, kind, items, next_n, sort)
values ('toeic-kinfure', 'toeic', '金のフレーズ', 'book', '[]', 1, 10) on conflict (id) do nothing;
insert into study_subjects(id, name, kind, tag, material, sort, chapters)
values ('boki2', '簿記2級', 'chapters', '次の候補', null, 50, '[]') on conflict (id) do nothing;
