# まなび

自分用の勉強アプリ(PWA・ビルド不要)。2026-12-14 に「進捗管理」の勉強タブから独立。

- 公開先: https://neitianguang209-oss.github.io/manabi/
- データの正本: Supabase `gzayrjlhruhvklsidraw` の `study_subjects` / `study_marks` / `study_records` / `study_tracks` / `study_track_logs`。画面の入口は RPC `study_api`
- 読書記録(`reading_log_records`)は `study_load` が読むだけ。このアプリから書き換えない
- タブ: きょう / 進み具合 / 記録(設定は右上)。v4(2026-12-17)で「続きから」はきょうにまとめた(`#/next` で開いてもきょうに来る)

## 決まり
- 集中(`mode=focus`)と ながら(`mode=listen`)で「次はここ」を別々に持つ(`next_n/next_t` と `listen_n/listen_t`)
- ながらの時間は「聞いた時間」。勉強時間・章の「読んだ」・習得に入れない
- 身についた: 動画ごとの印(`study_tracks.mastered`)か、章を選んだ問題の正答率80%以上
- 本の学び: 教養・ノンフィクション・新書(小説を除く)。1冊ずつの切り替えは `hub_prefs.study_books`。目標は `hub_prefs.study_goal`
- ホームの並び: いま勉強中(測っているとき) → 今日のノルマ(すぐ始めるボタンつき) → 集中/ながらの切り替え(上に固定) → 科目ごとの続きから(目標日の近い順。ながらのときは動画だけ) → 教材なしで記録 → 今週 → 今日の記録 → 積んでおく置き場
- 押しまちがえ対策: 始めた直後の一言に「取り消し」、始めて3分までは「まちがえた・やめる」を先頭に出す。5分を過ぎてから記録せずにやめるときだけ確かめる
- 「ここまで見た」(動画)は「最後まで見た / 途中で止めた(時間) / 何本か進んだ」の3つから選ぶ
- 見終わる日の見込み: 直近14日に集中で進んだ本数から(`forecast`)。試験の2週間前までに終わらないときは赤
- 進み具合の「勉強ノート」は study_track_logs、「見直したいところ」はそのメモ。記録タブは日ごとにまとめ、記録とつながる教材の記録(record_id)から何本目かを出す
- 積んでおく置き場: 呼び名に「候補・積み・次の」がある科目か、始める日が先で記録がない科目
- 時間の計測は一時停止できる(`study_tracks.paused_at`。再開で開始時刻を後ろへずらす)
- 「このあと使えそうな時間」は `hub_prefs.study_busy`(Google 側の `tools/study-calendar/study-calendar.gs` が1時間ごとに時間帯だけ送る。件名は送らない。36時間より古ければ出さない)
- 目標日と ToDo「…合格する」の期限は、DB の引き金でどちらを直してもそろう
- 進める操作はすべて DB 関数 `study_track_apply` を通る(アプリ・Muse の中継・claude.ai のスキル study-progress)
- v5(2026-12-18) アプリの中のプレーヤー(`src/player.js`、YouTube の埋め込み): 流す前に速さを選べる(教材ごと `study_tracks.speed`、未設定は2倍。カードの「速さ」ボタンでも切替)、1本終わると次の本へ、▶で計測開始、上に「今日のスタート → いま」と本の並び。見ている場所は端末の `manabi:pos:教材:mode` に5秒ごと(記録・やめると消す)。ながらは画面を消して聞けるよう YouTube で開くのが先\n- 「ここまで見た」(動画)は v5 から「最後に見ていた動画(一覧)」＋「最後まで見た / 途中で止めた」。プレーヤーで見ていた場所が最初から入る\n- iPhone・iPad で広告が出るときは「広告なしにする」(ひきがたり v1.43.1 と同じ、YouTube を開いて1回タップ)\n- v6(2026-12-20): 動画は**YouTube へ飛ぶのが標準**(広告なしの持ってき方は規約で作れない)。アプリの中で流すのは教材ごとに「開き方」で選ぶ(`hub_prefs.study_setup.tracks[教材id].how`。速さは `study_tracks.speed`)。YouTube から1分以上たって戻ると「どこまで見た？」(`BackSheet`、1〜6本を1タップ)が出る。進めた直後の記録は10分以内なら取り消せる(`study_track_undo`、`moveTrack`)
- 科目ごとの「やり方」(動画・単語・文法…と1日の目安): `study_setup.subjects[科目id].ways`。「きょう」の科目の上に並び、押すとそのやり方で計測。記録に `study_records.way` が付く。設定は設定→科目→直す
- SQL は `supabase/`(16 は v6)(11〜13は進捗管理の `supabase/` にある)

## 直すとき
`sw.js` の `CACHE_NAME` の数字を上げてから push。確認は `preview_start` の `manabi`(ポート5517)で `/.devdata/dev.html`(見本データ。公開しない)
