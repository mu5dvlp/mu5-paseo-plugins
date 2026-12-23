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

- 区切りは最上位の `&&` `||` `;` `|` `|&` `&` と引用符の外の改行だけ。単一・二重引用符（`\` エスケープ込み）、`\x`、`$( )`（入れ子）、バッククォート、`${ }`、`$'...'`、`<( )` / `>( )` の中では分割しない。`2>&1` `&>file` `>&2` の `&` は区切りではなくリダイレクト。`;;` はクラッシュしないが特別扱いしない。
- **グループ・サブシェル・関数本体は行に展開する**。コマンド位置の `{` `}` `(` `)` は `keyword` トークンで、中のコマンドは通常の行（セグメント）になる。`Segment.depth` は最上位が 0、グループ・サブシェル・関数本体の中は +1 ずつ。開く側の行はその行で終わり、閉じる側（`}` `)`）は 1 段戻した行で、その後ろのリダイレクト（`{ a; } > out.txt`）も閉じる行に付く。`((` 算術コマンド・`()` は通常の語。閉じ忘れても例外にならず、文字も失わない。
- **関数定義**: コマンド位置の `NAME()` / `NAME ()` / `NAME ( )` / `function NAME` / `function NAME()` の見出しを `funcdef` トークン（コマンドではなく、チップも出さない。`function` は `keyword`）にする。後ろの `{` / `(` が本体の始まり。同じ入力で定義した関数の呼び出しは通常のコマンドで、**リスクは本体の行のリスクの最大値**（呼び出すと本体が動くため）。入れ子の関数定義も順に解決する。定義だけでも本体の行は全体リスクに入る（保守的）。
- ヒアドキュメント（`<<EOF` `<<-EOF` `<<'EOF'` `<<"EOF"` `<<\EOF`）は、本体を終端行まで元の行のセグメントに `heredoc` トークンとして付け、分割しない。**引用符なしの区切り**のときは本体で `$( )` とバッククォートが展開されるので走査して `parts` とリスクに反映する。引用符付きのときは本文そのもので走査しない。
- `\` + 改行は区切りではない（単独の `\` トークンとして残す）。
- 各セグメントは直前の区切り（`separator`）、`depth`、`pipeStage`、トークン列（`command` / `keyword` / `funcdef` / `env` / `string` / `redirect` / `comment` / `heredoc` / `arg`）を持つ。
- シェルの予約語（`if then elif else fi for while until do done case esac in select function ! { } ( )` と `time`）は `keyword`。`if then elif else while until do ! { ( time` の後ろの語は新しい命令の先頭として、環境変数・ラッパー・リスクの通常の処理を受ける（`then rm x` は `rm` のリスク）。`for NAME in ...` / `case WORD in` は自前のコマンドを持たない。`fi done esac } )` だけの行はキーワードのみで、チップを持たず、全体リスクを上げも下げもしない。`case` の `pattern)` は最善努力（クラッシュと文字落ちが無いことだけ保証）。
- 環境変数の代入だけの行（`T=$(mktemp -d)`）はコマンド名を持たず、自分のチップも出さない。コマンド位置が `$(...)` そのもの（`$(cmd) args`）のときも、実行されるものが読めないので `arg` 扱いで `neutral`。
- **インライン表示（`Token.parts`）**: `$( )`（入れ子可。二重引用符の中や `${x:-$(...)}` の中も）、バッククォート、`<( )` / `>( )` を含む `arg` / `string` / `env` / `redirect` トークンと、展開されるヒアドキュメント本体は、`parts: Part[]` を持つ。`Part` は `{ kind: TokenKind | "separator" | "punct", text, risk? }`。中身は通常のパーサで読み、コマンド名は `command` の Part（**そのコマンド自身の**リスク付き）、`|` `&&` `;` は `separator`、`$(` `)` `` ` `` `<(` は `punct`、それ以外は親トークンの種類。`$(( ))`（算術展開）は置換ではなくそのまま。
- `sh|bash|zsh|dash -c <文字列>`（`-lc` など他のフラグ付きも）と、引数が 1 つの `eval <文字列>` は、外側の引用符を `punct` にして中身を同様に `parts` にする。リスクは `caution` 以上で、中に `curl` / `wget` があれば `danger`（`eval "$(curl ...)"` は取得したものをそのまま実行するため）。引数が複数の `eval` は、連結してリスクだけ見て、各引数は通常のトークンとして置換を調べる。
- `python python3 node ruby perl deno bun osascript` の `-c` / `-e` / `--eval` / `-p`（と stdin のヒアドキュメント）は任意のコードを実行するが読めないので `caution`。`node script.js` などは `neutral` のまま。
- ラッパー（`sudo env time nohup nice command exec builtin timeout xargs doas`）は、ラッパーと、その後ろのオプション・環境変数・数値/時間を飛ばした最初の語を両方 `command` にする。値を取るオプションは `WRAPPERS` の表に書く。
- **色の意味**: `command` のトークン / Part は**そのコマンド自身のリスク**の色。入れ子のリスクは引き継がない（`echo "$(rm -rf x)"` の `echo` は readonly、中の `rm` は danger）。`Segment.risk` は max(自分, 入れ子)、`ParsedCommand.risk` は全体の最大値で、カードを出すかどうかの判定に使う。
- **要約チップ（`ParsedCommand.commands`）**: ソース順に、置換・グループ・関数本体・`-c` の文字列の中のコマンドも含めて 1 つずつ。`{ name, risk, nested }`。`nested` は置換や `-c` の文字列の中のもの（UI は破線の枠）。ラッパーは 1 チップ（`sudo rm`）。キーワードだけの行・`funcdef`・代入だけの行は自分のチップを持たない。
- リスクは `danger` / `caution` / `neutral` / `readonly`。不明は `neutral`（安全とは扱わない）。ファイルへの出力リダイレクトがあれば最低でも `caution`。`curl|wget` を含むパイプラインの後段が `sh|bash|zsh` なら `danger`。シェル自身にしか効かない組み込み（`export local declare typeset readonly unset set shift break continue return exit : wait sleep true false read`）は `readonly`。
- 例外は投げない。想定外の入力は 1 セグメントにまとめて返す。引用符が閉じていなければ残りを 1 つの語として扱う。

### 文字を失わない不変条件

不変条件は 2 つあり、どちらも `scripts/shell.test.ts` の最後のテストが全入力で検証する。

1. セグメントの `separator` と全トークンの `text`、`trailingSeparator` を連結すると、元の文字列の空白以外の文字がすべて残る（カードがコマンドの一部を隠してはいけない）。トークンは常に元の文字列のスライスにして守る。ヒアドキュメント本体は元の行の後ろに付くので、順序ではなく文字の多重集合で比較する。
2. `parts` があるトークンでは、`parts.map(p => p.text).join("")` がトークンの `text` に**空白も含めて完全に一致**する。`Token.start` / `end` の位置の元の文字列とも一致する。

データモデル: `Segment { separator, pipeStage, depth, tokens, commandTokens, commandName, nested, ownRisk, risk }`、`Token { kind, text, start, end, risk?, parts?, innerCommands? }`、`ParsedCommand { segments, trailingSeparator, risk, commands, atoms }`。`atoms`（区切りとトークンのソース順の列）と `innerCommands` は入れ子を Part 化するための内部用。

### リスク表を直すとき

`client/shell.ts` の先頭にある `DANGER_COMMANDS` / `CAUTION_COMMANDS` / `READONLY_COMMANDS` / `WRAPPERS` / `WRAPPER_RISK` / `GIT_*` / `DOCKER_*` / `NPM_*` が表。コマンド名は基底名（`/bin/rm` は `rm`）で照合する。`git` `docker` `npm` `find` `sed` などサブコマンドで決まるものは `classify` と `gitRisk` / `findRisk` にある。変えたら `scripts/shell.test.ts` に例を足す。

## UI（`client/PermissionPreview.tsx`）

React Native の `View` / `Text` のみ。色は `theme.colors` の意味色: danger = `statusDanger`、caution = `statusWarning`、readonly = `statusSuccess`、不明 = `foreground`。文字列は `accent`、リダイレクトは斜体＋下線、環境変数・コメント・区切り・cwd は `foregroundMuted`。枠は `border` / `surface1`。フォントは `theme.fontSize.sm` / `code`（無ければ 12）、等幅は `Platform.select({ ios: "Menlo", default: "monospace" })`（docker-dashboard と同じ）。余白は `layout.compact`。行は `depth` ×14 と `pipeStage` ×12 の字下げ。`parts` があるトークンは Part ごとに、`command` は太字＋自分のリスクの色、`separator` / `punct` / `keyword` / `funcdef` は控えめに描く。要約チップの `nested` は破線の枠（`borderStyle: "dashed"`）。「内部で実行」の行は廃止した（入れ子のコマンドは行の中で直接色が付き、チップにも出る）。ヒアドキュメントだけ 12 行で省略し、その旨を UI に出す（`HEREDOC_MAX_LINES`）。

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
