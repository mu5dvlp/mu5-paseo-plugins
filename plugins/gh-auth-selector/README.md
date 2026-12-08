# paseo-gh-auth-selector

[gh-auth-selector](https://github.com/mu5dvlp/gh-auth-selector)（VS Code 拡張）の Paseo プラグイン版です。
GitHub CLI (`gh`) のアクティブアカウントを Paseo のサイドバーから切り替えます。

## 機能

| VS Code 版 | Paseo 版 |
| --- | --- |
| ステータスバーのアカウント表示 | サイドバー下部 (footer) の行にアカウント表示 |
| QuickPick で切り替え | 行をクリック → ポップオーバー (モバイルはボトムシート) で切り替え |
| コマンドパレット `アカウントを切り替え` | Command Center (⌘K) `GitHub: gh のアカウントを切り替え` → アカウント画面 |
| `認証状態を再取得` | ポップオーバー/画面の「再取得」ボタン |
| `別のアカウントでログイン` (ターミナルを開く) | `gh auth login` をクリップボードにコピー (ターミナルで実行) |
| `ghAuthSelector.*` 設定 | Settings > Plugins > GH Auth Selector の設定画面 |
| ウィンドウフォーカスで再取得 | フォーカス復帰時 + 定期再取得 (既定 30 秒) |

`gh` の実行はデーモン側 (server RPC) で行うため、リモートホストに接続している場合は**そのホストの** gh アカウントが切り替わります。

## 構成

```
shared/gh.ts        RPC 契約 (gh-auth.status / gh-auth.switch)・設定定義・ソート等
server/gh.ts        gh CLI ラッパー (PATH フォールバック、--json 非対応の旧 gh 対応)
server/parse.ts     gh auth status のパース、トークン伏せ字処理
index.server.ts     RPC ハンドラ登録
client/             サイドバー行・ポップオーバー・画面・設定画面
index.client.tsx    クライアント側の登録
```

## 開発

```bash
npm install
npm run typecheck
paseo plugin install "$PWD"      # 初回
paseo plugin reload paseo-gh-auth-selector   # 変更後
paseo plugin logs paseo-gh-auth-selector
```

インストール後、サイドバーに表示されない場合は Settings > Sidebar で項目が非表示になっていないか確認してください。

## 注意

- VS Code 版同様、トークンは一切取得・表示しません (`--show-token` は使いません)。
- `gh auth setup-git` 済みの環境では、切り替えると git の push / pull に使う認証情報も切り替わります (そのデーモン上で動くエージェントにも影響します)。
