# 権限のないリポジトリの Dependabot アラートが、GraphQL では 0 件になる

- 日付: 2026-12-10
- 対象: plugins/dependabot-dashboard

## 起きたこと

読み取り権限だけのリポジトリで `repository.vulnerabilityAlerts(states: OPEN)` を呼ぶと、エラーにならず `totalCount: 0` が返った。同じリポジトリを REST (`/repos/{owner}/{repo}/dependabot/alerts`) で呼ぶと 403 になる。

## 原因

GraphQL は閲覧できないアラートを黙って除く。Dependabot が有効かどうか (`hasVulnerabilityAlertsEnabled`) は、読み取り権限だけでも `true` が返る。

## 対応

`viewerPermission` が `ADMIN` / `MAINTAIN` / `WRITE` 以外で 0 件のリポジトリは「アラートなし」に数えず、「権限がなく確認できない」として画面の下に分けて出す。セキュリティ管理者など、読み取り権限でもアラートを見られる人のために、1 件以上返ったリポジトリは権限に関係なく表示する。

## 次に気をつけること

GraphQL の 0 件や空配列は「無い」とは限らない。件数を安全の根拠として見せるときは、権限もあわせて確認する。
