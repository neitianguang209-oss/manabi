-- v19(2026-12-23) 動画の分類(文法・スピーキングなど)・登録の受け口・くり返した回数
--  study_tracks.topic … 分類の名前(なくてよい)
--  study_track_logs.reps … 同じ範囲を何回見たか。from_n = to_n の行は「その1本を reps 回くり返した」だけの記録(場所は動かさない)
--  study_yt_meta … 再生リスト・動画の題と長さの控え(study-playlist が書く。取り直せるので週次の控えには入れない)
alter table study_tracks add column if not exists topic text;
alter table study_track_logs add column if not exists reps int;
create table if not exists study_yt_meta (id text primary key, title text, d int, updated_at timestamptz not null default now());
alter table study_yt_meta enable row level security;
revoke all on study_yt_meta from anon, authenticated;

-- 動画ごとの「何回見たか」。記録から数えるので、記録を直す・消す・取り消すと回数も合う
create or replace function study_plays(p_id text, p_cnt int) returns jsonb
language sql stable security definer set search_path to 'public' as $f$
  select coalesce(jsonb_object_agg(n, c), '{}') from (
    select g n, sum(greatest(1, coalesce(l.reps, 1))) c
      from study_track_logs l
      cross join lateral generate_series(l.from_n, case when l.to_n > l.from_n then l.to_n - 1 else l.to_n end) g
     where p_cnt > 0 and l.track_id = p_id and g between 1 and p_cnt
       and (l.to_n > l.from_n or (l.to_n = l.from_n and l.reps is not null))
       and not exists (select 1 from study_records r where r.id = l.record_id and r.deleted)
     group by g) q
$f$;

-- 分類名をそろえる(「スピーキング」と「スピーキング 」を別にしない)
create or replace function study_topic_of(p_sub text, p_topic text) returns text
language sql stable security definer set search_path to 'public' as $f$
  select coalesce((select t.topic from study_tracks t where t.subject_id = p_sub and not t.hidden and study_fold(t.topic) = study_fold(p_topic) and study_fold(p_topic) <> '' limit 1),
                  nullif(left(btrim(coalesce(p_topic, '')), 20), ''))
$f$;

create or replace function study_subject_of(p text) returns text
language plpgsql stable security definer set search_path to 'public' as $f$
declare v text; q text := study_fold(p);
begin
  select id into v from study_subjects where not hidden and (id = p or (q <> '' and study_fold(name) = q)) limit 1;
  if v is null and q <> '' then select id into v from study_subjects where not hidden and (study_fold(name) like '%' || q || '%' or q like '%' || study_fold(name) || '%') order by sort limit 1; end if;
  if v is null and (q like '%英語%' or q = 'english') then select id into v from study_subjects where not hidden and name ~* '(英|TOEIC|TOEFL|IELTS)' order by sort limit 1; end if;
  if v is null then raise exception '科目「%」が見つかりません。使える科目: %', coalesce(p, ''), (select string_agg(name || '(' || id || ')', '、' order by sort) from study_subjects where not hidden); end if;
  return v;
end $f$;

-- 動画の登録。再生リストは1つ=1枚のカード、単体の動画は「分類ごとの1枚」に足していく
-- a = {subject_id か subject, topic, items:[{title,url,d}], name(再生リスト1つのときのカード名)}
create or replace function study_video_add(a jsonb, p_by text default 'app') returns jsonb
language plpgsql security definer set search_path to 'public' as $f$
declare v_sub text; v_topic text; v_name text; v_lists text[]; lid text; tr study_tracks; m study_yt_meta; x jsonb; v_vid text; v_items jsonb; v_id text;
  v_add jsonb := '[]'; v_cnt int; v_all int; v_dup int := 0; v_out jsonb := '[]'; it1 jsonb;
