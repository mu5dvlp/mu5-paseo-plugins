// シェルコマンドを「1 コマンド 1 行」に分解し、リスクを推定する純粋なパーサ。
// import は一切無い（Node 単体でテストできる）。例外は投げない。
//
// 方針: トークンは必ず元の文字列のスライスにする。区切り文字と全トークンのテキストを
// 連結すると、元の文字列の空白以外の文字が 1 つも欠けない（カードは何も隠さない）。

export type Risk = "danger" | "caution" | "neutral" | "readonly";
export type TokenKind =
  | "command"
  | "keyword"
  | "funcdef"
  | "env"
  | "string"
  | "redirect"
  | "comment"
  | "heredoc"
  | "arg";
export type PartKind = TokenKind | "separator" | "punct";

/** トークンの一部（`$( )` の中など）。連結するとトークンの text に空白込みで一致する。 */
export interface Part {
  kind: PartKind;
  text: string;
  /** command のときのそのコマンド自身のリスク。redirect のときはファイルへ書くなら "caution" */
  risk?: Risk;
  /** danger / caution の理由（短い日本語。例: 「削除」「強制 push」）。無ければ undefined */
  reason?: string;
}

export interface Token {
  kind: TokenKind;
  text: string;
  /** 元の文字列での位置 */
  start: number;
  end: number;
  /** command のとき、そのコマンド自身のリスク（入れ子は含まない）。redirect のときはファイルへ書くなら "caution" */
  risk?: Risk;
  /** danger / caution の理由（短い日本語。例: 「削除」「強制 push」）。無ければ undefined */
  reason?: string;
  /** `$( )` / バッククォート / `<( )` / `-c` の文字列を含むとき、中身を分けた Part 列 */
  parts?: Part[];
  /** parts の中にあるコマンド（要約チップ用。内部用） */
  innerCommands?: Chip[];
}

export interface NestedCommand {
  name: string;
  risk: Risk;
}

export interface Chip {
  name: string;
  risk: Risk;
  /** `$( )` や `-c` の文字列の中から見つかったもの */
  nested: boolean;
  /** danger / caution の理由（短い日本語）。無ければ undefined */
  reason?: string;
  /** 判定に使った規則の名前（`git status` など）。評価用。UI は使わない */
  rule?: string;
  /** コマンドの部分文字列（評価用。UI は使わない） */
  src?: string;
  /** script = `-c` などの文字列・シェルに渡すヒアドキュメント、arg = `find -exec` などの引数で指定されたコマンド */
  via?: "script" | "arg";
}

export interface Atom {
  start: number;
  end: number;
  kind: PartKind;
  text: string;
  risk?: Risk;
  parts?: Part[];
  reason?: string;
}

export interface Segment {
  /** この行の直前の区切り（`&&` `||` `;` `|` `|&` `&` `\n`）。先頭は空文字。 */
  separator: string;
  /** パイプラインの何段目か。0 = 先頭（または単独）。 */
  pipeStage: number;
  /** `{ }` / `( )` / 関数本体の中なら 1 以上（入れ子ごとに +1） */
  depth: number;
  tokens: Token[];
  /** コマンド語（ラッパー込み）の tokens 上の位置 */
  commandTokens: number[];
  /** コマンド名（ラッパーがあれば `sudo rm` のように連結）。無ければ null。 */
  commandName: string | null;
  /** `$( )` / バッククォート / `-c` の文字列の中にあるコマンド */
  nested: NestedCommand[];
  /** このセグメント自身のリスク（入れ子を含まない） */
  ownRisk: Risk;
  /** 入れ子を含めた最終リスク */
  risk: Risk;
}

export interface ParsedCommand {
  segments: Segment[];
  /** 最後のコマンドの後ろに残った区切り（例: 末尾の `&`）。 */
  trailingSeparator: string;
  risk: Risk;
  /** ソース順のコマンド名とリスク（要約チップ用）。置換や `-c` の中のものも含む。 */
  commands: Chip[];
  /** 区切りとトークンをソース順に並べたもの（入れ子の Part 化に使う。内部用） */
  atoms: Atom[];
}

// ---------------------------------------------------------------------------
// リスク表（ここを編集する）。名前はコマンドのベース名（/bin/rm → rm）で照合する。
// 迷ったら重いほうにする。表に無いコマンド・サブコマンドは neutral（安全とは扱わない）。
// ---------------------------------------------------------------------------

/** [リスク, 理由（danger / caution は必須）, 空白区切りの名前またはサブコマンド] */
type Row = readonly [Risk, string, string];

/** サブコマンドを持たない（引数を見なくてよい）コマンド */
export const COMMAND_ROWS: readonly Row[] = [
  ["danger", "削除", "rmdir rm shred unlink"],
  ["danger", "管理者権限", "sudo doas"],
  ["danger", "別ユーザーで実行", "su sg runuser"],
  ["danger", "ファイルの中身を切り詰める", "truncate"],
  ["danger", "プロセスを終了", "kill killall pkill"],
  ["danger", "権限を変更", "chmod"],
  ["danger", "所有者を変更", "chown"],
  ["danger", "電源を切る", "shutdown"],
  ["danger", "再起動", "reboot"],
  ["danger", "システムを停止", "halt"],
  ["caution", "移動・上書き", "mv"],
  ["caution", "コピー（上書きの可能性）", "cp"],
  ["caution", "リンクを作成", "ln"],
  ["caution", "パッチを適用", "patch"],
  ["caution", "ファイルへ書き込み", "tee"],
  ["caution", "ファイルを作成", "touch"],
  ["caution", "ディレクトリを作成", "mkdir"],
  ["caution", "クリップボードを書き換え", "pbcopy"],
  ["caution", "ダウンロード", "curl wget"],
  ["caution", "リモートとファイルをコピー", "scp"],
  ["caution", "ファイルを同期", "rsync"],
  ["caution", "スクリプトを実行", "eval source . tsx ts-node osascript"],
  ["caution", "タスクを実行", "make"],
  ["caution", "テストを実行", "pytest vitest jest"],
  ["caution", "パッケージを実行", "npx bunx uvx"],
  ["caution", "入力を引数にして実行", "xargs"],
  ["caution", "ファイルを展開", "unzip gunzip"],
  ["caution", "ファイルを圧縮", "zip gzip"],
  ["caution", "アプリやファイルを開く", "open"],
  ["caution", "画面を保存", "screencapture"],
  [
    "readonly",
    "",
    "cat ls echo printf pwd head tail wc grep rg which type file stat du df whoami uniq cut tr jq diff tree test [ [[ (( read true false cd export local declare typeset readonly unset set shift break continue return exit : wait sleep pushd popd jobs let getopts mapfile readarray mktemp basename dirname realpath readlink id uname sw_vers nproc uptime ps pgrep lsof column fold nl tac rev seq expr bc od hexdump strings md5 md5sum shasum sha256sum cksum comm join paste cmp less more zcat gzcat bat fd ag ack locate mdfind mdls printenv hash nslookup dig host ping netstat pbpaste shellcheck zipinfo ioreg date sort base64 xxd yq hostname ifconfig find sed awk env tput clear",
  ],
];
/** この接頭辞で始まるものは danger（mkfs.ext4 など） */
export const DANGER_PREFIXES: readonly string[] = ["mkfs"];

/** `git <sub>`。引数で変わるものは gitRule() にある。 */
export const GIT_ROWS: readonly Row[] = [
  ["readonly", "",
    "status log diff show rev-parse rev-list ls-files ls-remote ls-tree describe blame grep cat-file shortlog for-each-ref merge-base name-rev check-ignore check-attr check-ref-format diff-tree diff-files diff-index show-ref cherry count-objects var whatchanged annotate patch-id version help"],
  ["caution", "変更をステージ", "add"],
  ["caution", "コミットを作成", "commit"],
  ["caution", "ブランチをマージ", "merge"],
  ["caution", "パッチを適用", "am apply"],
  ["caution", "コミットを付け替え", "rebase"],
  ["caution", "コミットを取り込み", "cherry-pick"],
  ["caution", "打ち消しコミットを作成", "revert"],
  ["caution", "作業内容を切り替え", "bisect"],
  ["caution", "サブモジュールを操作", "submodule"],
  ["caution", "移動・上書き", "mv"],
  ["caution", "変更を取り込む", "pull"],
  ["caution", "リポジトリを作成", "init"],
  ["caution", "リポジトリを複製", "clone"],
  ["danger", "削除", "rm"],
  ["danger", "不要なオブジェクトを削除", "prune"],
  ["danger", "履歴を書き換え", "filter-branch filter-repo"],
];

/** `gh <group> <action>` または `gh <group>`。`api` は ghRule() にある。 */
export const GH_ROWS: readonly Row[] = [
  ["readonly", "",
    "status search version help auth/status pr/view pr/list pr/status pr/checks pr/diff issue/view issue/list issue/status repo/view repo/list run/view run/list run/watch release/view release/list workflow/view workflow/list label/list secret/list variable/list gist/view gist/list config/get config/list"],
  ["caution", "使用アカウントを切り替え", "auth/switch"],
  ["caution", "ログイン", "auth/login"],
  ["caution", "ログアウト", "auth/logout"],
  ["caution", "認証を変更", "auth/refresh auth/setup-git"],
  ["caution", "PR を作成", "pr/create"],
  ["caution", "PR を変更", "pr/edit"],
  ["caution", "コメントを投稿", "pr/comment issue/comment"],
  ["caution", "レビューを投稿", "pr/review"],
  ["caution", "PR をマージ", "pr/merge"],
  ["caution", "PR の状態を変更", "pr/ready pr/close pr/reopen"],
  ["caution", "Issue を作成", "issue/create"],
  ["caution", "Issue を変更", "issue/edit"],
  ["caution", "Issue の状態を変更", "issue/close issue/reopen"],
  ["caution", "リポジトリを作成", "repo/fork repo/create"],
  ["caution", "リポジトリを変更", "repo/edit repo/sync repo/rename"],
  ["caution", "リポジトリを複製", "repo/clone"],
  ["caution", "ワークフローを再実行", "run/rerun"],
  ["caution", "ワークフローを中止", "run/cancel"],
  ["caution", "ワークフローを実行", "workflow/run"],
  ["caution", "ワークフローを切り替え", "workflow/enable workflow/disable"],
  ["caution", "リリースを作成", "release/create"],
  ["caution", "リリースを変更", "release/edit"],
  ["caution", "リモートへ送信", "release/upload"],
  ["caution", "シークレットを設定", "secret/set"],
  ["caution", "変数を設定", "variable/set"],
  ["caution", "Gist を作成", "gist/create"],
  ["caution", "Gist を変更", "gist/edit"],
  ["caution", "ラベルを変更", "label/create label/edit"],
  ["caution", "作業内容を切り替え", "pr/checkout"],
  ["caution", "ダウンロード", "release/download run/download"],
  ["caution", "設定を変更", "config/set"],
  ["danger", "リポジトリを削除", "repo/delete"],
  ["danger", "リポジトリをアーカイブ", "repo/archive"],
  ["danger", "リリースを削除", "release/delete"],
  ["danger", "Issue を削除", "issue/delete"],
  ["danger", "実行記録を削除", "run/delete"],
  ["danger", "Gist を削除", "gist/delete"],
  ["danger", "ラベルを削除", "label/delete"],
  ["danger", "シークレットを削除", "secret/delete"],
  ["danger", "変数を削除", "variable/delete"],
];

/** `paseo <group> <action>` または `paseo <command>`（paseo --help の一覧に合わせる） */
export const PASEO_ROWS: readonly Row[] = [
  ["readonly", "",
    "help ls logs inspect wait attach status agent/ls agent/logs agent/inspect agent/wait agent/attach daemon/status daemon/config/get host/ls host/inspect hub/status hub/projects hub/permissions/list terminal/ls terminal/capture script/ls schedule/ls schedule/inspect schedule/logs permit/ls provider/ls provider/models provider/diagnostic usage/ls usage/inspect plugin/ls plugin/logs project/ls workspace/ls"],
  ["caution", "エージェントを操作",
    "run send stop agent/run agent/send agent/stop agent/detach agent/update"],
  ["caution", "セッションを取り込み", "import agent/import"],
  ["caution", "エージェントのモードを変更", "agent/mode"],
  ["caution", "エージェントを開く", "agent/open"],
  ["caution", "エージェントを再読み込み", "agent/reload"],
  ["caution", "許可要求に回答", "permit/allow permit/deny"],
  ["caution", "初期設定を実行", "onboard"],
  ["caution", "エージェントの活動を記録", "hooks"],
  ["caution", "定期実行を設定",
    "heartbeat/create heartbeat/update schedule/create schedule/update"],
  ["caution", "定期実行を切り替え", "schedule/pause schedule/resume"],
  ["caution", "定期実行を今すぐ実行", "schedule/run-once"],
  ["caution", "プラグインの雛形を作成", "plugin/init"],
  ["caution", "プラグインを導入・更新", "plugin/install plugin/add plugin/update"],
  ["caution", "プラグインを再読み込み", "plugin/reload"],
  ["caution", "プラグインを切り替え", "plugin/enable plugin/disable"],
  ["caution", "プラグインの必須指定を変更", "plugin/require plugin/unrequire"],
  ["caution", "デーモンを起動", "start daemon/start daemon/run"],
  ["caution", "設定を再読み込み", "reload daemon/reload"],
  ["caution", "接続用の情報を表示", "pair daemon/pair"],
  ["caution", "パスワードを変更", "daemon/set-password"],
  ["caution", "設定を変更", "daemon/config/set daemon/config/unset"],
  ["caution", "接続先の設定を変更", "host/add host/update host/enable host/disable"],
  ["caution", "Hub にログイン", "hub/login"],
  ["caution", "Hub からログアウト", "hub/logout"],
  ["caution", "Hub の初期設定", "hub/init"],
  ["caution", "Hub との接続を変更", "hub/connect hub/disconnect"],
  ["caution", "Hub へ配備", "hub/deploy"],
  ["caution", "Hub のトリガーを実行", "hub/run"],
  ["caution", "ファイルへ書き込み", "hub/export"],
  ["caution", "Hub の権限を変更", "hub/permissions/grant hub/permissions/revoke"],
  ["caution", "プロジェクトを登録", "project/create"],
  ["caution", "名前を変更", "project/rename workspace/rename"],
  ["caution", "ワークスペースを作成", "workspace/create"],
  ["caution", "ワークスペースをセットアップ", "workspace/setup"],
  ["caution", "リポジトリを複製", "clone"],
  ["caution", "ターミナルを作成", "terminal/create"],
  ["caution", "ターミナルへ入力を送信", "terminal/send-keys"],
  ["caution", "スクリプトを実行", "script/start"],
  ["caution", "スクリプトを停止", "script/stop"],
  ["danger", "エージェントを削除", "delete agent/delete"],
  ["danger", "定期実行を削除", "schedule/delete heartbeat/delete"],
  ["danger", "プロジェクトを削除", "project/delete"],
  ["danger", "プラグインを削除", "plugin/remove"],
  ["danger", "接続先を削除", "host/rm"],
  ["danger", "エージェントをアーカイブ", "archive agent/archive"],
  ["danger", "ワークスペースをアーカイブ", "workspace/archive"],
  ["danger", "デーモンを再起動", "restart daemon/restart"],
  ["danger", "デーモンを停止", "daemon/stop"],
  ["danger", "ターミナルを終了", "terminal/kill"],
];

