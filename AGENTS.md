# Codex 専用

**最初に `COMMON.md` を読むこと。** Codex は `@` による import に対応していないため、自分でファイルを開いて全体に従う。

## モデルの使い分け

- 計画・設計・結果の評価は Astra / Sol が行う。
- 実装と量の多い単純作業は Luna が行う。独立した作業は並列に進める。

## 実行環境

- `paseo` CLI が無い、またはデーモンに接続できない環境では `paseo plugin install` / `reload` は実行できない。`npm run typecheck` までで止め、動作確認が未実施であることを報告する。

## 参照先

- プラグインの詳細設計: `plugins/<name>/CLAUDE.md`（ファイル名は Claude 用だが内容はモデル非依存）
- 決定事項: `docs/adr/`、開発中の記録: `docs/history/`、改善サイクル: `docs/experiments/`