begin
  v_sub := study_subject_of(coalesce(nullif(a->>'subject_id',''), a->>'subject'));
  v_topic := study_topic_of(v_sub, a->>'topic');
  if jsonb_typeof(coalesce(a->'items','[]')) <> 'array' or jsonb_array_length(coalesce(a->'items','[]')) = 0 then raise exception '動画がありません'; end if;
  if p_by ilike 'muse%' and v_topic is null then raise exception 'topic(分類)が必要です。例: 文法・スピーキング・リスニング'; end if;

  select array_agg(l order by o) into v_lists from (
    select substring(e.x->>'url' from '[?&]list=([A-Za-z0-9_-]+)') l, min(e.o) o from jsonb_array_elements(a->'items') with ordinality e(x, o) group by 1) q where l is not null;

  foreach lid in array coalesce(v_lists, '{}') loop
    select * into tr from study_tracks t where not t.hidden and position('list=' || lid in coalesce(t.source_url,'') || ' ' || t.items::text) > 0 order by (t.subject_id = v_sub) desc limit 1;
    if tr.id is not null then
      if v_topic is not null then update study_tracks set topic = v_topic, updated_at = now() where id = tr.id; end if;
      v_out := v_out || jsonb_build_array(jsonb_build_object('id', tr.id, 'name', tr.name, 'topic', coalesce(v_topic, tr.topic), 'added', 0, 'total', jsonb_array_length(tr.items), 'already', true, 'subject_id', tr.subject_id));
      continue;
    end if;
    select jsonb_agg(jsonb_build_object('n', q.n, 'title', q.x->>'title', 'url', q.x->>'url', 'chapter_id', '') || case when q.d > 0 then jsonb_build_object('d', q.d) else '{}' end order by q.n) into v_items from (
      select row_number() over (order by e.o) n, e.x, coalesce(nullif(e.x->>'d','')::int, y.d, 0) d
        from jsonb_array_elements(a->'items') with ordinality e(x, o)
        left join study_yt_meta y on y.id = substring(e.x->>'url' from '[?&]v=([A-Za-z0-9_-]{11})')
       where substring(e.x->>'url' from '[?&]list=([A-Za-z0-9_-]+)') = lid) q;
    m := null; select * into m from study_yt_meta where id = lid;
    v_name := left(coalesce(case when array_length(v_lists, 1) = 1 then nullif(btrim(coalesce(a->>'name','')), '') end, nullif(m.title,''), 'YouTube の再生リスト'), 80);
    v_id := 'l' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
    perform study_track_apply('track', jsonb_build_object('id', v_id, 'subject_id', v_sub, 'name', v_name, 'kind', 'video', 'items', v_items, 'topic', v_topic, 'source_url', 'https://www.youtube.com/playlist?list=' || lid), p_by);
    v_out := v_out || jsonb_build_array(jsonb_build_object('id', v_id, 'name', v_name, 'topic', v_topic, 'added', jsonb_array_length(v_items), 'total', jsonb_array_length(v_items), 'new', true, 'subject_id', v_sub));
  end loop;

  -- 単体の動画
  for x in select e.x from jsonb_array_elements(a->'items') with ordinality e(x, o) where substring(e.x->>'url' from '[?&]list=([A-Za-z0-9_-]+)') is null order by e.o loop
    v_vid := substring(x->>'url' from '(?:[?&]v=|youtu\.be/|/shorts/|/live/|/embed/)([A-Za-z0-9_-]{11})');
    if v_vid is null then raise exception 'YouTube の動画の URL ではありません: %', x->>'url'; end if;
    select * into tr from study_tracks t where not t.hidden and t.subject_id = v_sub and t.kind = 'video' and position(v_vid in t.items::text) > 0 limit 1;
    if tr.id is not null or position(v_vid in v_add::text) > 0 then
      v_dup := v_dup + 1;
      if tr.id is not null then v_out := v_out || jsonb_build_array(jsonb_build_object('id', tr.id, 'name', tr.name, 'topic', tr.topic, 'added', 0, 'already', true, 'title', x->>'title', 'subject_id', tr.subject_id)); end if;
      continue;
    end if;
    m := null; select * into m from study_yt_meta where id = v_vid;
    v_add := v_add || jsonb_build_array(jsonb_build_object('title', x->>'title', 'url', 'https://www.youtube.com/watch?v=' || v_vid, 'chapter_id', '') || case when coalesce(nullif(x->>'d','')::int, m.d, 0) > 0 then jsonb_build_object('d', coalesce(nullif(x->>'d','')::int, m.d)) else '{}' end);
  end loop;
  v_cnt := jsonb_array_length(v_add);
  if v_cnt > 0 then
    tr := null;
    select * into tr from study_tracks t where not t.hidden and t.id like 'v-%' and t.subject_id = v_sub and coalesce(t.topic,'') = coalesce(v_topic,'') limit 1 for update;
    v_all := case when tr.id is null then 0 else jsonb_array_length(tr.items) end;
    select jsonb_agg(e.x || jsonb_build_object('n', v_all + e.o) order by e.o) into v_items from jsonb_array_elements(v_add) with ordinality e(x, o);
    if tr.id is null then
      v_id := 'v-' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
      v_name := coalesce(v_topic, (select name from study_subjects where id = v_sub)) || 'の動画';
      perform study_track_apply('track', jsonb_build_object('id', v_id, 'subject_id', v_sub, 'name', v_name, 'kind', 'video', 'items', v_items, 'topic', v_topic), p_by);
    else
      v_id := tr.id; v_name := tr.name;
      update study_tracks set items = items || v_items, updated_at = now() where id = tr.id;
      it1 := v_items->0;
      -- 全部見終わって次の周の頭にいるときに足したら、次は足した動画から(まだ見終わっていない周にもどす)
      if tr.lap > 1 and tr.next_n = 1 and tr.next_t is null and tr.started_at is null
         and not exists (select 1 from study_track_logs l where l.track_id = tr.id and l.mode = 'focus' and coalesce(l.lap,1) = tr.lap and l.reps is null) then
        update study_tracks set lap = tr.lap - 1, laps = study_laps_drop(laps, tr.lap - 1, 'focus'), next_n = v_all + 1, next_title = it1->>'title', next_url = it1->>'url' where id = tr.id;
      elsif tr.next_n > v_all then
        update study_tracks set next_title = it1->>'title', next_url = it1->>'url' where id = tr.id;
      end if;
      if coalesce(tr.listen_lap, 1) > 1 and tr.listen_n = 1 and tr.listen_t is null and tr.started_at is null
         and not exists (select 1 from study_track_logs l where l.track_id = tr.id and l.mode = 'listen' and coalesce(l.lap,1) = tr.listen_lap and l.reps is null) then
        update study_tracks set listen_lap = tr.listen_lap - 1, laps = study_laps_drop(laps, tr.listen_lap - 1, 'listen'), listen_n = v_all + 1 where id = tr.id;
      end if;
    end if;
    v_out := v_out || jsonb_build_array(jsonb_build_object('id', v_id, 'name', v_name, 'topic', v_topic, 'added', v_cnt, 'total', v_all + v_cnt, 'new', tr.id is null, 'subject_id', v_sub));
  end if;
  return jsonb_build_object('ok', true, 'cards', v_out, 'added', (select coalesce(sum((c->>'added')::int), 0) from jsonb_array_elements(v_out) c), 'already', v_dup);
