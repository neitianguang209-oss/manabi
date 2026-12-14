# まなび

自分用の勉強アプリ(PWA・ビルド不要)。2026-12-14 に「進捗管理」の勉強タブから独立。

- 公開先: https://neitianguang209-oss.github.io/manabi/
- データの正本: Supabase `gzayrjlhruhvklsidraw` の `study_subjects` / `study_marks` / `study_records` / `study_tracks` / `study_track_logs`。画面の入口は RPC `study_api`
- 読書記録(`reading_log_records`)は `study_load` が読むだけ。このアプリから書き換えない
- タブ: きょう / 続きから / 進み具合 / 記録(設定は右上)

## 決まり
- 集中(`mode=focus`)と ながら(`mode=listen`)で「次はここ」を別々に持つ(`next_n/next_t` と `listen_n/listen_t`)
- ながらの時間は「聞いた時間」。勉強時間・章の「読んだ」・習得に入れない
- 身についた: 動画ごとの印(`study_tracks.mastered`)か、章を選んだ問題の正答率80%以上
- 本の学び: 教養・ノンフィクション・新書(小説を除く)。1冊ずつの切り替えは `hub_prefs.study_books`。目標は `hub_prefs.study_goal`
- ホームの並び: 今日のノルマ → 続きから → 今週の目標 → カウントダウン(→ 英語・今日の記録・積んでおく置き場)
- 積んでおく置き場: 呼び名に「候補・積み・次の」がある科目か、始める日が先で記録がない科目
- 時間の計測は一時停止できる(`study_tracks.paused_at`。再開で開始時刻を後ろへずらす)
- 「このあと使えそうな時間」は `hub_prefs.study_busy`(Google 側の `tools/study-calendar/study-calendar.gs` が1時間ごとに時間帯だけ送る。件名は送らない。36時間より古ければ出さない)
- 目標日と ToDo「…合格する」の期限は、DB の引き金でどちらを直してもそろう
- 進める操作はすべて DB 関数 `study_track_apply` を通る(アプリ・Muse の中継・claude.ai のスキル study-progress)
- SQL は `supabase/`(11〜13は進捗管理の `supabase/` にある)

## 直すとき
`sw.js` の `CACHE_NAME` の数字を上げてから push。確認は `preview_start` の `manabi`(ポート5517)で `/.devdata/dev.html`(見本データ。公開しない)
