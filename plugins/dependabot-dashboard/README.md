# dependabot-dashboard

自分が閲覧できる GitHub リポジトリ（個人・共同編集・組織）の Dependabot アラートを、Paseo の 1 画面にまとめるプラグインです。

## 使い方

左サイドバー上部（履歴や検索が並ぶ場所）の「Dependabot」を押すと一覧が開きます。行の右には未対応の件数が出ます。Command Center（⌘K）の「Dependabot: アラート一覧を開く」からも開けます。

- **深刻度**: 緊急・高・中・低の件数を表示。押すとその深刻度だけに絞り込みます（複数可）。
- **検索**: パッケージ名、リポジトリ名、概要、GHSA / CVE、マニフェストのパス。空白で区切るとすべてを含むものに絞ります。
- **絞り込み**: 所有者、修正版あり、PR あり、開発用の依存を除く。
- **一覧**: リポジトリごとに、深刻なものが多い順。見出しを押すと開き、アラートを押すと GitHub のページが開きます。Dependabot が作った PR が開いていれば「PR #番号」から直接開けます。
- **画面の下**: 一覧に出ないリポジトリの内訳（アラートなし / Dependabot 無効 / 権限がなく確認できない）。

## 準備

デーモン側のマシンに GitHub CLI (`gh`) を入れ、`gh auth login` でログインしておきます。`repo` と `read:org` の権限があれば足ります（`gh auth login` の既定で付きます）。

## 対象になるリポジトリ

- `gh` の**アクティブなアカウント**が見られるリポジトリです。別のアカウントで見るには、[gh-auth-selector](../gh-auth-selector) か `gh auth switch` で切り替えます。切り替えは 1 分以内に反映されます。
- GitHub は、読み取り権限だけのリポジトリのアラートを返しません。こうしたリポジトリは 0 件とは扱わず、「権限がなく確認できない」に分けます。
- アーカイブ済みのリポジトリは既定で対象外です。
- github.com だけに対応しています。

## 設定

Settings > Plugins > Dependabot Dashboard

| 項目 | 既定 | 内容 |
| --- | --- | --- |
| gh のパス | 空 | 空なら PATH と一般的なインストール先から探す |
| 自動更新の間隔 (分) | 30 | 0 で自動更新しない（画面の「更新」で手動更新） |
| アーカイブ済みも含める | オフ | |
| サイドバーの件数 | すべて | 件数に含める深刻度の下限、または表示しない |

## 開発

```bash
npm install
npm run typecheck
paseo plugin install "$PWD"                 # 初回
paseo plugin reload dependabot-dashboard    # 変更後
paseo plugin logs dependabot-dashboard
```

サイドバーに出ないときは、Settings > Sidebar で非表示になっていないか確認してください。

## 注意

- 読み取り専用です。アラートを閉じる、PR をマージするなどの操作はしません。
- トークンは取得も表示もしません。GitHub への問い合わせはすべて `gh api graphql` に任せます。
