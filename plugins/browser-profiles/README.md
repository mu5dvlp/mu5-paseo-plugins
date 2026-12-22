# browser-profiles

Chrome のプロファイルを Paseo のワークスペース（またはパス）に紐づけ、そのワークスペースのエージェントが Claude in Chrome で**正しいプロファイルのブラウザ**を操作するようにする Paseo プラグインです。

## なぜ必要か

プロファイルごとにアカウントを分けて Claude in Chrome 拡張を入れていると、どの拡張も同じ既定名で接続されるため、エージェントはどのブラウザを使うべきか判断できません。このプラグインは、ワークスペースに紐づけたプロファイルの拡張の `deviceId` を調べ、エージェント起動時に「`list_connected_browsers` で deviceId が○○のブラウザを `select_browser` で選ぶ」という指示をシステムプロンプトに足します。

## 使い方

1. ワークスペースのヘッダーにある「Browser」ボタン（地球儀アイコン）を押し、プロファイルを選びます。選ぶとボタンの文字がプロファイル名に変わります。一覧には各プロファイルの Google アカウントの画像が出ます。「解除」で外せます。ポップオーバー右上の円形の矢印ボタンで、プロファイルを読み直せます。
2. 複数のワークスペースをまとめて紐づけたいときは、Settings > Plugins > Browser Profiles の「パスのバインド」にパスとプロファイルを登録します（そのパス以下の作業ディレクトリに一致。最も長く一致したものを使用）。ワークスペースへの紐づけが優先されます。
3. 設定画面の一覧で、各プロファイルの名前・メール・拡張の有無・表示名・deviceIdを確認できます。

変更は、そのあとに開くエージェントから反映されます（実行中のエージェントは変わりません）。

## 注意

- 対象は macOS の Google Chrome（`~/Library/Application Support/Google/Chrome`）です。Chrome のファイルは読み取りだけで、書き込みません。
- deviceId は拡張の保存領域（LevelDB）から読みます。Chrome が書き込んだ直後でまだディスクに出ていない値は読めないことがあります。deviceId を読めないときは、プロファイル名と表示名だけで指示します。
- deviceId は拡張を入れ直すと変わります。そのときはポップオーバー右上の再読み込みボタン、または設定画面の「再読み込み」で確認してください。
- 指定したプロファイルの Chrome が開いていなければ、エージェントはブラウザを操作せずユーザーに依頼します。

## 構成

```
shared/profiles.ts        RPC (browser-profiles.list)・設定 (bindings)・バインド解決
server/chrome-profiles.ts Chrome の Local State と拡張の LevelDB の読み取り
index.server.ts           RPC ハンドラ・agent.open.before フック
client/                   設定画面・ヘッダーボタン (アイコン・ポップオーバー)
index.client.tsx          クライアント側の登録
```

## 開発

```bash
npm install
npm run typecheck
paseo plugin install "$PWD"      # 初回
paseo plugin reload browser-profiles   # 変更後
paseo plugin logs browser-profiles
```