end $f$;

-- 単体の動画を、別の分類へ移す・外す(まだ記録のない動画だけ。番号がずれて記録が狂わないように)
create or replace function study_item_move(a jsonb) returns jsonb
language plpgsql security definer set search_path to 'public' as $f$
declare tr study_tracks; it jsonb; v_n int := (a->>'n')::int; v_items jsonb; v_nx jsonb;
begin
  select * into tr from study_tracks where id = a->>'id' and not hidden for update;
  if tr.id is null or tr.id not like 'v-%' then raise exception 'この動画は再生リストの一部なので、分類は教材ごとに変えてください'; end if;
  select x into it from jsonb_array_elements(tr.items) x where (x->>'n')::int = v_n;
  if it is null then raise exception 'その動画が見つかりません。読み込み直してください'; end if;
  if tr.started_at is not null then raise exception 'いま測っている教材です。終わってから変えてください'; end if;
  if v_n < tr.next_n or (v_n = tr.next_n and tr.next_t is not null) or v_n < coalesce(tr.listen_n, 1) or (v_n = tr.listen_n and tr.listen_t is not null)
     or exists (select 1 from study_track_logs l where l.track_id = tr.id and (l.to_n > v_n or l.from_n >= v_n or (l.from_n = l.to_n and l.to_n >= v_n)))
     or exists (select 1 from jsonb_object_keys(tr.mastered) k where k::int >= v_n) then
    raise exception 'もう見た記録があるので、この動画だけは動かせません';
  end if;
  select coalesce(jsonb_agg(x || jsonb_build_object('n', r) order by r), '[]') into v_items
    from (select x, row_number() over (order by (x->>'n')::int) r from jsonb_array_elements(tr.items) x where (x->>'n')::int <> v_n) q;
  select x into v_nx from jsonb_array_elements(v_items) x where (x->>'n')::int = tr.next_n;
  update study_tracks set items = v_items, hidden = jsonb_array_length(v_items) = 0,
    next_title = coalesce(v_nx->>'title', '全部終わりました'), next_url = coalesce(v_nx->>'url', next_url), updated_at = now() where id = tr.id;
  if coalesce((a->>'remove')::boolean, false) then return jsonb_build_object('ok', true, 'removed', true); end if;
  return study_video_add(jsonb_build_object('subject_id', tr.subject_id, 'topic', a->>'topic', 'items', jsonb_build_array(it - 'n')), 'app');
end $f$;

-- アプリの中で1本をくり返した回数。場所も時間も動かさない
create or replace function study_replay(a jsonb) returns jsonb
language plpgsql security definer set search_path to 'public' as $f$
declare tr study_tracks; v_n int := (a->>'n')::int; v_mode text := coalesce(nullif(a->>'mode',''), 'focus');
begin
  select * into tr from study_tracks where id = a->>'id';
  if tr.id is null or v_n is null or v_n < 1 or v_n > jsonb_array_length(tr.items) then raise exception 'その動画が見つかりません'; end if;
  if v_mode not in ('focus','listen') then raise exception 'mode は focus か listen'; end if;
  insert into study_track_logs(track_id, day, from_n, to_n, by_who, mode, lap, reps)
  values (tr.id, coalesce(nullif(a->>'day','')::date, (now() at time zone 'Asia/Tokyo')::date), v_n, v_n, 'app', v_mode,
    case when v_mode = 'listen' then coalesce(tr.listen_lap, case when tr.listen_n is null then tr.lap else 1 end) else tr.lap end, least(99, greatest(1, coalesce((a->>'reps')::int, 1))));
  return jsonb_build_object('ok', true);
