# 0005. dependabot-dashboard は gh のアクティブアカウントと GraphQL でアラートを集める

- 状態: 採用
- 日付: 2026-12-10
- 対象: plugins/dependabot-dashboard

## 背景

自分が閲覧できる個人・組織のリポジトリの Dependabot アラートを 1 画面にまとめたい。GitHub の認証と、数百リポジトリからの集め方を決める必要がある。`gh` には複数のアカウントでログインしていることがある。

## 決定

- 認証は `gh` に任せ、`gh api graphql` を実行する。対象は `gh` のアクティブアカウント 1 つだけとする。
- 先に `viewer.repositories` でリポジトリと未対応件数の一覧を取り、件数が 1 以上のリポジトリだけアラート本体を取る。
- 取得結果はデーモンのメモリに置く。RPC は取得の完了を待たずに状態を返し、クライアントがポーリングする。
- アカウントの切り替えは `gh config get user -h github.com` で検知し、前のアカウントの結果は捨てる。

## 理由

- アクティブでないアカウントで API を呼ぶには `gh auth token --user` でトークンを取り出す必要がある。このリポジトリではトークンを読まない方針なので採らない。アカウントは gh-auth-selector で切り替えられる。
- REST の組織単位の API (`/orgs/{org}/dependabot/alerts`) は組織の管理者かセキュリティ管理者でないと使えない。リポジトリ単位の REST はリポジトリの数だけ呼び出しが要る。GraphQL の一覧は 100 リポジトリを 1 回で取れる。
- 取得には数秒から数十秒かかるため、RPC を待たせると画面が止まって見える。

## 影響

- 複数アカウントのアラートを同時には表示できない。
- 読み取り権限だけのリポジトリは、GraphQL がエラーにせず 0 件を返す。「0 件」と区別するため `viewerPermission` を見て「確認できない」に分類する（`docs/history/2026-12-10-dependabot-graphql-zero-without-permission.md`）。
- デーモンの再起動やプラグインの再読み込みで結果は消え、次の表示時に取り直す。
- 対象は github.com だけで、GitHub Enterprise Server には対応しない。
