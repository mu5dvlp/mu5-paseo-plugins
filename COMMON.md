# COMMON.md — 全エージェント共通ルール

Claude / Codex など、このリポジトリで作業するすべてのエージェントが最初に読む。モデル固有の事項は `CLAUDE.md`（Claude）/ `AGENTS.md`（Codex）に書く。

## 1. 目的

mu5dvlp の [Paseo](https://paseo.sh) プラグイン集。各プラグインは `plugins/<name>` に独立したパッケージとして置き、個別にインストールできるようにする。

| ディレクトリ | プラグイン ID | 内容 | 設計 |
| --- | --- | --- | --- |
| `plugins/activity-monitor` | `activity-monitor` | Paseo を閉じても大丈夫かを 1 画面で確認（実行中のエージェント・操作待ち・スクリプト・スケジュールを集約） | `plugins/activity-monitor/CLAUDE.md` |
| `plugins/browser-profiles` | `browser-profiles` | Chrome プロファイルをワークスペースに紐づけ、Claude in Chrome で正しいブラウザを操作させる | `plugins/browser-profiles/CLAUDE.md` |
| `plugins/dependabot-dashboard` | `dependabot-dashboard` | 閲覧できる全リポジトリの Dependabot アラートを 1 画面に集約 | `plugins/dependabot-dashboard/CLAUDE.md` |
| `plugins/deck-variants` | `deck-variants` | 本家デッキに追従する別バージョン（バリアント）を本家ごとに一覧し、md のソースを左右に並べて差分表示 | `plugins/deck-variants/CLAUDE.md` |
| `plugins/docker-dashboard` | `docker-dashboard` | Docker Compose のプロジェクトとコンテナを一覧し、起動・停止・再起動・ログ表示 | `plugins/docker-dashboard/CLAUDE.md` |
| `plugins/gh-auth-selector` | `paseo-gh-auth-selector` | サイドバーから `gh` のアカウントを切り替え | `plugins/gh-auth-selector/CLAUDE.md` |
| `plugins/git-graph` | `paseo-git-graph` | ワークスペースの Git コミットグラフをパネル表示し、右クリックメニューからタグ・ブランチの操作と cherry-pick、コミットの検索、リモートの管理ができる | `plugins/git-graph/CLAUDE.md` |
| `plugins/marp-viewer` | `marp-viewer` | Marp のデッキをパネルでプレビュー（保存すると自動更新、テーマ・画像・動画・音声に対応） | `plugins/marp-viewer/CLAUDE.md` |
| `plugins/mu5-sidebar` | `mu5-sidebar` | プロジェクト区切り・アイコン・並べ替え・非表示・ワークスペース操作付きのサイドバービュー | `plugins/mu5-sidebar/CLAUDE.md` |
| `plugins/permission-preview` | `permission-preview` | シェルコマンドの許可要求の上に、コマンドを 1 行ずつに分けた内訳カードを出す（リスクを色分け） | `plugins/permission-preview/CLAUDE.md` |

## 2. 構成

プラグイン 1 つの標準的な形:

- `paseo-plugin.json`: プラグイン ID・名前・必要な Paseo のバージョン
- `package.json`: 依存と `files`（配布に含めるファイル）。`typecheck` スクリプトを持つ
- `index.client.tsx`: クライアント（アプリ側）のエントリ。サイドバービューやパネルなどを登録する
- `index.server.ts`: サーバー（デーモン側）のエントリ。RPC ハンドラを登録する
- `client/`: UI コンポーネント
- `server/`: デーモン上で動く処理（`git` や `gh` の実行、ファイル読み取りなど）
- `shared/`: クライアントとサーバーの両方が使う RPC 定義（`defineRpc`）と設定（`defineSettings`）。`scope: "host"` の設定は `index.server.ts` で `server.registerSettings(...)` を呼ばないと保存されない
- `README.md`: 人間向けの使い方（日本語）
- `OVERVIEW.md`: Paseo のプラグイン一覧に出る説明（英語）。機能を変えたら更新する
- `CLAUDE.md`: そのプラグインの詳細設計（エージェント向け、モデル非依存）

## 3. 技術規約

- 言語は TypeScript。SDK は `@getpaseo/plugin`（バージョンは各 `package.json` で固定）。
- パッケージ管理は npm（プラグインごとに `package-lock.json`）。テンプレートの bun / vitest / oxlint を採らない理由は `docs/adr/0001-plugin-toolchain.md`。
- UI は React Native（react-native-web で Web / デスクトップにも出る）。DOM API に直接依存しない。
- import してよいのは `@getpaseo/plugin`（とその `/client` `/client/ui` `/server`）、`react`、`react-native`、`@tanstack/react-query`、`zod` だけ。`@getpaseo/client` など SDK が内部で使うパッケージは、`import type` でも直接 import しない。GitHub からのインストールは `node_modules` 無しでビルドされるため解決できず、インストールに失敗する（ローカルの `npm install` 済みフォルダでは通ってしまうので気づきにくい）。必要な型は `ReturnType` / `Parameters` で SDK の公開 API から導く。例外は、サーバー側で外部ライブラリが欠かせず、`paseo-plugin.json` の `build` で `npm ci --omit=dev` を行うプラグイン（`marp-viewer`。`docs/adr/0014-marp-viewer-and-deck-variants.md`）。
- 変更後は対象プラグインのフォルダで `npm run typecheck` を通す。 RPC 名などの実行時の検証は型チェックでは見つからない（RPC 名は `/^[a-z][a-z0-9._-]*$/`。`docs/history/2026-12-14-git-graph-branch-commands-pitfalls.md`）。
- 動作確認は `paseo plugin install "$PWD"`（初回）/ `paseo plugin reload <plugin-id>`（2 回目以降）。
- 普段使いのインストールは GitHub から（README の手順）。リポジトリは外付け SSD にあり、ローカルパスでインストールすると SSD を外したときに「Plugin manifest is missing」で読み込めなくなる。push 前の変更を試すときだけローカルパスに切り替える。試し終わったらすぐ GitHub からのインストールに戻す。新しいコミットの取り込みは `paseo plugin update <plugin-id> --yes`（`reload` では取り込めない）。
- 切り替えで `paseo plugin remove <plugin-id>` を使うと、ホストに保存した設定（`~/.paseo/plugin-settings/<plugin-id>/`）も消える。先にコピーしておき、入れ直したら戻して `paseo plugin reload <plugin-id>` する（`docs/history/2026-12-14-plugin-remove-wiped-settings-again.md`）。
- サーバー側でコマンドを実行するときはシェルを通さず、引数配列で渡す。ユーザー入力やリポジトリ由来の文字列はオプションとして解釈されないよう検証する。
- Paseo の公開 API に無いもの（Paseo のホームディレクトリ内のファイル、アプリのルートなど）に頼る場合は、壊れたときのフォールバックを用意し、`docs/adr/` に記録する。

## 4. ドキュメント規約

- `README.md`（ルート）: プラグイン一覧とインストール方法。肥大化したら `docs/` に切り出す。
- `plugins/<name>/README.md` / `OVERVIEW.md`: 上記「構成」のとおり。
- `plugins/<name>/CLAUDE.md`: 詳細なプログラム設計・ファイルの役割・データの流れ・変更時の注意。
- `docs/adr/`: アーキテクチャ上の決定事項（Architecture Decision Record）。書式は `docs/adr/README.md`。
- `docs/history/`: 開発中の記録。ツールや SDK が想定と違う仕様だった、バグに遭遇した、など。書式は `docs/history/README.md`。
- トラブル（想定と違う挙動、設定やデータが消えた、エージェントの作業ミスなど）が起きたら、その作業の中で `docs/history/` に記録する。エージェント個別のメモリ（Claude のメモリなど）に書くだけでは済ませない。他のエージェントからは見えないため。手順や規約を変えるべきなら、このファイルや README も同じ変更で直す。
- 設定やデータを消しうる操作（`paseo plugin remove` など）の前に、`docs/history/` に同じ操作の記録が無いか確認する。
- `docs/experiments/`: 改善サイクルの記録。ボトルネックと原因 → 仮説と実験計画 → 実験 → 可能な限り定量評価 → 採用 / 不採用。書式は `docs/experiments/README.md`。
- モデル別の情報は `CLAUDE.md` / `AGENTS.md` に書き、共通内容はこのファイルに置いて重複させない。
- コードを変えたら、関連するドキュメント（README / OVERVIEW / プラグインの CLAUDE.md / ADR）も同じ変更で更新する。

## 5. エージェント運用（共通）

- 計画・設計・結果の評価は上位モデル、コード実装や量の多い単純作業は下位モデルが担当する（具体的なモデル名は各モデル別ファイル）。
- サブエージェントに依頼するとき、並列化で効率が上がるなら並列で動かす。プラグインはフォルダが独立しているので、別プラグインの作業は同時に進めやすい。
- 指示には目的・対象ファイル・完了条件・触ってはいけない範囲を明記する。
- **秘密情報**: `.env` などの秘密の値は、明示的な許可なしに読まない・出力しない・実行に使わない。`gh` のトークンも同様で、ログ・ドキュメント・コミットに含めない。

## 6. git 運用

- ブランチは `main`。
- コミット前に、変更したプラグインの `npm run typecheck` を通す。`node_modules/` はコミットしない。