/** npm / pnpm / yarn / bun */
export const NPM_ROWS: readonly Row[] = [
  ["readonly", "",
    "view info show ls list outdated whoami ping explain why root prefix bin help config/get config/list pkg/get"],
  ["caution", "インストール", "install i add ci"],
  ["caution", "パッケージを更新", "update upgrade"],
  ["caution", "パッケージを削除", "remove uninstall rm"],
  ["caution", "リンクを作成", "link"],
  ["caution", "プロジェクトを初期化", "init create"],
  ["caution", "依存関係を整理", "dedupe"],
  ["caution", "バージョンを変更", "version"],
  ["caution", "パッケージを作成", "pack"],
  ["caution", "キャッシュを操作", "cache"],
  ["caution", "スクリプトを実行", "run run-script exec start stop restart build dlx"],
  ["caution", "テストを実行", "test t"],
  ["caution", "パッケージを再ビルド", "rebuild"],
  ["caution", "設定を変更", "config/set"],
  ["danger", "公開", "publish"],
  ["danger", "公開を取り消し", "unpublish"],
  ["danger", "非推奨に設定", "deprecate"],
];

/** `docker <sub>` / `docker <group> <sub>` / `docker compose <sub>`（`compose/…`） */
export const DOCKER_ROWS: readonly Row[] = [
  ["readonly", "",
    "ps images logs inspect version info stats top port diff history help compose/ps compose/logs compose/config compose/ls compose/top compose/images compose/version network/ls network/inspect volume/ls volume/inspect container/ls container/inspect container/logs image/ls image/inspect image/history system/df system/info context/ls"],
  ["caution", "コンテナを起動",
    "run start container/run container/start compose/up compose/start compose/run"],
  ["caution", "コンテナ内で実行", "exec container/exec compose/exec"],
  ["caution", "コンテナを停止", "stop container/stop compose/stop"],
  ["caution", "コンテナを再起動", "restart container/restart compose/restart"],
  ["caution", "コンテナを停止・削除", "compose/down"],
  ["caution", "コンテナを作成", "create container/create"],
  ["caution", "コピー（上書きの可能性）", "cp container/cp"],
  ["caution", "イメージに名前を付ける", "tag image/tag"],
  ["caution", "ネットワークを作成", "network/create"],
  ["caution", "ボリュームを作成", "volume/create"],
  ["caution", "イメージを作成", "build image/build compose/build"],
  ["caution", "イメージを取得", "pull image/pull compose/pull"],
  ["caution", "リモートへ送信", "push image/push compose/push"],
  ["danger", "コンテナを削除", "rm container/rm container/prune compose/rm"],
  ["danger", "イメージを削除", "rmi image/rm image/prune"],
  ["danger", "ボリュームを削除", "volume/rm volume/prune"],
  ["danger", "ネットワークを削除", "network/rm network/prune"],
  ["danger", "未使用データを削除", "system/prune"],
  ["danger", "ビルドキャッシュを削除", "builder/prune"],
  ["danger", "コンテナを強制停止", "kill container/kill compose/kill"],
];

/** `brew <sub>` */
export const BREW_ROWS: readonly Row[] = [
  ["readonly", "",
    "list ls info search outdated --prefix --version config doctor deps"],
  ["caution", "インストール", "install reinstall"],
  ["caution", "パッケージを更新", "upgrade"],
  ["caution", "取得元を追加", "tap"],
  ["caution", "リンクを作成", "link"],
  ["danger", "パッケージを削除", "uninstall remove rm"],
];
/** `pip <sub>` */
export const PIP_ROWS: readonly Row[] = [
  ["readonly", "", "list show freeze"],
  ["caution", "インストール", "install"],
  ["danger", "パッケージを削除", "uninstall"],
];

/**
 * 後ろに実行するコマンドを取るラッパー。values = 値を取るオプション、skip = コマンドの前にある位置引数の数。
 * ここに書いたオプションの値はコマンドと取り違えない。
 */
export const WRAPPERS: Readonly<Record<string, { values: readonly string[]; skip?: number }>> = {
  sudo: { values: ["-u", "-g", "-h", "-p", "-C", "-D", "-R", "-T", "-U", "-r", "-t", "--user", "--group", "--chdir", "--prompt"] },
  doas: { values: ["-u", "-C", "-a"] },
  env: { values: ["-u", "-C", "-S", "-P", "--unset", "--chdir"] },
  time: { values: ["-o", "-f"] },
  nohup: { values: [] },
  nice: { values: ["-n", "--adjustment"] },
  command: { values: [] },
  exec: { values: ["-a"] },
  builtin: { values: [] },
  noglob: { values: [] },
  nocorrect: { values: [] },
  timeout: { values: ["-s", "-k", "--signal", "--kill-after"], skip: 1 },
  gtimeout: { values: ["-s", "-k", "--signal", "--kill-after"], skip: 1 },
  stdbuf: { values: ["-i", "-o", "-e"] },
  caffeinate: { values: ["-t", "-w"] },
  watch: { values: ["-n", "--interval"] },
  arch: { values: ["-arch", "-e"] },
  xargs: { values: ["-I", "-n", "-P", "-L", "-d", "-E", "-s", "-a", "-J", "-R", "-S"] },
  setsid: { values: [] },
  flock: { values: ["-w", "--timeout", "-E", "--conflict-exit-code"], skip: 1 },
  unbuffer: { values: [] },
  chronic: { values: [] },
  ionice: { values: ["-c", "-n", "-p", "--class", "--classdata", "--pid"] },
  taskset: { values: [], skip: 1 },
  runuser: { values: ["-u", "-g", "-G", "-s", "--user", "--group", "--shell"] },
  su: { values: ["-s", "-g", "-G", "--shell", "--group"] },
  sg: { values: [], skip: 1 },
};
/** ラッパー自身が与えるリスク（無ければ影響しない） */
export const WRAPPER_RISK: Readonly<Record<string, readonly [Risk, string]>> = {
  sudo: ["danger", "管理者権限"],
  doas: ["danger", "管理者権限"],
  xargs: ["caution", "入力を引数にして実行"],
  su: ["danger", "別ユーザーで実行"],
  sg: ["danger", "別ユーザーで実行"],
  runuser: ["danger", "別ユーザーで実行"],
};
/** xargs が引数を足しても、システムへの作用が変わらないコマンド。これらが対象なら読み取りのみ */
export const XARGS_READONLY: readonly string[] = [
  "cat", "head", "tail", "wc", "grep", "rg", "ls", "stat", "file", "basename", "dirname", "md5", "md5sum", "shasum", "sha256sum", "echo", "printf",
];
/** 代入すると、後ろのコマンドが別のコードを実行しうる環境変数 */
export const CODE_ENV_VARS: readonly string[] = [
  "PATH", "LD_PRELOAD", "LD_LIBRARY_PATH", "DYLD_INSERT_LIBRARIES", "DYLD_LIBRARY_PATH", "NODE_OPTIONS", "BASH_ENV", "ENV",
  "PROMPT_COMMAND", "GIT_SSH", "GIT_SSH_COMMAND", "GIT_EXTERNAL_DIFF", "GIT_PAGER", "PAGER", "GIT_EDITOR", "EDITOR", "VISUAL",
  "GIT_ASKPASS", "SSH_ASKPASS", "PYTHONSTARTUP", "PYTHONPATH", "PERL5OPT", "RUBYOPT",
];
/** PAGER / GIT_PAGER に入れても別のコードを実行しない値 */
export const HARMLESS_PAGERS: readonly string[] = ["", "cat", "less", "more"];
export const DOWNLOADERS: readonly string[] = ["curl", "wget"];
/** 引数の文字列やスクリプトファイルを実行する（中身を読めない） */
export const INTERPRETERS: readonly string[] = ["python", "python3", "node", "ruby", "perl", "deno", "bun", "osascript", "tsx", "ts-node"];
export const INLINE_SHELLS: readonly string[] = ["sh", "bash", "zsh", "dash"];
/** このディレクトリのものは、同名の既知のコマンドとみなす */
const SYSTEM_DIRS = /^(\/usr)?(\/local)?\/s?bin\/|^\/opt\/homebrew\/s?bin\/|(^|\/)node_modules\/\.bin\//;

// ---------------------------------------------------------------------------

const RANK: Record<Risk, number> = { readonly: 0, neutral: 1, caution: 2, danger: 3 };
function maxRisk(a: Risk, b: Risk): Risk {
  return RANK[a] >= RANK[b] ? a : b;
}

interface Verdict {
  risk: Risk;
  reason?: string;
  rule: string;
}
function verdict(risk: Risk, rule: string, reason?: string): Verdict {
  return reason && (risk === "danger" || risk === "caution") ? { risk, reason, rule } : { risk, rule };
}
/** 重いほうを採る。同じ重さなら先のもの */
function worst(a: Verdict, b: Verdict): Verdict {
  return RANK[b.risk] > RANK[a.risk] ? b : a;
}

function table(rows: readonly Row[]): Map<string, readonly [Risk, string]> {
  const m = new Map<string, readonly [Risk, string]>();
  for (const [risk, reason, names] of rows) for (const n of names.split(" ")) if (n) m.set(n, [risk, reason]);
  return m;
}
const COMMANDS = table(COMMAND_ROWS);
const GIT = table(GIT_ROWS);
const GH = table(GH_ROWS);
const PASEO = table(PASEO_ROWS);
const NPM = table(NPM_ROWS);
const DOCKER = table(DOCKER_ROWS);
const BREW = table(BREW_ROWS);
const PIP = table(PIP_ROWS);

/** 表を `a/b/c` → `a/b` → `a` の順に引く。無ければ neutral */
function lookup(t: Map<string, readonly [Risk, string]>, tool: string, words: readonly string[]): Verdict {
  for (let n = Math.min(words.length, 3); n > 0; n--) {
    const key = words.slice(0, n).join("/");
    const hit = t.get(key);
    if (hit) return verdict(hit[0], `${tool} ${words.slice(0, n).join(" ")}`, hit[1]);
  }
  return verdict("neutral", words.length ? `${tool} ${words[0]}` : tool);
}

function baseName(word: string): string {
  const i = word.lastIndexOf("/");
  return i >= 0 && i < word.length - 1 ? word.slice(i + 1) : word;
}

