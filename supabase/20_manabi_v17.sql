-- まなび v17: ページは「335まで」と記録したら次も335から。to_n と「次はここから」を、次のページではなく今のページにそろえる(1回だけ流す)
-- 単語の番号(金のフレーズ)・サイト・動画は今までどおり
update study_track_logs l set to_n = l.to_n - 1 from study_tracks t
 where t.id = l.track_id and t.kind not in ('video','web') and jsonb_array_length(t.items) = 0 and t.id <> 'toeic-kinfure'
   and l.by_who = 'app' and l.from_n is distinct from l.to_n and l.to_n > 1;
update study_tracks t set next_n = next_n - 1, next_title = regexp_replace(next_title, 'p\.\s*\d+', 'p.' || (next_n - 1)), updated_at = now()
 where t.kind not in ('video','web') and jsonb_array_length(t.items) = 0 and t.id <> 'toeic-kinfure' and next_n > 1 and next_title ~ ('p\.\s*' || next_n || '(\D|$)');
