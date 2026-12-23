# permission-preview — 詳細設計

シェルコマンドの許可要求が出たとき、標準の確認カードの上に「コマンドの内訳」カード（読み取り専用）を足す、クライアントだけのプラグイン。共通ルールは `/COMMON.md`。

## 構成

| ファイル | 役割 |
| --- | --- |
| `index.client.tsx` | `client.addChatFooterItem({ id: "command-breakdown", Component })` を登録して解除関数を返す。`addChatFooterItem` が無い（0.22.2 より古い）ホストでは何もしない |
| `client/shell.ts` | 純粋なシェルパーサ＋リスク推定。import 無し。例外を投げない |
| `client/usePendingPermissions.ts` | `usePendingShellPermissions(agentId)`。保留中のシェルコマンド許可要求を返すフック（購読・refresh・ポーリング） |
| `client/pendingStore.ts` | 一覧・墓石・イベント分類の純粋関数。import 無し |
| `client/PermissionPreview.tsx` | フッター用コンポーネント。カードの描画 |
| `scripts/shell.test.ts` | パーサのテスト（`npm test`）。`node:assert` を使うため `client/` ではなく `scripts/` に置き、`package.json` の `files` に含めない |

サーバー側（`index.server.ts` / `server/` / `shared/`）は無い。

## なぜクライアントだけか

サーバー側の `agent.permission.before` フックで足す案は、フックを登録している間は親エージェントへの通知が約 20 秒遅れる、と Paseo のプラグインリファレンスに書かれているため却下した（実際に遅れを測ったわけではない。ドキュメントの記述）。標準カードの置き換え・装飾の API は SDK に無いので、チャットのフッター枠（標準の許可カードより上、ターン状態行より上に描かれる）に別カードを置く。

## データの流れ

1. フッター枠の `PermissionPreview` が `agentId` を受け取る。
2. `usePendingShellPermissions`（`client/usePendingPermissions.ts`）が保留中のシェル要求の一覧を state に持つ。`useAgent` のスナップショットには保留中の許可が入っていない。ハンドル（`usePaseo().agents.ref(agentId)`）の `pendingPermissions` は最後に観測したスナップショットのキャッシュで、許可待ちの間は `status` も `attentionReason` も変わらず、`agent_update` も許可の要求・解決のたびには届かない。そのため次の経路をすべて使う。
   - **タイムライン**（実際に届く信号）: `handle.timeline.subscribe`。`permission_requested` は追加（墓石に無く、重複しなければ）、`permission_resolved` は墓石に入れて削除、`turn_completed` / `turn_failed` / `turn_canceled` / `subscription_restored` / `replacement` は全件 refresh。戻り値の `ready` が reject したら `console.warn`。
   - **`handle.subscribe`**（`agent_update`）: `update.agent.pendingPermissions` で一覧を丸ごと置き換える。
   - **`status` / `attentionReason` の変化**: 全件 refresh。
   - **全件 refresh** = `handle.refresh()` の `result.agent.pendingPermissions` で丸ごと置き換える。発行順の番号で、後から出したものが反映済みなら古い結果は捨てる。アンマウント後の結果も捨てる。
   - **安全網**: 一覧が空でない間と、エージェントの `status` が `running` の間は 3 秒ごとに全件 refresh（どちらでもなければ止める）。許可待ちは実行中にしか起きないので、イベントが 1 つも届かなくても出現も消去も 3 秒以内に追いつく。古いカードが承認の上に残るほうが、カードが無いより悪い。`permission_requested` を受けたときも、足したうえで全件 refresh する。
3. **墓石**（`resolvedIds` の Set）: 解決済みの要求 id を覚え（上限 200、古いものから捨てる）、どの経路の一覧もこれを通してから反映する。遅れて返った `refresh()` が解決済みの要求を復活させない。id は一意なので墓石は戻さない。シェル以外の要求は表示しないが、`permission_resolved` はどの id でも墓石にする。
4. 要求の形は `{ id, name: "Bash", kind: "tool", input: { command, description }, detail: { type: "shell", command } }`。`detail.type === "shell"` で `detail.command` が文字列のものだけを `{ id, command, cwd? }` にする。`detail` が無く `input.command` が文字列ならそれを使う。形が想定と違うものは黙って捨てる（型は `@getpaseo/client` から import せず、`unknown` から実行時に絞る）。
5. 純粋な部分（一覧と墓石の合成、イベント → 処理の変換）は import 無しの `client/pendingStore.ts` にあり、`scripts/shell.test.ts` でテストする。フックは副作用（購読・タイマー・state）だけを持つ。
6. ハンドルは `useMemo(..., [agentId])`。`usePaseo()` はコンテキストの値をそのまま返すので、同一性はホストが渡す値次第。依存に入れると毎回再購読しうるため、`paseo` は ref 経由で読む。
7. state は一覧が変わらなければ置き換えない。エラーは `console.warn` で握りつぶす（チャットを落とさない）。
8. `parseShellCommand` の結果から、表示条件（2 セグメント以上 / 80 文字超 / 全体リスクが danger か caution）を満たすものだけカードにする。満たさなければ `null`。

## パーサ（`client/shell.ts`）の規則