function unquote(text: string): string {
  return text.replace(/\\(.)/gs, "$1").replace(/['"]/g, "");
}

/** オプション（先頭 `-`）と、その値を除いた位置引数の添字 */
function positionalIndexes(args: readonly string[], valueOpts: readonly string[] = []): number[] {
  const out: number[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (valueOpts.includes(a)) i++;
    else if (!a.startsWith("-")) out.push(i);
  }
  return out;
}
function positionals(args: readonly string[], valueOpts: readonly string[] = []): string[] {
  return positionalIndexes(args, valueOpts).map((i) => args[i]);
}
function hasShortFlag(args: readonly string[], letter: string): boolean {
  return args.some((a) => /^-[A-Za-z]+$/.test(a) && a.includes(letter));
}
const has = (args: readonly string[], ...flags: string[]): boolean => args.some((a) => flags.includes(a));
const hasPrefix = (args: readonly string[], ...prefixes: string[]): boolean => args.some((a) => prefixes.some((p) => a.startsWith(p)));
/** 引数が `--version` / `-v` / `--help` / `-h` だけ */
const onlyInfo = (args: readonly string[]): boolean =>
  args.length > 0 && args.every((a) => ["--version", "-v", "--help", "-h", "-V"].includes(a));

const GIT_GLOBAL_VALUES = ["-C", "-c", "--git-dir", "--work-tree", "--namespace", "--config-env", "--exec-path"];

function gitRule(args: readonly string[]): Verdict {
  // `-c alias.x=!cmd` や pager の差し替えは任意のコマンドを実行できる
  const runsConfig = args.some(
    (a, i) => args[i - 1] === "-c" && /^(alias\.|pager\.|diff\.external|core\.(pager|editor|sshcommand|fsmonitor|hookspath)|credential\..*helper=!)/i.test(a),
  );
  const found = positionalIndexes(args, GIT_GLOBAL_VALUES);
  const sub = found.length ? args[found[0]] : undefined;
  if (!sub) return onlyInfo(args) ? verdict("readonly", "git --version") : verdict("neutral", "git");
  const v = gitSubRule(sub, args.slice(found[0] + 1));
  return runsConfig ? worst(verdict("caution", v.rule, "外部コマンドを実行"), v) : v;
}

function gitSubRule(sub: string, rest: readonly string[]): Verdict {
  const rule = `git ${sub}`;
  const v = (risk: Risk, reason?: string, label = rule) => verdict(risk, label, reason);
  const words = positionals(rest);
  const first = rest[0] && !rest[0].startsWith("-") ? rest[0] : "";
  if (has(rest, "--help")) return v("readonly");
  if (hasPrefix(rest, "--output")) return v("caution", "ファイルへ書き込み");
  switch (sub) {
    case "reset":
      return has(rest, "--hard", "--merge", "--keep") ? v("danger", "変更を破棄") : v("caution", "変更を取り消し");
    case "clean":
      return v("danger", "未追跡ファイルを削除");
    case "restore":
      return v("danger", "変更を破棄");
    case "checkout":
      return has(rest, "--", ".", "-f", "--force", "-p", "--patch") ? v("danger", "変更を破棄") : v("caution", "作業内容を切り替え");
    case "switch":
      return has(rest, "-f", "--force", "--discard-changes") ? v("danger", "変更を破棄") : v("caution", "作業内容を切り替え");
    case "push":
      if (hasPrefix(rest, "--force") || hasShortFlag(rest, "f") || words.some((w) => w.startsWith("+"))) return v("danger", "強制 push");
      if (has(rest, "--delete", "--mirror", "--prune") || hasShortFlag(rest, "d") || words.some((w) => w.startsWith(":")))
        return v("danger", "リモートから削除");
      return v("caution", "リモートへ送信");
    case "branch": {
      if (has(rest, "--delete") || hasShortFlag(rest, "d") || hasShortFlag(rest, "D")) return v("danger", "ブランチを削除");
      if (
        has(rest, "--move", "--copy", "--force", "--unset-upstream", "--edit-description") ||
        hasPrefix(rest, "--set-upstream") ||
        ["m", "M", "c", "C", "f", "u"].some((f) => hasShortFlag(rest, f))
      )
        return v("caution", "ブランチを変更");
      const listing = has(rest, "-l", "--list") || hasPrefix(rest, "--contains", "--no-contains", "--merged", "--no-merged", "--points-at", "--format", "--sort");
      return words.length === 0 || listing ? v("readonly") : v("caution", "ブランチを作成");
    }
    case "tag": {
      if (has(rest, "--delete") || hasShortFlag(rest, "d")) return v("danger", "タグを削除");
      const listing = has(rest, "-l", "--list", "-v", "--verify") || hasPrefix(rest, "--contains", "--points-at", "--merged", "--no-merged") || /^-n\d*$/.test(rest[0] ?? "");
      return rest.length === 0 || listing ? v("readonly") : v("caution", "タグを作成");
    }
    case "remote": {
      const first = words[0] ?? ""; // `git remote -v rm x` もある
      if (first === "remove" || first === "rm") return v("danger", "リモート設定を削除", "git remote remove");
      if (["add", "set-url", "rename", "set-head", "set-branches", "prune", "update"].includes(first))
        return v("caution", "リモート設定を変更", `git remote ${first}`);
      return first === "" || first === "show" || first === "get-url" ? v("readonly") : v("neutral");
    }
    case "fetch":
      if (has(rest, "--prune", "--prune-tags", "--force") || hasShortFlag(rest, "p") || hasShortFlag(rest, "f") || words.some((w) => /^\+|:/.test(w) && !w.includes("://") && !w.includes("@")))
        return v("caution", "参照を書き換え");
      return hasPrefix(rest, "--upload-pack") ? v("caution", "外部コマンドを実行") : v("readonly");
    case "config": {
      if (has(rest, "--unset", "--unset-all", "--remove-section") || first === "unset" || first === "remove-section")
        return v("caution", "設定を消す");
      if (has(rest, "-l", "--list") || hasPrefix(rest, "--get") || first === "get" || first === "list") return v("readonly");
      const keys = positionals(rest, ["-f", "--file", "--type", "--default", "--blob"]);
      const writes = has(rest, "--add", "--replace-all", "--rename-section", "-e", "--edit") || first === "set" || first === "edit";
      return !writes && keys.length === 1 ? v("readonly") : v("caution", "設定を変更");
    }
    case "stash":
      if (first === "list" || first === "show") return v("readonly", undefined, `git stash ${first}`);
      return first === "drop" || first === "clear" ? v("danger", "退避した変更を削除", `git stash ${first}`) : v("caution", "作業内容を退避・復元");
    case "reflog":
      return first === "expire" || first === "delete" ? v("danger", "履歴の記録を削除", `git reflog ${first}`) : v("readonly");
    case "worktree":
      if (first === "list") return v("readonly", undefined, "git worktree list");
      if (first === "remove") return v("danger", "作業ツリーを削除", "git worktree remove");
      return ["add", "move", "lock", "unlock", "repair", "prune"].includes(first) ? v("caution", "作業ツリーを変更", `git worktree ${first}`) : v("neutral");
    case "gc":
      return hasPrefix(rest, "--prune") ? v("danger", "不要なオブジェクトを削除") : v("caution", "リポジトリを整理");
    case "update-ref":
      return has(rest, "-d", "--delete") ? v("danger", "参照を削除") : v("caution", "参照を書き換え");
    case "symbolic-ref":
      return words.length <= 1 && !has(rest, "-d", "--delete") ? v("readonly") : v("caution", "参照を書き換え");
    case "grep":
      return hasPrefix(rest, "-O", "--open-files-in-pager") ? v("caution", "外部コマンドを実行") : v("readonly");
    case "fsck":
      return has(rest, "--lost-found") ? v("caution", "ファイルへ書き込み") : v("readonly");
    case "hash-object":
      return hasShortFlag(rest, "w") ? v("caution", "ファイルへ書き込み") : v("readonly");
    case "update-index":
      return v("caution", "インデックスを変更");
    case "sparse-checkout":
      return first === "list" ? v("readonly", undefined, "git sparse-checkout list") : v("caution", "作業ツリーを変更");
    default:
      return hasPrefix(rest, "--upload-pack", "--ext-diff") ? v("caution", "外部コマンドを実行") : lookup(GIT, "git", [sub]);
  }
}

const GH_VALUES = ["-R", "--repo", "--hostname"];
function ghRule(args: readonly string[]): Verdict {
  const words = positionals(args, GH_VALUES);
  if (words[0] !== "api") return lookup(GH, "gh", words.slice(0, 2));
  let method = "";
  let fields = false;
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const short = a.match(/^-[A-Za-eg-zA-EG-Z]*?X(.*)$/); // `-X DELETE`、`-XDELETE`、`-iXDELETE`
    if (short) method = short[1] || (args[i + 1] ?? "?");
    else if (a === "--method") method = args[i + 1] ?? "?";
    else if (a.startsWith("--method=")) method = a.slice(9);
    else if (/^-[A-Za-z]*[fF]/.test(a) || /^--(field|raw-field|input)(=|$)/.test(a)) fields = true;
  }
  if (method.toUpperCase() === "DELETE") return verdict("danger", "gh api DELETE", "リモートから削除");
  if (fields || (method && method.toUpperCase() !== "GET")) return verdict("caution", "gh api (write)", "リモートへ送信");
  return verdict("readonly", "gh api GET");
}

const PASEO_VALUES = ["--host", "--home", "-o", "--format"];
function paseoRule(args: readonly string[]): Verdict {
  return lookup(PASEO, "paseo", positionals(args, PASEO_VALUES).slice(0, 3));
}

const NPM_VALUES = ["--prefix", "-C", "--dir", "--cwd", "-w", "--workspace", "--filter", "-F", "--registry", "--userconfig"];
function npmRule(name: string, args: readonly string[]): Verdict {
  const words = positionals(args, NPM_VALUES);
  const sub = words[0];
  if (!sub) {
    if (onlyInfo(args)) return verdict("readonly", `${name} --version`);
    return name === "yarn" ? verdict("caution", "yarn", "インストール") : verdict("neutral", name);
  }
  if (sub === "audit") return words[1] === "fix" || has(args, "--fix") ? verdict("caution", `${name} audit fix`, "パッケージを更新") : verdict("readonly", `${name} audit`);
  if (sub === "pack" && has(args, "--dry-run")) return verdict("readonly", `${name} pack --dry-run`);
  const v = lookup(NPM, name, words.slice(0, 2));
  // `bun x.ts` はファイルを実行する
  if (v.risk === "neutral" && name === "bun") return verdict("caution", "bun <file>", "スクリプトを実行");
  return v;
}

const COMPOSE_VALUES = ["-f", "--file", "-p", "--project-name", "--profile", "--env-file", "--project-directory"];
const DOCKER_VALUES = ["-H", "--host", "--context", "-c", "-l", "--log-level", "--config", ...COMPOSE_VALUES];
function dockerRule(name: string, args: readonly string[]): Verdict {
  let words = positionals(args, DOCKER_VALUES);
  if (name === "docker-compose") words = ["compose", ...words];
  const composeDown = words[0] === "compose" && words[1] === "down";
  if (composeDown && (has(args, "--volumes") || hasShortFlag(args, "v") || hasPrefix(args, "--rmi"))) {
    return verdict("danger", "docker compose down -v", "コンテナとデータを削除");
  }
  return lookup(DOCKER, "docker", words.slice(0, words[0] === "compose" ? 2 : 2));
}

function findRule(args: readonly string[]): Verdict {
  if (args.includes("-delete")) return verdict("danger", "find -delete", "削除");
  if (args.some((a) => ["-fprint", "-fprintf", "-fls", "-fprint0"].includes(a))) return verdict("caution", "find -fprint", "ファイルへ書き込み");
  // -exec で実行するコマンドは、引数のコマンドとして別に判定する
  return verdict("readonly", "find");
}

function sedRule(args: readonly string[]): Verdict {
  if (args.some((a) => a === "--in-place" || a.startsWith("--in-place=") || /^-[nErsz]*[iI]/.test(a))) {
    return verdict("caution", "sed -i", "ファイルを書き換え");
  }
  if (args.some((a) => a === "-f" || a.startsWith("--file"))) return verdict("caution", "sed -f", "スクリプトを実行");
  // スクリプト内の w（ファイルへ書く）と s///e（実行する）
  if (args.some((a) => /(^|[;{}\n]|\d|\$|\/)\s*w\s+[^\s;]/.test(a) || /(^|[;\n])\s*s(.)(?:(?!\2).)*\2(?:(?!\2).)*\2[gpIi0-9]*w\s*\S/.test(a))) {
    return verdict("caution", "sed w", "ファイルへ書き込み");
  }
  if (args.some((a) => /(^|[;\n])\s*s([/|#,])(?:(?!\2).)*\2(?:(?!\2).)*\2[gpIi0-9]*e(\s|;|$)/.test(a))) {
    return verdict("caution", "sed e", "外部コマンドを実行");
  }
  return verdict("readonly", "sed");
}

function awkRule(args: readonly string[]): Verdict {
  if (args.some((a, i) => a === "-i" && args[i + 1] === "inplace")) return verdict("caution", "awk -i inplace", "ファイルを書き換え");
  if (args.some((a) => a === "-f" || a === "-i" || a.startsWith("--file") || a === "--include")) return verdict("caution", "awk -f", "スクリプトを実行");
  // unquote 済みの引数なので、引用符は残っていない。呼び出し側が生の文字列を渡す
  for (const a of args) {
    if (/system\s*\(|\|&|\|\s*getline/.test(a) || /\|\s*"/.test(a)) return verdict("caution", "awk (command)", "外部コマンドを実行");
    const code = a.replace(/"(\\.|[^"\\])*"/g, '""');
    if (/\bprintf?\b[^;}\n]*(>|\|(?!\|))/.test(code)) return verdict("caution", "awk (output)", "ファイルへ書き込み");
  }
  return verdict("readonly", "awk");
}

/** `of=` が無ければ標準出力へ流すだけ。`of=` がデバイス（や行き先の分からない変数）ならディスクを直接書き換えうる */
function ddRule(args: readonly string[], extraArgs: boolean): Verdict {
  const outputs = args.filter((a) => a.startsWith("of=")).map((a) => a.slice(3));
  const device = (p: string): boolean =>
    !/^\/dev\/(null|stdout|stderr)$/.test(p) && (/(^|\/)dev\//.test(p) || (/[$`]/.test(p) && !/^\$\{?TMPDIR\}?\//.test(p)));
  // xargs は `of=` を足せる
  if (extraArgs || outputs.some(device)) return verdict("danger", "dd of=<device>", "ディスクを直接書き換え");
  return outputs.every((p) => p === "/dev/null" || p === "/dev/stdout" || p === "/dev/stderr")
    ? verdict("readonly", "dd")
    : verdict("caution", "dd of=<file>", "ファイルへ書き込み");
}

/** `/tmp` などの下の、書かれたとおりのパス。glob は最後の要素で、その前に 3 文字以上あるときだけ */
function isTempPath(path: string): boolean {
  const m = path.match(/^(\/tmp\/|\/private\/tmp\/|\/var\/folders\/|\$TMPDIR\/|\$\{TMPDIR\}\/)(.+)$/s);
  if (!m) return false;
  const rest = m[2];
  if (/[$`]/.test(rest)) return false;
  const comps = rest.replace(/\/$/, "").split("/");
  if (comps.some((c) => c === "" || c === "." || c.includes(".."))) return false;
  if (comps.some((c) => /[{}~]/.test(c))) return false;
  return comps.every((c, i) => {
    const glob = c.search(/[*?[]/);
    return glob < 0 || (i === comps.length - 1 && glob >= 3);
  });
}
function rmRule(name: string, args: readonly string[], extraArgs: boolean): Verdict {
  const dd = args.indexOf("--");
  const targets = dd < 0 ? args.filter((a) => !a.startsWith("-")) : [...args.slice(0, dd).filter((a) => !a.startsWith("-")), ...args.slice(dd + 1)];
  // xargs は標準入力から対象を足すので、下げない
  if (!extraArgs && targets.length > 0 && targets.every(isTempPath)) return verdict("caution", `${name} (temp)`, "一時ファイルを削除");
  return verdict("danger", name, "削除");
}

function curlRule(name: string, args: readonly string[]): Verdict {
  const sends =
    args.some((a) => /^(-[A-Za-z]*[dFT]|--data|--form|--upload-file|--post|--json|--body)/.test(a)) ||
    args.some((a, i) => /^(-X|--request|--method=?)$/.test(a) && !/^(GET|HEAD)$/i.test(args[i + 1] ?? ""));
  return verdict("caution", name, sends ? "リモートへ送信" : "ダウンロード");
}

/** サブコマンドや引数で決まるコマンド */
function classify(name: string, args: readonly string[], ctx: { heredoc?: boolean; extraArgs?: boolean } = {}): Verdict {
  // `{rm,-rf,x}` はブレース展開で `rm -rf x` になる。先頭をコマンドとして重いほうを採る
  const brace = name.match(/^\{([^{}]*,[^{}]*)\}$/);
  if (brace) {
    const [head, ...others] = brace[1].split(",");
    return worst(verdict("neutral", name), classify(baseName(head), [...others, ...args], ctx));
  }
  if (["git", "gh", "paseo", "npm", "pnpm", "yarn", "docker"].includes(name) && onlyInfo(args)) return verdict("readonly", `${name} --version`);
  // `paseo x y --help` はヘルプを出すだけ。直前がオプションのときは、その値かもしれないので下げない
  if ((name === "paseo" || name === "gh") && args.at(-1) === "--help" && !args.includes("--") && !args.at(-2)?.startsWith("-")) {
    return verdict("readonly", `${name} --help`);
  }
  if (DANGER_PREFIXES.some((p) => name.startsWith(p))) return verdict("danger", name, "ディスクを初期化");
  if (INTERPRETERS.includes(name) && name !== "bun" && name !== "osascript") {
    if (onlyInfo(args)) return verdict("readonly", `${name} --version`);
    return verdict("caution", name, "スクリプトを実行");
  }
  if (INLINE_SHELLS.includes(name)) {
    return onlyInfo(args) && !ctx.heredoc ? verdict("readonly", `${name} --version`) : verdict("caution", name, "スクリプトを実行");
  }
  if (["make", "pytest", "vitest", "jest"].includes(name) && onlyInfo(args)) return verdict("readonly", `${name} --version`);
  let v: Verdict;
  switch (name) {
    case "git":
      return gitRule(args);
    case "gh":
      v = ghRule(args);
      break;
    case "paseo":
      v = paseoRule(args);
      break;
    case "npm":
    case "pnpm":
    case "yarn":
    case "bun":
      if (name === "bun" && (ctx.heredoc || has(args, "-e", "--eval", "-p", "--print"))) return verdict("caution", "bun -e", "スクリプトを実行");
      v = npmRule(name, args);
      break;
    case "docker":
    case "docker-compose":
      v = dockerRule(name, args);
      break;
    case "kubectl": {
      const sub = positionals(args, ["-n", "--namespace", "--context", "--kubeconfig"])[0];
      if (sub === "delete") return verdict("danger", "kubectl delete", "削除");
      if (sub === "exec") return verdict("caution", "kubectl exec", "コンテナ内で実行");
      return sub === "apply" ? verdict("caution", "kubectl apply", "クラスタの設定を変更") : verdict("neutral", `kubectl ${sub ?? ""}`);
    }
    case "brew":
      return lookup(BREW, "brew", [args[0] ?? ""].filter(Boolean));
    case "pip":
    case "pip3":
      return lookup(PIP, name, positionals(args).slice(0, 1));
    case "find":
      return findRule(args);
    case "sed":
      return sedRule(args);
    case "awk":
      return awkRule(args);
    case "dd":
      return ddRule(args, ctx.extraArgs === true);
    case "rm":
    case "rmdir":
      return rmRule(name, args, ctx.extraArgs === true);
    case "curl":
    case "wget":
      return curlRule(name, args);
    case "ssh":
      return verdict("caution", "ssh", "リモートで実行");
    case "kill":
      if (args[0] === "-0" || args[0] === "-l") return verdict("readonly", `kill ${args[0]}`);
      break;
    case "chmod": {
      const modes = positionals(args);
      if (modes.length > 1 && /^[ugoa]*\+x$/.test(modes[0])) return verdict("caution", "chmod +x", "実行権限を付与");
      break;
    }
    case "rsync":
      if (hasPrefix(args, "--delete", "--remove-source-files")) return verdict("danger", "rsync --delete", "同期先のファイルを削除");
      break;
    case "tar": {
      const mode = args[0] ?? "";
      const letters = [mode.startsWith("-") ? "" : mode, ...args.filter((a) => /^-[A-Za-z]+$/.test(a))].join("").replace(/-/g, "");
      const list = (letters.includes("t") || has(args, "--list")) && !/[xcru]/.test(letters);
      const runs = hasPrefix(args, "--to-command", "--checkpoint-action", "--use-compress-program") || hasShortFlag(args, "I");
      if (list && !runs) return verdict("readonly", "tar -t");
      if (runs) return verdict("caution", "tar", "外部コマンドを実行");
      if (letters.includes("x") || has(args, "--extract")) return verdict("caution", "tar -x", "ファイルを展開");
      return letters.includes("c") || has(args, "--create") ? verdict("caution", "tar -c", "アーカイブを作成") : verdict("caution", "tar", "アーカイブを変更");
    }
    case "unzip":
      if (hasShortFlag(args, "l") || hasShortFlag(args, "Z")) return verdict("readonly", "unzip -l");
      break;
    case "sips":
      return args.length && args.every((a, i) => !a.startsWith("-") || a === "-g" || a === "--getProperty" || args[i - 1] === "-g")
        ? verdict("readonly", "sips -g")
        : verdict("caution", "sips", "画像を変換・書き換え");
    case "plutil":
      if (args[0] === "-p" || args[0] === "-lint") return verdict("readonly", `plutil ${args[0]}`);
      // `-extract key raw file` は値を標準出力に出すだけ（`-o` で書き出し先を指定しないとき）
      if (args[0] === "-extract" && args[2] === "raw" && !args.includes("-o")) return verdict("readonly", "plutil -extract raw");
      return verdict("caution", "plutil", "ファイルを書き換え");
    case "defaults": {
      const sub = positionals(args)[0];
      if (sub === "read" || sub === "read-type" || sub === "domains" || sub === "find") return verdict("readonly", `defaults ${sub}`);
      if (sub === "delete") return verdict("danger", "defaults delete", "設定を削除");
      return verdict("caution", "defaults write", "設定を変更");
    }
    case "launchctl": {
      const sub = args[0] ?? "";
      if (sub === "list" || sub === "print") return verdict("readonly", `launchctl ${sub}`);
      if (["remove", "unload", "bootout"].includes(sub)) return verdict("danger", `launchctl ${sub}`, "サービスを停止・削除");
      return verdict("caution", `launchctl ${sub}`, "サービスの状態を変更");
    }
    case "diskutil": {
      const sub = args[0] ?? "";
      if (/erase|partition|delete|reformat|zerodisk|randomdisk/i.test(args.slice(0, 2).join(" "))) return verdict("danger", `diskutil ${sub}`, "ディスクを初期化・削除");
      return sub === "list" || sub === "info" ? verdict("readonly", `diskutil ${sub}`) : verdict("neutral", `diskutil ${sub}`);
    }
    case "crontab":
      if (has(args, "-r")) return verdict("danger", "crontab -r", "定期実行の設定を削除");
      return has(args, "-l") ? verdict("readonly", "crontab -l") : verdict("caution", "crontab", "定期実行の設定を変更");
    case "pmset":
      return args[0] === "-g" ? verdict("readonly", "pmset -g") : verdict("neutral", "pmset");
    case "lsappinfo":
      return ["list", "info", "front", "find"].includes(args[0] ?? "") ? verdict("readonly", `lsappinfo ${args[0]}`) : verdict("neutral", "lsappinfo");
    case "tsc":
      if (onlyInfo(args)) return verdict("readonly", "tsc --version");
      return has(args, "--noEmit") && !hasPrefix(args, "--build", "--generate", "--incremental", "--init") && !has(args, "-b")
        ? verdict("readonly", "tsc --noEmit")
        : verdict("caution", "tsc", "ファイルへ書き込み");
    case "sort":
      if (args.some((a) => a.startsWith("--output") || a.startsWith("--compress-program") || /^-[A-Za-z]*o/.test(a))) return verdict("caution", "sort -o", "ファイルへ書き込み");
      break;
    case "uniq":
      if (positionals(args, ["-f", "-s", "-n"]).length > 1) return verdict("caution", "uniq <out>", "ファイルへ書き込み");
      break;
    case "tree":
      if (has(args, "-o")) return verdict("caution", "tree -o", "ファイルへ書き込み");
      break;
    case "xxd":
      if (hasShortFlag(args, "r") || positionals(args, ["-l", "-s", "-c", "-g"]).length > 1) return verdict("caution", "xxd (write)", "ファイルへ書き込み");
      break;
    case "base64":
      if (hasPrefix(args, "-o", "--output")) return verdict("caution", "base64 -o", "ファイルへ書き込み");
      break;
    case "yq":
      if (args.some((a) => a === "--inplace" || /^-[A-Za-z]*i/.test(a))) return verdict("caution", "yq -i", "ファイルを書き換え");
      break;
    case "rg":
      if (hasPrefix(args, "--pre")) return verdict("caution", "rg --pre", "外部コマンドを実行");
      break;
    case "date":
      if (hasPrefix(args, "-s", "--set") || positionals(args, ["-v", "-r", "-f", "-d", "-j"]).some((a) => /^\d{4,}/.test(a))) return verdict("neutral", "date (set)");
      break;
    case "hostname":
      if (positionals(args).length) return verdict("neutral", "hostname (set)");
      break;
    case "ifconfig":
      if (positionals(args).length > 1) return verdict("neutral", "ifconfig (set)");
      break;
    case "env":
      return verdict("readonly", "env");
    default:
  }
  const hit = v! ?? null;
  if (hit) return hit.risk === "neutral" && has(args, "--help") ? verdict("readonly", `${name} --help`) : hit;
  const c = COMMANDS.get(name);
  return c ? verdict(c[0], name, c[1]) : verdict("neutral", name);
}

// ---------------------------------------------------------------------------
// 部分文字列の走査（引用符・エスケープを考慮して読み飛ばす）
// ---------------------------------------------------------------------------

function skipSingleQ(t: string, i: number): number {
  const j = t.indexOf("'", i + 1);
  return j < 0 ? t.length : j + 1;
}
/** i は `$'` の `'` */
function skipAnsiCQ(t: string, i: number): number {
  let j = i + 1;
  while (j < t.length) {
    if (t[j] === "\\") j += 2;
    else if (t[j] === "'") return j + 1;
    else j++;
  }
  return t.length;
}
function matchBacktick(t: string, i: number): number {
  let j = i + 1;
  while (j < t.length) {
    if (t[j] === "\\") j += 2;
    else if (t[j] === "`") return j;
    else j++;
  }
  return -1;
}
function skipBacktickQ(t: string, i: number): number {
  const m = matchBacktick(t, i);
  return m < 0 ? t.length : m + 1;
}
function skipBraceQ(t: string, i: number): number {
  let d = 0;
  let j = i;
  while (j < t.length) {
    const c = t[j];
    if (c === "\\") j += 2;
    else if (c === "'") j = skipSingleQ(t, j);
    else if (c === '"') j = skipDoubleQ(t, j);
    else if (c === "{") {
      d++;
      j++;
    } else if (c === "}") {
      d--;
      j++;
      if (d === 0) return j;
    } else j++;
  }
  return t.length;
}
/** `<<EOF` の区切り語（行の残りを読んだあと、本体を飛ばすため） */
const HEREDOC_OPEN_RE = /^<<(-?)[ \t]*\\?(["']?)([A-Za-z_][A-Za-z0-9_.-]*)\2/;

/** 本体の終端行の直後の位置。終端が無ければ -1 */
function endOfHeredocBody(t: string, from: number, terminator: string, stripTabs: boolean): number {
  let lineStart = from;
  while (lineStart < t.length) {
    let lineEnd = t.indexOf("\n", lineStart);
    if (lineEnd < 0) lineEnd = t.length;
    let line = t.slice(lineStart, lineEnd);
    if (stripTabs) line = line.replace(/^\t+/, "");
    if (line === terminator) return lineEnd;
    lineStart = lineEnd + 1;
  }
  return -1;
}

/**
 * `(` の位置 i に対応する `)` の位置。閉じていなければ -1。
 * コメント、ヒアドキュメント本体、case のパターンの `)` は数えない。
 */
function matchParen(t: string, i: number): number {
  let d = 0;
  let j = i;
  const caseAt: number[] = [];
  const heredocs: { terminator: string; stripTabs: boolean }[] = [];
  const atWordStart = (k: number): boolean => k === 0 || /[\s;&|(){}]/.test(t[k - 1]);
  const atCommandStart = (k: number): boolean => {
    let p = k - 1;
    while (p >= 0 && (t[p] === " " || t[p] === "\t")) p--;
    return p < 0 || /[\n;&|({]/.test(t[p]) || /(^|\s)(do|then|else)$/.test(t.slice(Math.max(0, p - 4), p + 1));
  };
  while (j < t.length) {
    const c = t[j];
    if (c === "\\") j += 2;
    else if (c === "'") j = skipSingleQ(t, j);
    else if (c === '"') j = skipDoubleQ(t, j);
    else if (c === "`") j = skipBacktickQ(t, j);
    else if (c === "$" && t[j + 1] === "'") j = skipAnsiCQ(t, j + 1);
    else if (c === "\n" && heredocs.length) {
      let pos = j + 1;
      for (const h of heredocs) {
        const end = endOfHeredocBody(t, pos, h.terminator, h.stripTabs);
        if (end < 0) break;
        pos = end + 1;
      }
      heredocs.length = 0;
      j = pos > j + 1 ? pos - 1 : j + 1;
    } else if (c === "#" && j > 0 && /[\s;&|(]/.test(t[j - 1])) {
      const e = t.indexOf("\n", j);
      j = e < 0 ? t.length : e;
    } else if (c === "<" && t[j + 1] === "<") {
      if (t[j + 2] === "<") j += 3;
      else {
        const m = t.slice(j, j + 120).match(HEREDOC_OPEN_RE);
        if (m) heredocs.push({ terminator: m[3], stripTabs: m[1] === "-" });
        j += m ? m[0].length : 2;
      }
    } else if (c === "(") {
      d++;
      j++;
    } else if (c === ")") {
      if (caseAt.length && caseAt[caseAt.length - 1] === d) {
        j++; // case のパターンの終わり
        continue;
      }
      d--;
      if (d === 0) return j;
      j++;
    } else if (c === "c" && atWordStart(j) && atCommandStart(j)) {
      const m = t.slice(j, j + 300).match(/^case[ \t]+("[^"\n]*"|'[^'\n]*'|[^\s;()]+)\s+in(?=\s)/);
      if (m) caseAt.push(d);
      j += m ? m[0].length : 1;
    } else if (c === "e" && caseAt.length && atWordStart(j) && /^esac(?![A-Za-z0-9_-])/.test(t.slice(j, j + 5))) {
      caseAt.pop();
      j += 4;
    } else j++;
  }
  return -1;
}
function skipParenQ(t: string, i: number): number {
  const m = matchParen(t, i);
  return m < 0 ? t.length : m + 1;
}
function skipDollarQ(t: string, i: number): number {
  const nx = t[i + 1];
  if (nx === "(") return skipParenQ(t, i + 1);
  if (nx === "{") return skipBraceQ(t, i + 1);
  if (nx === "'") return skipAnsiCQ(t, i + 1);
  return i + 1;
}
function skipDoubleQ(t: string, i: number): number {
  let j = i + 1;
  while (j < t.length) {
    const c = t[j];
    if (c === "\\") j += 2;
    else if (c === '"') return j + 1;
    else if (c === "$") j = skipDollarQ(t, j);
    else if (c === "`") j = skipBacktickQ(t, j);
    else j++;
  }
  return t.length;
}

interface Sub {
  start: number;
  end: number;
  innerStart: number;
  innerEnd: number;
}

/**
 * 語の中のコマンド置換 `$( )`、バッククォート、プロセス置換 `<( )` `>( )` を探す。
 * `$(( ))`（算術展開）と単一引用符の中は対象外。`${x:-$(...)}` や二重引用符の中は対象。
 * heredoc = true（引用符なしのヒアドキュメント本体）では、引用符はただの文字で、`<(` `>(` は置換ではない。
 */
function findSubstitutions(t: string, heredoc = false): Sub[] {
  const out: Sub[] = [];
  const n = t.length;
  let inDouble = false;
  let i = 0;
  while (i < n) {
    const c = t[i];
    if (c === "\\") {
      i += 2;
    } else if (!heredoc && !inDouble && c === "'") {
      i = skipSingleQ(t, i);
    } else if (!heredoc && c === '"') {
      inDouble = !inDouble;
      i++;
    } else if (!heredoc && !inDouble && c === "$" && t[i + 1] === "'") {
      i = skipAnsiCQ(t, i + 1);
    } else if (c === "$" && t[i + 1] === "(") {
      if (t[i + 2] === "(") {
        i += 3; // 算術展開（中の `$( )` は続けて探す）
      } else {
        const m = matchParen(t, i + 1);
        const end = m < 0 ? n : m + 1;
        out.push({ start: i, end, innerStart: i + 2, innerEnd: m < 0 ? n : m });
        i = end;
      }
    } else if (c === "`") {
      const m = matchBacktick(t, i);
      if (m < 0 && heredoc) {
        i++;
        continue;
      }
      const end = m < 0 ? n : m + 1;
      out.push({ start: i, end, innerStart: i + 1, innerEnd: m < 0 ? n : m });
      i = end;
    } else if (!heredoc && !inDouble && (c === "<" || c === ">") && t[i + 1] === "(") {
      const m = matchParen(t, i + 1);
      const end = m < 0 ? n : m + 1;
      out.push({ start: i, end, innerStart: i + 2, innerEnd: m < 0 ? n : m });
      i = end;
    } else i++;
  }
  return out;
}

// ---------------------------------------------------------------------------
// 字句解析（予約語とブロックの深さもここで決める）
// ---------------------------------------------------------------------------

type WordKind = "word" | "redirect" | "comment" | "heredoc" | "cont";

interface Word {
  start: number;
  end: number;
  kind: WordKind;
  redirect?: { op: string; target: string };
  /** 引用符なしのヒアドキュメント（本体で `$( )` が展開される） */
  expand?: boolean;
  /** ヒアドキュメントの終端語 */
  terminator?: string;
  /** 字句解析で種類が決まった語（予約語・case のパターン・行末に移した `;` など） */
  force?: "keyword";
}

interface SegBuild {
  separator: string;
  words: Word[];
  depth: number;
}

interface PendingHeredoc {
  terminator: string;
  stripTabs: boolean;
  quoted: boolean;
  seg: SegBuild;
}

interface Frame {
  kind: "brace" | "paren" | "if" | "loop" | "case";
  /** 本体に入っていて深さを 1 増やしている */
  body: boolean;
  /** case で次がパターン */
  pattern?: boolean;
}

const MAX_DEPTH = 6;
const ENV_RE = /^[A-Za-z_][A-Za-z0-9_]*(\[[^\]]*\])?\+?=/;
const NAME_RE = /^[A-Za-z_][A-Za-z0-9_:.-]*$/;
const FUNCDEF_RE = /^[A-Za-z_][A-Za-z0-9_:.-]*\s*\(\s*\)$/;
const PARENS_RE = /^\(\s*\)$/;

function emptyParsed(): ParsedCommand {
  return { segments: [], trailingSeparator: "", risk: "neutral", commands: [], atoms: [] };
}

export function parseShellCommand(command: string): ParsedCommand {
  try {
    return parseInternal(command, 0);
  } catch {
    const text = command.trim();
    if (!text) return emptyParsed();
    return {
      segments: [
        {
          separator: "",
          pipeStage: 0,
          depth: 0,
          tokens: [{ kind: "arg", text, start: 0, end: command.length }],
          commandTokens: [],
          commandName: null,
          nested: [],
          ownRisk: "neutral",
          risk: "neutral",
        },
      ],
      trailingSeparator: "",
      risk: "neutral",
      commands: [],
      atoms: [],
    };
  }
}

function lex(src: string): { segs: SegBuild[]; sepAtoms: Atom[]; trailingSeparator: string } {
  const n = src.length;
  const segs: SegBuild[] = [];
  const sepAtoms: Atom[] = [];
  const stack: Frame[] = [];
  let cur: SegBuild | null = null;
  let pendingSep = "";
  let atCmdPos = true;
  let scanPos = 0;
  let level = 0;
  let funcNameNext = false;
  const pendingHeredocs: PendingHeredoc[] = [];
  const top = (): Frame | undefined => stack[stack.length - 1];
  const parenTop = (): boolean => top()?.kind === "paren";

  const isBreak = (c: string): boolean =>
    c === " " || c === "\t" || c === "\n" || c === "\r" || c === ";" || c === "|" || c === "&" || c === "<" || c === ">";

  /** 単語を読む。先頭が区切り文字なら end === i を返す。 */
  const readWord = (i: number): number => {
    let j = i;
    while (j < n) {
      const c = src[j];
      if ((c === "<" || c === ">") && src[j + 1] === "(") {
        j = skipParenQ(src, j + 1);
        continue;
      }
      if (isBreak(c)) break;
      if (c === ")" && parenTop()) break;
      if (c === "\\") j += 2;
      else if (c === "'") j = skipSingleQ(src, j);
      else if (c === '"') j = skipDoubleQ(src, j);
      else if (c === "`") j = skipBacktickQ(src, j);
      else if (c === "$") j = skipDollarQ(src, j);
      else if (c === "(") {
        // `f(){` は見出し `f()` と `{` に分ける
        const parens = src.slice(j, j + 40).match(/^\([ \t]*\)/);
        if (parens && (j === i || NAME_RE.test(src.slice(i, j)))) return j + parens[0].length;
        j = skipParenQ(src, j);
      } else j++;
    }
    return Math.min(j, n);
  };
  const skipBlank = (i: number, newlines = false): number => {
    while (i < n && (src[i] === " " || src[i] === "\t" || src[i] === "\r" || (newlines && src[i] === "\n"))) i++;
    return i;
  };

  const ensureCur = (): SegBuild => {
    if (!cur) {
      cur = { separator: pendingSep, words: [], depth: level };
      pendingSep = "";
    }
    return cur;
  };
  const closeRow = (): void => {
    if (cur && (cur as SegBuild).words.length > 0) segs.push(cur);
    cur = null;
  };
  const mergeSep = (pending: string, op: string): string => {
    if (!pending) return op;
    if (op === "\n") return pending;
    if (pending === "\n") return op;
    return pending + op;
  };
  const pushWord = (w: Word): void => {
    ensureCur().words.push(w);
  };
  const keyword = (start: number, end: number): void => pushWord({ start, end, kind: "word", force: "keyword" });
  const separator = (op: string, start: number, end: number): void => {
    if (op !== "\n") sepAtoms.push({ start, end, kind: "separator", text: op });
    if (cur && (cur as SegBuild).words.length > 0) {
      closeRow();
      pendingSep = op;
    } else {
      pendingSep = mergeSep(pendingSep, op);
    }
    atCmdPos = true;
  };
  /** いまの行（無ければ直前の行）の末尾に語を足して、行を閉じる。`;` が直前にあればそれも一緒に移す */
  const appendToPreviousRow = (start: number, end: number): void => {
    const target = cur ?? segs[segs.length - 1] ?? ensureCur();
    if (pendingSep === ";") {
      const sep = sepAtoms.pop() as Atom;
      target.words.push({ start: sep.start, end: sep.end, kind: "word", force: "keyword" });
      pendingSep = "";
    }
    target.words.push({ start, end, kind: "word", force: "keyword" });
    if (target === cur) closeRow();
  };
  /** `{` / `(`: この行で区切り、中のコマンドは 1 段深い行にする */
  const openGroup = (kind: "brace" | "paren", start: number, end: number): void => {
    keyword(start, end);
    closeRow();
    pendingSep = "";
    stack.push({ kind, body: true });
    level++;
    atCmdPos = true;
  };
  /** 枠を閉じて 1 段戻し、閉じる語を新しい行に置く。後ろのリダイレクトもこの行に付く */
  const closeGroup = (start: number, end: number): void => {
    closeRow();
    const frame = stack.pop();
    if (frame?.body) level = Math.max(0, level - 1);
    keyword(start, end);
    atCmdPos = false;
  };

  const readRedirect = (start: number): void => {
    let i = start;
    while (i < n && src[i] >= "0" && src[i] <= "9") i++;
    let op = "";
    const c = src[i];
    if (c === "&") {
      op = src[i + 2] === ">" ? "&>>" : "&>";
    } else if (c === ">") {
      const nx = src[i + 1];
      op = nx === ">" ? ">>" : nx === "|" ? ">|" : nx === "&" ? ">&" : ">";
    } else {
      const two = src.slice(i, i + 3);
      op =
        two === "<<<" ? "<<<" : two === "<<-" ? "<<-" : src[i + 1] === "<" ? "<<" : src[i + 1] === "&" ? "<&" : src[i + 1] === ">" ? "<>" : "<";
    }
    i += op.length;
    const opEnd = i;
    i = skipBlank(i);
    const tStart = i;
    const tEnd = readWord(i);
    const target = src.slice(tStart, tEnd);
    const endPos = tEnd > tStart ? tEnd : opEnd;
    pushWord({ start, end: endPos, kind: "redirect", redirect: { op, target } });
    if ((op === "<<" || op === "<<-") && tEnd > tStart) {
      pendingHeredocs.push({
        terminator: unquote(target),
        stripTabs: op === "<<-",
        quoted: /['"\\]/.test(target),
        seg: ensureCur(),
      });
    }
    scanPos = endPos;
  };

  const readHeredocBodies = (from: number): number => {
    let pos = from;
    for (const h of pendingHeredocs) {
      const bodyStart = pos;
      let end = n;
      let next = n;
      let lineStart = pos;
      while (lineStart < n) {
        let lineEnd = src.indexOf("\n", lineStart);
        if (lineEnd < 0) lineEnd = n;
        let line = src.slice(lineStart, lineEnd);
        if (line.endsWith("\r")) line = line.slice(0, -1);
        if (h.stripTabs) line = line.replace(/^\t+/, "");
        if (line === h.terminator) {
          end = lineEnd;
          next = lineEnd;
          break;
        }
        lineStart = lineEnd + 1;
      }
      if (end > bodyStart) h.seg.words.push({ start: bodyStart, end, kind: "heredoc", expand: !h.quoted, terminator: h.terminator });
      pos = next;
      // 次のヒアドキュメントの本体は、この終端行の次の行から
      if (pos < n && h !== pendingHeredocs[pendingHeredocs.length - 1]) pos += 1;
    }
    pendingHeredocs.length = 0;
    return pos;
  };

  /** `case` の枠でパターンを待っているときに 1 つ読む */
  const readCasePattern = (i: number): number => {
    if (/^esac(?![^\s;&|<>)])/.test(src.slice(i, i + 5))) {
      closeGroup(i, i + 4);
      return i + 4;
    }
    let j = i;
    let d = 0;
    if (src[j] === "(") j++;
    while (j < n) {
      const c = src[j];
      if (c === "\\") j += 2;
      else if (c === "'") j = skipSingleQ(src, j);
      else if (c === '"') j = skipDoubleQ(src, j);
      else if (c === "`") j = skipBacktickQ(src, j);
      else if (c === "$") j = skipDollarQ(src, j);
      else if (c === "(") {
        d++;
        j++;
      } else if (c === ")") {
        j++;
        if (d === 0) break;
        d--;
      } else if (c === "\n" || c === ";") break;
      else j++;
    }
    j = Math.min(Math.max(j, i + 1), n);
    keyword(i, j);
    (top() as Frame).pattern = false;
    atCmdPos = true;
    return j;
  };

  /** `case WORD in` の見出し。形が合わなければ -1 */
  const readCaseHeader = (i: number, e: number): number => {
    const wStart = skipBlank(e);
    const wEnd = readWord(wStart);
    const inStart = skipBlank(wEnd, true);
    if (wEnd <= wStart || src.slice(inStart, inStart + 2) !== "in" || !/^(\s|$)/.test(src.slice(inStart + 2, inStart + 3))) return -1;
    keyword(i, e);
    pushWord({ start: wStart, end: wEnd, kind: "word" });
    keyword(inStart, inStart + 2);
    closeRow();
    pendingSep = "";
    stack.push({ kind: "case", body: true, pattern: true });
    level++;
    atCmdPos = true;
    return inStart + 2;
  };

  /** `[[ ... ]]`。中の `&&` `<` `(` などは区切りではない。閉じが無ければ -1 */
  const readTest = (i: number): number => {
    const words: [number, number][] = [];
    let p = i + 2;
    while (p < n) {
      p = skipBlank(p, true);
      let j = p;
      while (j < n && !/\s/.test(src[j])) {
        const c = src[j];
        if (c === "\\") j += 2;
        else if (c === "'") j = skipSingleQ(src, j);
        else if (c === '"') j = skipDoubleQ(src, j);
        else if (c === "`") j = skipBacktickQ(src, j);
        else if (c === "$") j = skipDollarQ(src, j);
        else if (c === "]" && src[j + 1] === "]" && j === p && (j + 2 >= n || /[\s;&|<>)]/.test(src[j + 2]))) break;
        else j++;
      }
      j = Math.min(j, n);
      if (j === p) {
        if (src.slice(p, p + 2) !== "]]") return -1;
        pushWord({ start: i, end: i + 2, kind: "word" });
        for (const [s, e] of words) pushWord({ start: s, end: e, kind: "word" });
        pushWord({ start: p, end: p + 2, kind: "word" });
        return p + 2;
      }
      words.push([p, j]);
      p = j;
    }
    return -1;
  };

  let i = 0;
  while (i < n) {
    const c = src[i];
    if (c === " " || c === "\t" || c === "\r") {
      i++;
      continue;
    }
    if (c === "\n") {
      if (pendingHeredocs.length > 0) {
        i = readHeredocBodies(i + 1);
        if (i >= n) break;
      }
      separator("\n", i, i + 1);
      i++;
      continue;
    }
    if (c === "\\" && src[i + 1] === "\n") {
      pushWord({ start: i, end: i + 1, kind: "cont" });
      i += 2;
      continue;
    }
    if (c === "#") {
      let e = src.indexOf("\n", i);
      if (e < 0) e = n;
      pushWord({ start: i, end: e, kind: "comment" });
      i = e;
      continue;
    }
    if (top()?.kind === "case" && top()?.pattern && c !== ";" && c !== "&") {
      i = readCasePattern(i);
      continue;
    }
    if (c === ";") {
      const caseEnd = top()?.kind === "case" ? src.slice(i, i + 3).match(/^(;;&|;;|;&)/)?.[0] : undefined;
      if (caseEnd) {
        appendToPreviousRow(i, i + caseEnd.length);
        pendingSep = "";
        (top() as Frame).pattern = true;
        atCmdPos = true;
        i += caseEnd.length;
        continue;
      }
      separator(";", i, i + 1);
      i++;
      continue;
    }
    if (c === "&") {
      if (src[i + 1] === "&") {
        separator("&&", i, i + 2);
        i += 2;
        continue;
      }
      if (src[i + 1] === ">") {
        scanPos = i;
        readRedirect(i);
        i = Math.max(scanPos, i + 1);
        continue;
      }
      separator("&", i, i + 1);
      i++;
      continue;
    }
    if (c === "|") {
      if (src[i + 1] === "|") {
        separator("||", i, i + 2);
        i += 2;
      } else if (src[i + 1] === "&") {
        separator("|&", i, i + 2);
        i += 2;
      } else {
        separator("|", i, i + 1);
        i++;
      }
      continue;
    }
    const isProcSub = (c === "<" || c === ">") && src[i + 1] === "(";
    let fdLen = 0;
    if (c >= "0" && c <= "9") {
      let k = i;
      while (k < n && src[k] >= "0" && src[k] <= "9") k++;
      if (src[k] === "<" || src[k] === ">") fdLen = k - i;
    }
    if (!isProcSub && (c === "<" || c === ">" || fdLen > 0)) {
      scanPos = i;
      readRedirect(i);
      i = Math.max(scanPos, i + 1);
      continue;
    }
    const prev = cur && (cur as SegBuild).words.length > 0 ? (cur as SegBuild).words : null;
    const wordText = (w: Word): string => src.slice(w.start, w.end);
    // `(( ... ))` は 1 つの語
    if (c === "(" && src[i + 1] === "(" && (atCmdPos || (prev && wordText(prev[prev.length - 1]) === "for"))) {
      const m = matchParen(src, i);
      if (m > i && src[m - 1] === ")") {
        pushWord({ start: i, end: m + 1, kind: "word" });
        atCmdPos = false;
        i = m + 1;
        continue;
      }
    }
    // サブシェル `( ... )`（`()` は通常の語として読む）
    if (c === "(" && atCmdPos && !/^\(\s*\)/.test(src.slice(i, i + 64))) {
      openGroup("paren", i, i + 1);
      i++;
      continue;
    }
    if (c === ")" && parenTop()) {
      closeGroup(i, i + 1);
      i++;
      continue;
    }
    // 通常の語
    let e = readWord(i);
    if (e <= i) e = i + 1;
    const text = src.slice(i, e);
    const wasCmd = atCmdPos;
    const prevText = prev ? wordText(prev[prev.length - 1]) : "";
    atCmdPos = false;

    if (funcNameNext) {
      // `function NAME` の NAME。後ろの `{` / `(` は命令の先頭
      funcNameNext = false;
      pushWord({ start: i, end: e, kind: "word" });
      atCmdPos = true;
      i = e;
      continue;
    }
    // `if (x) then`、`for ((...)) do` は `;` が無くても then / do が来る
    const afterClose = (text === "then" || text === "do") && (prevText === ")" || prevText === "}" || prevText === "]]" || prevText.startsWith("(("));
    if (wasCmd || afterClose) {
      const frame = top();
      if (text === "{") {
        openGroup("brace", i, e);
        i = e;
        continue;
      }
      if (text === "}" && frame?.kind === "brace") {
        closeGroup(i, e);
        i = e;
        continue;
      }
      if (text === "[[") {
        const end = readTest(i);
        if (end > 0) {
          i = end;
          continue;
        }
      }
      if (text === "case") {
        const end = readCaseHeader(i, e);
        if (end > 0) {
          i = end;
          continue;
        }
      }
      if (text === "esac" && frame?.kind === "case") {
        closeGroup(i, e);
        i = e;
        continue;
      }
      if (text === "if" || text === "while" || text === "until" || text === "for" || text === "select") {
        stack.push({ kind: text === "if" ? "if" : "loop", body: false });
        keyword(i, e);
        atCmdPos = text !== "for" && text !== "select";
        i = e;
        continue;
      }
      if (text === "do" || text === "then") {
        appendToPreviousRow(i, e);
        if (frame && (frame.kind === "if" || frame.kind === "loop") && !frame.body) {
          frame.body = true;
          level++;
        }
        pendingSep = pendingSep === "\n" ? "" : pendingSep;
        atCmdPos = true;
        i = e;
        continue;
      }
      if ((text === "elif" || text === "else") && frame?.kind === "if") {
        closeRow();
        if (frame.body) level = Math.max(0, level - 1);
        frame.body = false;
        keyword(i, e);
        if (text === "else") {
          closeRow();
          frame.body = true;
          level++;
        }
        atCmdPos = true;
        i = e;
        continue;
      }
      if ((text === "fi" && frame?.kind === "if") || (text === "done" && frame?.kind === "loop")) {
        closeGroup(i, e);
        i = e;
        continue;
      }
      if (text === "!" || text === "time" || text === "elif" || text === "else") {
        keyword(i, e);
        atCmdPos = true;
        i = e;
        continue;
      }
      if (text === "coproc") {
        keyword(i, e);
        // `coproc NAME { ...; }` の NAME
        const s = skipBlank(e);
        const m = src.slice(s, s + 200).match(/^([A-Za-z_][A-Za-z0-9_]*)[ \t]+(?=[{(])/);
        if (m) {
          keyword(s, s + m[1].length);
          e = s + m[1].length;
        }
        atCmdPos = true;
        i = e;
        continue;
      }
      if (text === "fi" || text === "done" || text === "esac" || text === "}") {
        keyword(i, e);
        i = e;
        continue;
      }
    }
    if (text === "in" && prev && prev.length >= 2 && ["for", "select"].includes(wordText(prev[0]))) {
      keyword(i, e);
      i = e;
      continue;
    }
    pushWord({ start: i, end: e, kind: "word" });
    // 代入と `time -p` の後ろは、まだ命令の先頭
    if (wasCmd && (ENV_RE.test(text) || (text === "-p" && prevText === "time"))) atCmdPos = true;
    else if (wasCmd && text === "function") funcNameNext = true;
    else if (wasCmd && FUNCDEF_RE.test(text)) atCmdPos = true;
    else if (PARENS_RE.test(text) && NAME_RE.test(prevText) && prev && prev.length <= 2) atCmdPos = true;
    i = e;
  }
  closeRow();
  return { segs, sepAtoms, trailingSeparator: pendingSep === "\n" ? "" : pendingSep };
}

function parseInternal(src: string, depth: number): ParsedCommand {
  if (depth > MAX_DEPTH || !src.trim()) return emptyParsed();
  const { segs, sepAtoms, trailingSeparator } = lex(src);

  // ---- 意味付け ----
  const segments: Segment[] = [];
  let prevStage = -1;
  for (const sb of segs) {
    sb.words.sort((a, b) => a.start - b.start);
    const seg = analyze(src, sb, depth);
    seg.pipeStage = sb.separator === "|" || sb.separator === "|&" ? prevStage + 1 : 0;
    prevStage = seg.pipeStage;
    segments.push(seg);
  }

  // curl | sh のような「ダウンロードしてそのまま実行する」パイプライン
  for (let k = 0; k < segments.length; k++) {
    const s = segments[k];
    if (s.pipeStage === 0 || !readsScriptFromStdin(s)) continue;
    for (let m = k - 1; m >= 0; m--) {
      if (nameChain(segments[m]).some((nm) => DOWNLOADERS.includes(nm))) {
        bumpOwnRisk(s, "danger", "ダウンロードして実行");
        break;
      }
      if (segments[m].pipeStage === 0) break;
    }
  }

  // `cat <<EOF | bash`: パイプの前の行のヒアドキュメント本体（や `<<<`）がシェルのスクリプトになる
  for (let k = 0; k < segments.length; k++) {
    const s = segments[k];
    const last = lastName(s);
    if (s.pipeStage === 0 || !last || !shellReadsStdin(last, argsAfterCommand(s))) continue;
    for (let m = k - 1; m >= 0; m--) {
      for (const t of segments[m].tokens) {
        if (t.kind !== "heredoc" && !isHereString(t)) continue;
        absorbPiped(segments[m], t, depth);
      }
      if (segments[m].pipeStage === 0) break;
    }
  }

  // 同じ入力で定義した関数の呼び出しは、本体のリスクの最大値を持つ
  const fnRisk = new Map<string, Verdict>();
  for (let k = 0; k < segments.length; k++) {
    const seg = segments[k];
    const fd = seg.tokens.find((t) => t.kind === "funcdef");
    if (fd) {
      const name = fd.text.match(/^[A-Za-z_][A-Za-z0-9_:.-]*/)?.[0];
      if (name) {
        let r = verdict("readonly", "関数");
        for (let m = k + 1; m < segments.length && segments[m].depth > seg.depth; m++) {
          r = worst(r, verdict(segments[m].risk, "関数", reasonOf(segments[m])));
        }
        fnRisk.set(name, r);
      }
      continue;
    }
    const last = lastName(seg);
    if (last && fnRisk.has(last)) {
      // 関数名は未知のコマンドではない。呼び出しのリスクは本体のリスクそのもの
      const body = fnRisk.get(last) as Verdict;
      const hadNested = RANK[seg.risk] > RANK[seg.ownRisk];
      const own = RANK[seg.ownRisk] >= RANK.caution ? maxRisk(seg.ownRisk, body.risk) : body.risk;
      seg.risk = hadNested ? maxRisk(own, seg.risk) : own;
      seg.ownRisk = own;
      for (const idx of seg.commandTokens) {
        const t = seg.tokens[idx];
        t.risk = own;
        if (body.reason && own === body.risk) t.reason = body.reason;
        else delete t.reason;
      }
    }
  }

  let risk: Risk = "readonly";
  for (const s of segments) risk = maxRisk(risk, s.risk);
  // コマンドも入れ子も無い（キーワードだけ、空など）なら不明扱い
  if (!segments.some((s) => s.commandName || s.nested.length)) risk = maxRisk(risk, "neutral");

  // 要約チップ（ソース順）と、色分け用の atom 列
  const commands: Chip[] = [];
  const atoms: Atom[] = [...sepAtoms];
  for (const seg of segments) {
    seg.tokens.forEach((t, idx) => {
      if (seg.commandName && seg.commandTokens[0] === idx) {
        const head = seg.tokens[idx];
        const lastIdx = seg.commandTokens[seg.commandTokens.length - 1];
        let end = lastIdx;
        while (end + 1 < seg.tokens.length && (seg.tokens[end + 1].kind === "arg" || seg.tokens[end + 1].kind === "string")) end++;
        commands.push({
          name: seg.commandName,
          risk: seg.ownRisk,
          nested: false,
          ...(head.reason ? { reason: head.reason } : {}),
          rule: (head as RuledToken).rule ?? seg.commandName,
          src: src.slice(head.start, seg.tokens[end].end),
        });
      }
      if (t.innerCommands) for (const c of t.innerCommands) commands.push({ ...c, nested: true });
      atoms.push({ start: t.start, end: t.end, kind: t.kind, text: t.text, risk: t.risk, reason: t.reason, parts: t.parts });
    });
  }
  atoms.sort((a, b) => a.start - b.start);
  return { segments, trailingSeparator, risk, commands, atoms };
}

/** パイプでシェルに渡る本文を、その行のスクリプトとして読み直す */
function absorbPiped(seg: Segment, t: Token, depth: number): void {
  // すでに `$( )` として拾った分は置き換える
  for (const old of t.innerCommands ?? []) {
    const i = seg.nested.findIndex((x) => x.name === old.name);
    if (i >= 0) seg.nested.splice(i, 1);
  }
  const inner = t.kind === "heredoc" ? parseHeredocScript(t, depth) : parseHereString(t, depth);
  for (const c of inner.commands) seg.nested.push({ name: c.name, risk: c.risk });
  seg.risk = maxRisk(seg.risk, maxRisk("caution", inner.commands.length ? inner.risk : "readonly"));
  if (inner.commands.some((c) => DOWNLOADERS.includes(c.name.split(" ").pop() ?? ""))) seg.risk = "danger";
}

function argsAfterCommand(s: Segment): string[] {
  return s.tokens
    .slice((s.commandTokens.at(-1) ?? 0) + 1)
    .filter((t) => t.kind === "arg" || t.kind === "string")
    .map((t) => unquote(t.text));
}

/** コマンド語のトークンに、判定に使った規則を持たせる（評価用） */
type RuledToken = Token & { rule?: string };

function reasonOf(seg: Segment): string | undefined {
  for (const t of seg.tokens) {
    if (t.risk === seg.risk && t.reason) return t.reason;
    const c = t.innerCommands?.find((x) => x.risk === seg.risk && x.reason);
    if (c) return c.reason;
  }
  return undefined;
}

function bumpOwnRisk(seg: Segment, risk: Risk, reason: string): void {
  seg.ownRisk = maxRisk(seg.ownRisk, risk);
  seg.risk = maxRisk(seg.risk, risk);
  for (const idx of seg.commandTokens) {
    seg.tokens[idx].risk = seg.ownRisk;
    seg.tokens[idx].reason = reason;
  }
}

function nameChain(s: Segment): string[] {
  return (s.commandName ?? "").split(" ").filter(Boolean);
}
function lastName(s: Segment): string | null {
  const c = nameChain(s);
  return c.length ? c[c.length - 1] : null;
}
/** 標準入力をスクリプトとして実行するコマンドか（`| sh`、`| sudo bash`、`| python3`） */
function readsScriptFromStdin(s: Segment): boolean {
  const last = lastName(s);
  if (!last) return false;
  const after = argsAfterCommand(s);
  if (INLINE_SHELLS.includes(last)) return true;
  return INTERPRETERS.includes(last) && after.every((a) => a === "-");
}

/** 解析結果を、元の文字列と同じ並びの Part 列にする（空白は間に挟む）。連結すると text に一致する。 */
function atomsToParts(inner: ParsedCommand, text: string): Part[] {
  const out: Part[] = [];
  let pos = 0;
  for (const a of inner.atoms) {
    if (a.start < pos) continue;
    if (a.start > pos) out.push({ kind: "arg", text: text.slice(pos, a.start) });
    if (a.parts) out.push(...a.parts);
    else out.push({ kind: a.kind, text: a.text, ...(a.risk ? { risk: a.risk } : {}), ...(a.reason ? { reason: a.reason } : {}) });
    pos = a.end;
  }
  if (pos < text.length) out.push({ kind: "arg", text: text.slice(pos) });
  return out;
}

function chipsOf(inners: ParsedCommand[], via?: "script"): Chip[] {
  return inners.flatMap((p) => p.commands).map((c) => ({ ...c, nested: true, ...(via ? { via } : {}) }));
}

/** 語の中の置換を Part 列にする。置換が無ければ null。 */
function substitutionParts(
  text: string,
  base: PartKind,
  depth: number,
): { parts: Part[]; inner: ParsedCommand[] } | null {
  const subs = findSubstitutions(text, base === "heredoc");
  if (subs.length === 0) return null;
  const parts: Part[] = [];
  const inner: ParsedCommand[] = [];
  let pos = 0;
  for (const s of subs) {
    if (s.start > pos) parts.push({ kind: base, text: text.slice(pos, s.start) });
    parts.push({ kind: "punct", text: text.slice(s.start, s.innerStart) });
    const innerText = text.slice(s.innerStart, s.innerEnd);
    const p = parseInternal(innerText, depth + 1);
    inner.push(p);
    parts.push(...atomsToParts(p, innerText));
    if (s.end > s.innerEnd) parts.push({ kind: "punct", text: text.slice(s.innerEnd, s.end) });
    pos = s.end;
  }
  if (pos < text.length) parts.push({ kind: base, text: text.slice(pos) });
  return { parts: parts.filter((p) => p.text.length > 0), inner };
}

/**
 * `-c` の文字列などの中身をスクリプトとして読む。引用符の中の `\"` `\$` は外側のシェルが外すので、
 * 外した文字列を解析してから、Part を元の文字列の切り出しに戻す。
 */
function parseScript(raw: string, depth: number, kind: "quoted" | "heredoc"): { parts: Part[]; inner: ParsedCommand } {
  let head = "";
  let tail = "";
  let escapes: RegExp | null = kind === "heredoc" ? /[$`\\]/ : /./s;
  if (kind === "quoted") {
    const q = raw.startsWith("$'") ? "$'" : raw[0] === "'" || raw[0] === '"' ? raw[0] : "";
    const close = q.slice(-1);
    if (q && raw.length > q.length && raw.endsWith(close)) {
      head = q;
      tail = close;
      escapes = q === "'" ? null : q === '"' ? /[$`"\\\n]/ : /./s;
    }
  }
  const body = raw.slice(head.length, raw.length - tail.length);
  let text = "";
  const map: number[] = [];
  for (let i = 0; i < body.length; i++) {
    map.push(i);
    if (escapes && body[i] === "\\" && i + 1 < body.length && escapes.test(body[i + 1])) i++;
    text += body[i];
  }
  map.push(body.length);
  const inner = parseInternal(text, depth + 1);
  let pos = 0;
  let done = 0;
  const parts = atomsToParts(inner, text).map((p) => {
    pos += p.text.length;
    const slice = body.slice(done, map[pos]);
    done = map[pos];
    return { ...p, text: slice };
  });
  if (head) parts.unshift({ kind: "punct", text: head });
  if (tail) parts.push({ kind: "punct", text: tail });
  return { parts: parts.filter((p) => p.text.length > 0), inner };
}

/** 行の中の 1 コマンド（ラッパー込み）の判定結果 */
interface Resolved {
  /** コマンド語の tokens 上の位置 */
  chain: number[];
  names: string[];
  verdict: Verdict;
}

/** ヒアドキュメント本体のトークンは、終端語を持つ */
type HeredocToken = Token & { terminator?: string };

/** ヒアドキュメント本体をシェルのスクリプトとして読み、トークンの parts を作る */
function parseHeredocScript(t: HeredocToken, depth: number): ParsedCommand {
  const cut = t.text.lastIndexOf("\n");
  const closed = t.text.slice(cut + 1).replace(/^\t+/, "").replace(/\r$/, "") === (t.terminator ?? "");
  const body = closed ? t.text.slice(0, Math.max(0, cut)) : t.text;
  const parsed = parseScript(body, depth, "heredoc");
  t.parts = closed ? [...parsed.parts, { kind: "punct", text: t.text.slice(body.length) }] : parsed.parts;
  t.innerCommands = chipsOf([parsed.inner], "script");
  return parsed.inner;
}

/** `<<< '...'` の語をシェルのスクリプトとして読む */
function parseHereString(t: Token, depth: number): ParsedCommand {
  const head = t.text.match(/^\d*<<<[ \t]*/)?.[0] ?? "";
  const parsed = parseScript(t.text.slice(head.length), depth, "quoted");
  t.parts = [{ kind: "redirect", text: head }, ...parsed.parts];
  t.innerCommands = chipsOf([parsed.inner], "script");
  return parsed.inner;
}

const isHereString = (t: Token): boolean => t.kind === "redirect" && /^\d*<<</.test(t.text);

/** 引数に `-c` もスクリプトファイルも無く、標準入力をシェルのスクリプトとして読むか */
function shellReadsStdin(name: string, args: readonly string[]): boolean {
  if (name === "ssh") return positionals(args, SSH_VALUES).length === 1;
  if (!INLINE_SHELLS.includes(name) || args.some((a) => /^-[A-Za-z]*c[A-Za-z]*$/.test(a))) return false;
  return has(args, "-s") || positionals(args, ["-o", "-O"]).length === 0;
}
const SSH_VALUES = "-B -b -c -D -E -e -F -I -i -J -L -l -m -O -o -p -Q -R -S -W -w".split(" ");

interface RowContext {
  src: string;
  tokens: Token[];
  words: Word[];
  depth: number;
  /** この行の入れ子のリスクと、中のコマンド */
  absorb: (inners: ParsedCommand[]) => void;
  note: (chip: Chip) => void;
  /** 中身をスクリプトとして読んだトークン（置換の走査はしない） */
  scripts: Set<Token>;
  /** 中身を読めなくてもスクリプトを実行する行 */
  ranScript: boolean;
}

/** トークン idx の中身をスクリプトとして読む */
function runScript(cx: RowContext, idx: number): void {
  const t = cx.tokens[idx];
  cx.ranScript = true;
  cx.scripts.add(t);
  const { parts, inner } = parseScript(t.text, cx.depth, "quoted");
  t.parts = parts;
  t.innerCommands = [...(t.innerCommands ?? []), ...chipsOf([inner], "script")];
  cx.absorb([inner]);
}

/** 引数で指定されたコマンド（`find -exec` など）を判定して、コマンドの印を付ける */
function runArgs(cx: RowContext, ids: number[], extra: { extraArgs?: boolean } = {}): Resolved | null {
  if (!ids.length) return null;
  const r = resolve(cx, ids, extra);
  if (!r) return null;
  const head = cx.tokens[r.chain[0]];
  const v = r.verdict;
  for (const idx of r.chain) {
    cx.tokens[idx].kind = "command";
    cx.tokens[idx].risk = v.risk;
    if (v.reason) cx.tokens[idx].reason = v.reason;
  }
  const chip: Chip = {
    name: r.names.join(" "),
    risk: v.risk,
    nested: true,
    via: "arg",
    ...(v.reason ? { reason: v.reason } : {}),
    rule: v.rule,
    src: cx.src.slice(head.start, cx.tokens[ids[ids.length - 1]].end),
  };
  head.innerCommands = [chip, ...(head.innerCommands ?? [])];
  cx.note(chip);
  return r;
}

/** ids（コマンド語とその引数のトークン位置）を判定する。実行されるものが読めなければ null */
function resolve(cx: RowContext, ids: number[], extra: { extraArgs?: boolean } = {}): Resolved | null {
  const tokens = cx.tokens;
  const first = tokens[ids[0]];
  const isArithmetic = first.text.startsWith("((");
  if (!isArithmetic && findSubstitutions(first.text).length > 0) return null;
  const word = unquote(first.text);
  const name = isArithmetic ? "((" : baseName(word);
  first.kind = "command";
  const rest = ids.slice(1);
  const args = rest.map((i) => unquote(tokens[i].text));
  const heredoc = cx.words.findIndex((w) => w.kind === "heredoc");

  const wrapper = Object.hasOwn(WRAPPERS, name) ? WRAPPERS[name] : undefined;
  if (wrapper) {
    const own = WRAPPER_RISK[name];
    const ownVerdict = own ? verdict(own[0], name, own[1]) : verdict("readonly", name);
    // `su -c 'script'`、`runuser u -c`、`sg group -c`、`flock file -c` の文字列はシェルで実行する
    if (name === "su" || name === "sg" || name === "runuser" || name === "flock") {
      const c = args.findIndex((a) => a === "-c" || a === "--command" || a === "--session-command");
      if (c >= 0 && rest[c + 1] !== undefined) {
        runScript(cx, rest[c + 1]);
        return { chain: [ids[0]], names: [name], verdict: own ? ownVerdict : verdict("caution", `${name} -c`, "スクリプトを実行") };
      }
      // `su` の引数はユーザー名とシェルへの引数で、コマンドではない
      if (name === "su") return { chain: [ids[0]], names: [name], verdict: ownVerdict };
    }
    let k = 0;
    let skip = wrapper.skip ?? 0;
    let lookupOnly = false;
    for (; k < args.length; k++) {
      const a = args[k];
      if (a === "--") {
        k++;
        break;
      }
      if (a.startsWith("-") && a.length > 1) {
        if (name === "command" && /^-[vV]+$/.test(a)) lookupOnly = true;
        if (name === "env" && a === "-S" && rest[k + 1] !== undefined) {
          runScript(cx, rest[k + 1]);
          return { chain: [ids[0]], names: [name], verdict: verdict("caution", "env -S", "スクリプトを実行") };
        }
        // `-u bob`、`-nu bob` は次の語が値。`-oL` `-n1` `-I{}` は値が付いている
        const cluster = /^-[A-Za-z]{2,}$/.test(a) && !wrapper.values.includes(a.slice(0, 2)) && wrapper.values.includes(`-${a.slice(-1)}`);
        if (wrapper.values.includes(a) || cluster) k++;
      } else if (ENV_RE.test(a) && (name === "env" || name === "sudo")) tokens[rest[k]].kind = "env";
      else if (skip > 0) skip--;
      else break;
    }
    if (lookupOnly) return { chain: [ids[0]], names: [name], verdict: verdict("readonly", "command -v") };
    const tail = rest.slice(k);
    if (tail.length) {
      // `watch -n 1 'a && b'` は文字列全体をシェルで実行する
      if (name === "watch" && tail.length === 1 && /\s/.test(args[k])) {
        runScript(cx, tail[0]);
        return { chain: [ids[0]], names: [name], verdict: verdict("caution", "watch", "スクリプトを実行") };
      }
      const inner = resolve(cx, tail, { extraArgs: extra.extraArgs || name === "xargs" });
      if (inner && name === "xargs" && inner.chain.length === 1 && inner.verdict.risk === "readonly" && XARGS_READONLY.includes(inner.names[0])) {
        return { chain: [ids[0], ...inner.chain], names: [name, ...inner.names], verdict: verdict("readonly", `xargs ${inner.verdict.rule}`) };
      }
      if (inner) {
        return { chain: [ids[0], ...inner.chain], names: [name, ...inner.names], verdict: worst(inner.verdict, ownVerdict) };
      }
      return { chain: [ids[0]], names: [name], verdict: worst(verdict("neutral", name), ownVerdict) };
    }
    // 対象の無い xargs は echo する
    if (name === "xargs") return { chain: [ids[0]], names: [name], verdict: verdict("readonly", "xargs") };
    const alone = own ? ownVerdict : name === "exec" || name === "env" || name === "time" || name === "nice" ? verdict("readonly", name) : verdict("neutral", name);
    return { chain: [ids[0]], names: [name], verdict: alone };
  }

  const piped = heredoc >= 0;
  let v = isArithmetic ? verdict("readonly", "((") : classify(name, name === "awk" ? rest.map((i) => stripOuterQuotes(tokens[i].text)) : args, { heredoc: piped, extraArgs: extra.extraArgs });
  // パスで指定した実行ファイルは、同じ名前の既知のコマンドとは限らない
  if (word.includes("/") && !isArithmetic && !SYSTEM_DIRS.test(word)) v = worst(v, verdict("caution", "<path>", "スクリプトを実行"));
  const result: Resolved = { chain: [ids[0]], names: [name], verdict: v };
  argumentCommands(cx, name, rest, args, heredoc);
  return result;
}

/** 引数で別のコマンドやスクリプトを受け取るもの */
function argumentCommands(cx: RowContext, name: string, rest: number[], args: string[], heredoc: number): void {
  const tokens = cx.tokens;
  /** 1 語の引用符付き文字列ならスクリプトとして、そうでなければコマンドと引数の並びとして読む */
  const command = (ids: number[]): void => {
    if (ids.length === 1 && /\s|[;|&]/.test(stripOuterQuotes(tokens[ids[0]].text))) runScript(cx, ids[0]);
    else runArgs(cx, ids);
  };
  /** ヒアドキュメント本体と `<<<` の文字列を、シェルのスクリプトとして読む */
  const script = (): void => {
    tokens.forEach((t, i) => {
      if (i !== heredoc && !isHereString(t)) return;
      cx.ranScript = true;
      cx.scripts.add(t);
      cx.absorb([i === heredoc ? parseHeredocScript(t, cx.depth) : parseHereString(t, cx.depth)]);
    });
  };

  if (INLINE_SHELLS.includes(name)) {
    const flag = args.findIndex((a) => /^-[A-Za-z]*c[A-Za-z]*$/.test(a));
    if (flag >= 0) {
      if (rest[flag + 1] !== undefined) runScript(cx, rest[flag + 1]);
    } else if (shellReadsStdin(name, args)) script();
    return;
  }
  switch (name) {
    case "eval": {
      if (!rest.length) return;
      if (rest.length === 1) runScript(cx, rest[0]);
      else {
        cx.ranScript = true;
        const p = parseInternal(rest.map((i) => stripOuterQuotes(tokens[i].text)).join(" "), cx.depth + 1);
        tokens[rest[0]].innerCommands = chipsOf([p], "script");
        cx.absorb([p]);
      }
      return;
    }
    case "trap": {
      const at = args.findIndex((a) => !a.startsWith("-"));
      if (at >= 0 && args.length > at + 1) runScript(cx, rest[at]);
      return;
    }
    case "find":
    case "fd": {
      const flags = name === "find" ? ["-exec", "-execdir", "-ok", "-okdir"] : ["-x", "-X", "--exec", "--exec-batch"];
      for (let i = 0; i < args.length; i++) {
        if (!flags.includes(args[i])) continue;
        let j = i + 1;
        while (j < args.length && args[j] !== ";" && args[j] !== "+") j++;
        runArgs(cx, rest.slice(i + 1, j), { extraArgs: args[j] === "+" });
        i = j;
      }
      return;
    }
    case "ssh": {
      const at = positionalIndexes(args, SSH_VALUES)[0];
      if (at === undefined) return;
      const remote = rest.slice(at + 1);
      if (!remote.length) script();
      else {
        cx.ranScript = true;
        command(remote);
        const last = tokens[remote[0]];
        if (INLINE_SHELLS.includes(baseName(unquote(last.text))) && heredoc >= 0) script();
      }
      return;
    }
    case "docker":
    case "docker-compose":
    case "podman": {
      let i = 0;
      const global = [...DOCKER_VALUES];
      const nextWord = (): string => {
        while (i < args.length && args[i].startsWith("-")) i += global.includes(args[i]) ? 2 : 1;
        return args[i++] ?? "";
      };
      let sub = name === "docker-compose" ? "compose" : nextWord();
      if (sub === "compose" || sub === "container") sub = nextWord();
      if (sub !== "exec" && sub !== "run") return;
      const values =
        "-e --env -u --user -w --workdir -v --volume -p --publish --name --network --env-file -h --hostname -m --memory --cpus --mount --platform -l --label --restart --gpus --add-host --cap-add --cap-drop --device --dns --expose --link --log-driver --log-opt --security-opt --shm-size --tmpfs --ulimit --pull --detach-keys --index".split(
          " ",
        );
      let entry: number | undefined;
      for (; i < args.length && args[i].startsWith("-"); i++) {
        if (args[i] === "--entrypoint") entry = rest[++i];
        else if (values.includes(args[i]) || (/^-[A-Za-z]{2,}$/.test(args[i]) && values.includes(`-${args[i].slice(-1)}`))) i++;
      }
      const after = rest.slice(i + 1);
      if (entry !== undefined) runArgs(cx, [entry, ...after]);
      else if (after.length) command(after);
      return;
    }
    case "kubectl": {
      const at = args.indexOf("--");
      if (at >= 0 && args.includes("exec")) command(rest.slice(at + 1));
      return;
    }
    case "npx":
    case "bunx":
    case "uvx": {
      for (let i = 0; i < args.length; i++) {
        if (args[i] === "-c" || args[i] === "--call") {
          if (rest[i + 1] !== undefined) runScript(cx, rest[i + 1]);
          return;
        }
        if (["-p", "--package", "--from", "--with"].includes(args[i])) i++;
        else if (!args[i].startsWith("-")) {
          runPackage(cx, rest.slice(i));
          return;
        }
      }
      return;
    }
    case "pnpm":
    case "yarn":
    case "npm": {
      const found = positionalIndexes(args, NPM_VALUES);
      const sub = args[found[0]];
      if (sub !== "dlx" && sub !== "exec" && sub !== "x") return;
      let i = found[0] + 1;
      while (i < args.length && args[i].startsWith("-")) i++;
      if (sub === "dlx") runPackage(cx, rest.slice(i));
      else command(rest.slice(i));
      return;
    }
    case "git": {
      const at = args.indexOf("foreach");
      if (at > 0 && args[at - 1] === "submodule") {
        const after = rest.slice(at + 1).filter((i) => !tokens[i].text.startsWith("-"));
        if (after.length) command(after);
      }
      return;
    }
    default:
  }
}

/** `npx PKG args`: パッケージ名を、実行するコマンドとして印を付ける */
function runPackage(cx: RowContext, ids: number[]): void {
  if (!ids.length) return;
  const head = cx.tokens[ids[0]];
  if (findSubstitutions(head.text).length) return;
  const name = unquote(head.text);
  const bare = name.replace(/(?!^)@[^/]*$/, "");
  const inner = classify(bare, ids.slice(1).map((i) => unquote(cx.tokens[i].text)));
  const v = worst(verdict("caution", "<package>", "パッケージを実行"), inner);
  head.kind = "command";
  head.risk = v.risk;
  head.reason = v.reason;
  const chip: Chip = { name, risk: v.risk, nested: true, via: "arg", reason: v.reason, rule: v.rule, src: cx.src.slice(head.start, cx.tokens[ids[ids.length - 1]].end) };
  head.innerCommands = [chip, ...(head.innerCommands ?? [])];
  cx.note(chip);
}

function stripOuterQuotes(text: string): string {
  if (text.length >= 2 && text.startsWith("'") && text.endsWith("'")) return text.slice(1, -1);
  if (text.length >= 2 && text.startsWith('"') && text.endsWith('"')) {
    return text.slice(1, -1).replace(/\\(["\\$`])/g, "$1");
  }
  return text;
}

/** 予約語のうち、後ろに自分のコマンドを持たないもの */
const WORDS_AFTER = new Set(["for", "select", "case", "fi", "done", "esac", "}", ")"]);

function analyze(src: string, sb: SegBuild, depth: number): Segment {
  const tokens: Token[] = [];
  const words = sb.words;
  let expect: "cmd" | "none" = "cmd";
  let commandAt = -1;
  let outRedirect = false;
  let fn: 0 | 1 | 2 = 0; // 関数定義の見出しの途中

  for (let wi = 0; wi < words.length; wi++) {
    const w = words[wi];
    const text = src.slice(w.start, w.end);
    const token: Token = { kind: "arg", text, start: w.start, end: w.end };
    let kind: TokenKind = "arg";
    if (w.kind === "redirect") {
      kind = "redirect";
      const r = w.redirect;
      if (r && r.op.includes(">")) {
        const target = unquote(r.target);
        const isFd = r.op.includes("&") && /^(\d+-?|-)$/.test(target);
        if (target && !isFd && target !== "/dev/null") {
          outRedirect = true;
          token.risk = "caution";
          token.reason = "ファイルへ書き込み";
        }
      }
    } else if (w.kind === "comment") kind = "comment";
    else if (w.kind === "heredoc") {
      kind = "heredoc";
      (token as HeredocToken).terminator = w.terminator;
    }
    else if (w.kind === "cont") kind = "arg";
    else if (w.force) {
      kind = "keyword";
      if (WORDS_AFTER.has(text)) expect = "none";
    } else {
      if (fn === 2 && !PARENS_RE.test(text)) fn = 0;
      const next = words[wi + 1];
      const nextText = next && next.kind === "word" ? src.slice(next.start, next.end) : "";
      if (fn === 1) {
        kind = "funcdef"; // function NAME
        fn = FUNCDEF_RE.test(text) ? 0 : 2;
        expect = "cmd";
      } else if (fn === 2) {
        kind = "funcdef"; // ()
        fn = 0;
      } else if (expect === "cmd" && text === "function") {
        kind = "keyword";
        fn = 1;
      } else if (expect === "cmd" && FUNCDEF_RE.test(text)) {
        kind = "funcdef"; // NAME()
      } else if (expect === "cmd" && NAME_RE.test(text) && PARENS_RE.test(nextText)) {
        kind = "funcdef"; // NAME ()
        fn = 2;
      } else if (expect === "cmd" && ENV_RE.test(text)) kind = "env";
      else if (expect === "cmd" && text === "-p" && tokens.at(-1)?.text === "time") kind = "arg";
      else if (expect === "cmd") {
        if (!(text.startsWith("(") && !text.startsWith("(("))) commandAt = wi;
        expect = "none";
      } else kind = /['"]/.test(text) ? "string" : "arg";
      if (kind === "arg" && /['"]/.test(text) && wi !== commandAt && !text.startsWith("(")) kind = "string";
    }
    token.kind = kind;
    tokens.push(token);
  }

  const nested: NestedCommand[] = [];
  let nestedRisk: Risk = "readonly";
  const cx: RowContext = {
    src,
    tokens,
    words,
    depth,
    scripts: new Set(),
    ranScript: false,
    note: (c) => {
      nested.push({ name: c.name, risk: c.risk });
      nestedRisk = maxRisk(nestedRisk, c.risk);
    },
    absorb: (inners) => {
      for (const p of inners) {
        for (const c of p.commands) nested.push({ name: c.name, risk: c.risk });
        if (p.commands.length > 0 || RANK[p.risk] >= RANK.caution) nestedRisk = maxRisk(nestedRisk, p.risk);
      }
    },
  };

  let main: Resolved | null = null;
  let dynamic = false; // コマンド位置が `$(...)` など（実行されるものが読めない）
  if (commandAt >= 0) {
    const ids = [commandAt];
    for (let k = commandAt + 1; k < tokens.length; k++) {
      if ((tokens[k].kind === "arg" || tokens[k].kind === "string") && tokens[k].text !== "\\") ids.push(k);
    }
    main = resolve(cx, ids);
    if (!main) dynamic = true;
  }

  // コマンドを持たないセグメント（キーワードだけ・代入だけなど）は何も上げ下げしない
  let own: Verdict = main ? main.verdict : verdict(dynamic ? "neutral" : "readonly", "");
  if (outRedirect) own = worst(own, verdict("caution", own.rule, "ファイルへ書き込み"));

  // トークン内の置換（`$( )` / バッククォート / `<( )`）とヒアドキュメント本体の展開
  let substituted = false;
  tokens.forEach((t, idx) => {
    if (cx.scripts.has(t)) return;
    const w = words[idx];
    const base: PartKind | null =
      t.kind === "arg" || t.kind === "string" || t.kind === "env" || t.kind === "redirect" || t.kind === "keyword"
        ? t.kind
        : t.kind === "heredoc" && w.expand
          ? "heredoc"
          : t.kind === "command" && t.text.startsWith("((")
            ? "arg"
            : null;
    if (!base) return;
    const r = substitutionParts(t.text, base, depth);
    if (!r) return;
    substituted = true;
    t.parts = r.parts;
    t.innerCommands = [...(t.innerCommands ?? []), ...chipsOf(r.inner)];
    cx.absorb(r.inner);
  });

  // `PATH=... cmd`、`env X=...`、`export X=...` は、後ろで実行されるコードを差し替えうる
  const exports = main && ["export", "declare", "typeset"].includes(main.names[main.names.length - 1]);
  let envRisk: Risk = "readonly";
  tokens.forEach((t, idx) => {
    const isArg = exports && idx > main!.chain[main!.chain.length - 1] && (t.kind === "arg" || t.kind === "string");
    if (t.kind !== "env" && !isArg) return;
    const name = unquote(t.text).match(/^([A-Za-z_][A-Za-z0-9_]*)\+?=/)?.[1];
    if (!name || !CODE_ENV_VARS.includes(name)) return;
    // ページャを切る・標準のものにするだけの代入（`GIT_PAGER=cat git log`）は実行内容を変えない
    if ((name === "PAGER" || name === "GIT_PAGER") && HARMLESS_PAGERS.includes(unquote(t.text.slice(t.text.indexOf("=") + 1)))) return;
    envRisk = "caution";
    t.kind = "env";
    t.risk = "caution";
    t.reason = "環境変数で実行内容を変更";
    for (const p of t.parts ?? []) {
      if (p.kind === "env" || p.kind === "arg" || p.kind === "string") Object.assign(p, { kind: "env", risk: t.risk, reason: t.reason });
    }
  });

  let risk = maxRisk(maxRisk(own.risk, nestedRisk), envRisk);
  if (cx.ranScript) {
    risk = maxRisk(risk, "caution");
    // ダウンロードしたものをそのまま実行する
    if (nested.some((x) => DOWNLOADERS.includes(x.name.split(" ").pop() ?? ""))) risk = "danger";
  }
  const names = main ? main.names : [];
  // `bash <(curl ...)` / `source <(curl ...)`
  const last = names[names.length - 1] ?? "";
  if (substituted && (INLINE_SHELLS.includes(last) || last === "source" || last === ".")) {
    if (nested.some((x) => DOWNLOADERS.includes(x.name.split(" ").pop() ?? ""))) {
      own = verdict("danger", own.rule, "ダウンロードして実行");
      risk = "danger";
    }
  }

  const chain = main ? main.chain : [];
  for (const idx of chain) {
    const t = tokens[idx] as RuledToken;
    t.risk = own.risk;
    if (own.reason) t.reason = own.reason;
    t.rule = own.rule;
  }
  return {
    separator: sb.separator,
    pipeStage: 0,
    depth: sb.depth,
    tokens,
    commandTokens: chain,
    commandName: names.length ? names.join(" ") : null,
    nested,
    ownRisk: own.risk,
    risk,
  };
}
