@COMMON.md

# Claude 専用

## モデルの使い分け

- 計画・設計・方針判断・結果の評価は Fable / Opus が行う。
- 実装と量の多い単純作業は Sonnet のサブエージェントに任せる。依存のない作業（別プラグインの変更など）は並列で起動する。

## ツール

- プラグインの作成・変更・インストール・再読み込みでは `paseo-plugin` スキルを使う。SDK の型は各プラグインの `node_modules/@getpaseo/plugin/dist/*.d.ts` で確認する。
- Paseo のワークスペースやエージェントの操作は `paseo` スキル / `mcp__paseo__*` ツールを使う。

## 参照先

- プラグインの詳細設計: `plugins/<name>/CLAUDE.md`
- 決定事項: `docs/adr/`、開発中の記録: `docs/history/`、改善サイクル: `docs/experiments/`