end $f$;

revoke all on function study_plays(text,int), study_topic_of(text,text), study_subject_of(text), study_video_add(jsonb,text), study_item_move(jsonb), study_replay(jsonb) from public, anon, authenticated;
grant execute on function study_plays(text,int), study_topic_of(text,text), study_subject_of(text), study_video_add(jsonb,text), study_item_move(jsonb), study_replay(jsonb) to service_role;

-- 今ある関数に差し込む(1か所ずつ。見つからなければ全部やめる)
do $do$
declare r record; d text; e text;
begin
  for r in select * from (values
    ('study_track_apply(text,jsonb,text)', $a$    if tr.id is null or a ? 'next_n' then$a$,
      $b$    if a ? 'topic' then update study_tracks set topic = study_topic_of(a->>'subject_id', a->>'topic') where id = a->>'id'; end if;
    if tr.id is null or a ? 'next_n' then$b$),
    ('study_track_apply(text,jsonb,text)', $a$v_rec, v_mode, v_lap, (case when v_wrap then null else v_t end));$a$,
      $b$v_rec, v_mode, v_lap, (case when v_wrap then null else v_t end)) returning id into v_rec;
  if coalesce(nullif(a->>'reps','')::int, 1) > 1 then update study_track_logs set reps = least(99, (a->>'reps')::int) where id = v_rec; end if;$b$),
    ('study_api(text,text,jsonb)', $a$  if p_action = 'fix' then return study_fix(a); end if;$a$,
      $b$  if p_action = 'fix' then return study_fix(a); end if;
  if p_action = 'add' then return study_video_add(a, 'app'); end if;
  if p_action = 'moveitem' then return study_item_move(a); end if;
  if p_action = 'replay' then return study_replay(a); end if;$b$),
    ('study_load()', $a$jsonb_agg(to_jsonb(t) order by t.sort, t.updated_at)$a$,
      $b$jsonb_agg(to_jsonb(t) || jsonb_build_object('plays', study_plays(t.id, jsonb_array_length(t.items))) order by t.sort, t.updated_at)$b$),
    ('study_muse(text,jsonb)', $a$'items_total', jsonb_array_length(t.items),$a$,
      $b$'items_total', jsonb_array_length(t.items), 'plays', study_plays(t.id, jsonb_array_length(t.items)),$b$),
    ('study_muse(text,jsonb)', $a$  return study_track_apply(p_action, p_args, 'muse');$a$,
      $b$  -- topic(分類)つきの track は、動画の登録か、今あるカードの分類変え
  if p_action = 'track' and coalesce(btrim(p_args->>'topic'),'') <> '' then
    if jsonb_array_length(coalesce(p_args->'items','[]')) > 0 then return study_video_add(p_args, 'muse'); end if;
    select to_jsonb(t) - 'items' into d from study_tracks t where not t.hidden and (t.id = p_args->>'id'
      or (coalesce(p_args->>'name','') <> '' and study_fold(t.name) like '%' || study_fold(p_args->>'name') || '%')) order by (t.id = p_args->>'id') desc, t.updated_at desc limit 1;
    if d is null then raise exception '分類を付けるカードが見つかりません(name か id)。新しい動画は playlist_urls に URL を入れてください'; end if;
    update study_tracks set topic = study_topic_of(subject_id, p_args->>'topic'), updated_at = now() where id = d->>'id';
    return jsonb_build_object('ok', true, 'track', d->>'name', 'topic', p_args->>'topic');
  end if;
  return study_track_apply(p_action, p_args, 'muse');$b$)
    ,('study_fix(jsonb)', $a$day = v_day, mode = v_mode, from_n = v_from, to_n = v_to, t = v_t, note = v_note,$a$,
      $b$day = v_day, mode = v_mode, from_n = v_from, to_n = v_to, t = v_t, note = v_note,
      reps = case when v_from = v_to and l.from_n is distinct from l.to_n then null when a ? 'reps' then least(99, greatest(1, (a->>'reps')::int)) else reps end,$b$)
  ) v(fn, a, b) loop
    d := pg_get_functiondef(('public.' || r.fn)::regprocedure);
    if (length(d) - length(replace(d, r.a, ''))) / length(r.a) <> 1 then raise exception '差し込む場所が1つに決まりません: % / %', r.fn, left(r.a, 60); end if;
    execute replace(d, r.a, r.b);
  end loop;
end $do$;
