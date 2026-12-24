-- v21(2026-12-24) 専用アプリ(iPhone・iPad)で、画面を切ったあとどうなったかの記録
--  study_bglog … 何秒後に止まった・流れ直した、だけを残す(動画の題・住所は入れない)。直すときの手がかりなので新しい200件だけ。週次の控えには入れない
--  書くのは study_bglog_add だけ(合言葉から作った鍵が要る。Muse の鍵では書けない)。読むのは管理画面からだけ
create table if not exists study_bglog (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  ios text, pad boolean, build text,
  log jsonb not null
);
alter table study_bglog enable row level security;
revoke all on study_bglog from anon, authenticated;

create or replace function study_bglog_add(p_key text, p_action text, p_args jsonb default '{}'::jsonb) returns jsonb
language plpgsql security definer set search_path to 'public', 'extensions' as $f$
begin
  if not exists (select 1 from jibun_access where token_hash = encode(extensions.digest(coalesce(p_key, ''), 'sha256'), 'hex') and label not ilike 'muse%') then
    raise exception 'bad key';
  end if;
  if pg_column_size(p_args) > 200000 or jsonb_typeof(coalesce(p_args->'log', '[]')) <> 'array' then raise exception 'too big'; end if;
  insert into study_bglog(ios, pad, build, log)
    values (left(p_args->>'ios', 20), (p_args->>'pad')::boolean, left(p_args->>'build', 20), coalesce(p_args->'log', '[]'));
  delete from study_bglog where id <= (select max(id) from study_bglog) - 200;
  return '{"ok":true}';
end $f$;
revoke all on function study_bglog_add(text, text, jsonb) from public;
grant execute on function study_bglog_add(text, text, jsonb) to anon, authenticated;
