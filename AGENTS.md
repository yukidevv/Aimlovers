# AGENTS.md

three.js 製 FPS エイム練習ゲーム(Aimlabs Gridshot 風)。ビルド不要の静的ファイルのみ(index.html / main.js / style.css)。

## 起動・検証

- 起動: `uv run --no-project python -m http.server 8080` → http://localhost:8080
  - Python は必ず uv 経由で使う(ユーザー指定)。`python3` 直叩き禁止
  - `--no-project` 必須(pyproject.toml がなく、uv に環境構築させないため)
  - ES Modules のため `file://` 直開き不可。HTTP サーバー経由必須
- 構文チェック: `cp main.js /tmp/opencode/main.mjs && node --check /tmp/opencode/main.mjs`
  - main.js は ESM。`.js` のまま `node --check` すると CJS としてパースされ import 文で失敗するので `.mjs` にコピーしてから行う
- この環境にはブラウザがない。描画・操作の実機確認はできないため、変更後はユーザーに確認を促す
- テスト・lint・CI は存在しない

## 構成上の注意

- three.js は index.html の importmap で jsDelivr CDN から読み込み。npm / バンドラは使わず、依存を追加しない方針
- ゲームロジックはすべて main.js に集約。バランス調整は冒頭の定数(`GAME_TIME`, `TARGET_RADIUS`, `SPAWN`, `MIN_SPACING`, `MOVE_SPEED`, `REACT_LIFE` 等)を変更する
- レベルは `LEVELS` 定数と `state.level`(1: Gridshot / 2: Moving / 3: Reaction)で管理。レベル別の挙動は `spawnTarget` / `onHitTarget` / メインループ内で分岐
- 状態は `state.mode`(`menu` / `countdown` / `playing` / `paused` / `result`)で管理。画面遷移はこの値を起点に考える
- ポーズは Pointer Lock の解除(ESC)を `pointerlockchange` で検知して発動。再開はボタン押下 → 再ロック → 同イベントで復帰する流れ
- 設定は localStorage `aimlovers_settings`、ベストスコアはレベル別に `aimlovers_best_1/2/3`。旧キー `aimlovers_best` は起動時に `_1` へ移行される

## コミット・変更の方針

- 明示されていない既存の挙動は維持し、要求された範囲だけ変更する
- ファイル削除・依存追加・主要設定の変更は事前にユーザーへ確認する