- 区切りは最上位の `&&` `||` `;` `|` `|&` `&` と引用符の外の改行だけ。単一・二重引用符（`\` エスケープ込み）、`\x`、`$( )`（入れ子）、バッククォート、`${ }`、`( )`、`{ ...; }`、`$'...'` の中では分割しない。`2>&1` `&>file` `>&2` の `&` は区切りではなくリダイレクト。`;;` はクラッシュしないが特別扱いしない。
- ヒアドキュメント（`<<EOF` `<<-EOF` `<<'EOF'` `<<"EOF"`）は、本体を終端行まで元の行のセグメントに `heredoc` トークンとして付け、分割も走査もしない。
- `\` + 改行は区切りではない（単独の `\` トークンとして残す）。
- 各セグメントは直前の区切り（`separator`）とトークン列（`command` / `env` / `string` / `redirect` / `comment` / `heredoc` / `keyword` / `arg`）を持つ。
- シェルの予約語（`if then elif else fi for while until do done case esac in select function ! { }` と `time`）は `keyword` トークン（UI では控えめな色）。`if then elif else while until do ! { time` の後ろの語は新しい命令の先頭として、環境変数・ラッパー・リスクの通常の処理を受ける（`then rm x` は `rm` のリスク）。`for NAME in ...` / `case WORD in` は自前のコマンドを持たない。`fi done esac }` だけのセグメントはキーワードのみで、要約チップを持たず、全体リスクを上げも下げもしない。`case` の `pattern)` は最善努力（クラッシュと文字落ちが無いことだけ保証）。`{ ...; }` は 1 セグメントのまま、先頭のコマンドをコマンド名とし、残りは `nested` で評価する。
- 環境変数の代入だけのセグメント（`T=$(mktemp -d)`）はコマンド名を持たず、チップも出さない。中の `$( )` は `nested` に入りリスクに反映される。
- `sh|bash|zsh|dash -c <文字列>`（`-lc` など他のフラグ付きも）と `eval <文字列>` は、外側の引用符を外した中身を `$( )` と同様に再帰的にパースして `nested` に足し、リスクは `caution` 以上。中に `curl` / `wget` があれば `danger`（`eval "$(curl ...)"` は取得したものをそのまま実行するため）。トークンの文字列は元のまま。
- `python python3 node ruby perl deno bun osascript` の `-c` / `-e` / `--eval` / `-p`（と stdin のヒアドキュメント）は任意のコードを実行するが読めないので `caution`。`node script.js` などは `neutral`のまま。
- ラッパー（`sudo env time nohup nice command exec builtin timeout xargs doas`）は、ラッパーと、その後ろのオプション・環境変数・数値/時間を飛ばした最初の語を両方 `command` にする。値を取るオプションは `WRAPPERS` の表に書く。
- リスクは `danger` / `caution` / `neutral` / `readonly`。不明は `neutral`（安全とは扱わない）。ファイルへの出力リダイレクトがあれば最低でも `caution`。`curl|wget` を含むパイプラインの後段が `sh|bash|zsh` なら `danger`。`$( )` とバッククォート、`( )`、`{ }` の中は再帰的にパースし、最大リスクをセグメントに反映する（`echo $(rm x)` は `danger`）。内部のコマンド名は `Segment.nested` に入る。
- 例外は投げない。想定外の入力は 1 セグメントにまとめて返す。引用符が閉じていなければ残りを 1 つの語として扱う。

### 文字を失わない不変条件

セグメントの `separator` と全トークンの `text`、`trailingSeparator` を連結すると、元の文字列の空白以外の文字がすべて残る（カードがコマンドの一部を隠してはいけない）。トークンは常に元の文字列のスライスにして守る。ヒアドキュメント本体は元の行の後ろに付くので、順序ではなく文字の多重集合で比較する。`scripts/shell.test.ts` の最後のテストが全入力で検証する。

### リスク表を直すとき

`client/shell.ts` の先頭にある `DANGER_COMMANDS` / `CAUTION_COMMANDS` / `READONLY_COMMANDS` / `WRAPPERS` / `WRAPPER_RISK` / `GIT_*` / `DOCKER_*` / `NPM_*` が表。コマンド名は基底名（`/bin/rm` は `rm`）で照合する。`git` `docker` `npm` `find` `sed` などサブコマンドで決まるものは `classify` と `gitRisk` / `findRisk` にある。変えたら `scripts/shell.test.ts` に例を足す。

## UI（`client/PermissionPreview.tsx`）

React Native の `View` / `Text` のみ。色は `theme.colors` の意味色: danger = `statusDanger`、caution = `statusWarning`、readonly = `statusSuccess`、不明 = `foreground`。文字列は `accent`、リダイレクトは斜体＋下線、環境変数・コメント・区切り・cwd は `foregroundMuted`。枠は `border` / `surface1`。フォントは `theme.fontSize.sm` / `code`（無ければ 12）、等幅は `Platform.select({ ios: "Menlo", default: "monospace" })`（docker-dashboard と同じ）。余白は `layout.compact`。ヒアドキュメントだけ 12 行で省略し、その旨を UI に出す（`HEREDOC_MAX_LINES`）。

## 変更時の注意

- `@getpaseo/client` / `@getpaseo/protocol` は `import type` でも import しない（GitHub インストールで解決できない）。型は `ReturnType<typeof usePaseo>` などで導く。
- 色だけに頼らない。コマンド名は太字、注記に色の意味を書く。

## 実行時に確認したこと / 未確認のこと

確認済み（アプリで実行）:

- カードが、ターン状態行より上・標準の許可カードより上に描かれる（標準カードがその下に出る）。
- 要求の形は上記のとおり。
- 許可待ちの間、`status` は `running` のまま、`attentionReason` は `null` のまま。
- `handle.subscribe`（`agent_update`）だけでは足りず、一覧が古くなる・出ないことがあった（`docs/history/2026-12-23-permission-preview-stale-pending-permissions.md`）。

未確認:

- タイムラインの `permission_requested` / `permission_resolved` が実際にすべての許可で届くか（SDK のソースでは確認。3 秒ポーリングで補っている）。
- `detail` の形が各プロバイダーで同じか。
- 色の見え方（ライト / ダーク）。
