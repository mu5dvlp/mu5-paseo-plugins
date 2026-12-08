# mu5-sidebar

Paseo のサイドバーで、プロジェクト間に区切り線を入れ、プロジェクト内のワークスペースをインデントして表示するサイドバービュープラグイン。

## 使い方

```bash
npm install
npm run typecheck
paseo plugin install "$PWD"
```

Paseo の Settings > Sidebar > Sidebar view で **mu5 Sidebar** を選択。

編集後は `paseo plugin reload mu5-sidebar`。

## 機能

- プロジェクト間の区切り線、ワークスペースのインデント
- プロジェクトアイコン（Paseo で設定したカスタムアイコン。無ければ頭文字）
- ドラッグで並べ替え（ホバーで出るグリップを掴む）: プロジェクト、プロジェクト内のワークスペース、Pinned
- ワークスペースの「…」（右クリック／長押しでも可）: 名前変更、ピン留め、ラベル、パス／ブランチ名コピー、アーカイブ
- プロジェクト見出しの歯車でプロジェクト設定を開く
- 折りたたみ・並び順は端末ごとに保存

## 調整

`client/divided-workspaces.tsx` の定数:

- `WORKSPACE_INDENT` — ワークスペースのインデント幅（既定 28）
- `Divider` コンポーネント — 区切り線の色・余白
