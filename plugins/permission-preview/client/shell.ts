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
  /** `uv run` などが実行するコマンド。内部用 */
  runs?: Runs;
}

/** `uv run CMD args` の CMD と引数 */
export interface Runs {
  name: string;
  args: string[];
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
  ["caution", "プロセスを終了", "kill killall pkill"],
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
  ["caution", "リモートとファイルをコピー", "scp"],
  ["caution", "ファイルを同期", "rsync"],
  ["caution", "スクリプトを実行", "eval source . tsx ts-node osascript"],
  ["caution", "パッケージを実行", "npx bunx uvx"],
  ["caution", "入力を引数にして実行", "xargs"],
  ["caution", "ファイルを展開", "unzip gunzip"],
  ["caution", "ファイルを圧縮", "zip gzip"],
  ["caution", "アプリやファイルを開く", "open"],
  ["caution", "画面を保存", "screencapture"],
  [
    "readonly",
    "",
    "cat ls echo printf pwd head tail wc grep rg which type file stat du df whoami uniq cut tr jq diff tree test [ [[ (( read true false cd export local declare typeset readonly unset set shift break continue return exit : wait sleep pushd popd jobs let getopts mapfile readarray mktemp basename dirname realpath readlink id uname sw_vers nproc uptime ps pgrep lsof column fold nl tac rev seq expr bc od hexdump strings md5 md5sum shasum sha256sum cksum comm join paste cmp less more zcat gzcat bat fd ag ack locate mdfind mdls printenv hash nslookup dig host ping netstat pbpaste shellcheck zipinfo ioreg date sort base64 xxd yq hostname ifconfig find sed awk env tput clear egrep fgrep zgrep setopt unsetopt umask",
  ],
];
/** この接頭辞で始まるものは danger（mkfs.ext4 など） */
export const DANGER_PREFIXES: readonly string[] = ["mkfs"];

/** `git <sub>`。引数で変わるものは gitRule() にある。 */
export const GIT_ROWS: readonly Row[] = [
  ["readonly", "",
    "merge-tree status log diff show rev-parse rev-list ls-files ls-remote ls-tree describe blame grep cat-file shortlog for-each-ref merge-base name-rev check-ignore check-attr check-ref-format diff-tree diff-files diff-index show-ref cherry count-objects var whatchanged annotate patch-id version help"],
  ["caution", "オブジェクトを作成", "write-tree commit-tree mktree"],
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
  ["caution", "トークンを表示", "auth/token"],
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
    "ps images logs inspect version info stats events top port diff history help desktop/status desktop/version compose/ps compose/logs compose/config compose/ls compose/top compose/images compose/version network/ls network/inspect volume/ls volume/inspect container/ls container/inspect container/logs image/ls image/inspect image/history system/df system/info context/ls"],
  ["caution", "コンテナを起動",
    "run start container/run container/start compose/up compose/start compose/run"],
  ["caution", "コンテナ内で実行", "exec container/exec compose/exec"],
  ["caution", "コンテナを停止", "stop container/stop compose/stop"],
  ["caution", "コンテナを再起動", "restart container/restart compose/restart"],
  ["caution", "コンテナを停止・削除", "compose/down"],
  ["caution", "Docker Desktop を起動・停止", "desktop/start desktop/stop desktop/restart"],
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
    "list ls info search outdated --prefix --version --cache config doctor deps uses leaves"],
  ["caution", "キャッシュを削除", "cleanup"],
  ["caution", "インストール", "install reinstall"],
  ["caution", "パッケージを更新", "upgrade"],
  ["caution", "取得元を追加", "tap"],
  ["caution", "リンクを作成", "link"],
  ["danger", "パッケージを削除", "uninstall remove rm"],
];
/** `pip <sub>` */
export const PIP_ROWS: readonly Row[] = [
  ["readonly", "", "list show freeze check"],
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
export const DOWNLOADERS: readonly string[] = ["curl", "wget", "http", "https", "xh"];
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
    case "archive":
      if (hasPrefix(rest, "--remote", "--exec")) return v("caution", "外部コマンドを実行");
      return rest.some((a) => /^-o/.test(a)) ? v("caution", "ファイルへ書き込み") : v("readonly");
    case "read-tree":
      return has(rest, "--reset") && has(rest, "-u") ? v("danger", "変更を破棄") : v("caution", "インデックスを変更");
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
  if (words[0] === "auth" && words[1] === "status" && has(args, "-t", "--show-token")) return verdict("caution", "gh auth status -t", "トークンを表示");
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
  // スクリプト名の無い `run` は一覧を出すだけ
  if ((sub === "run" || sub === "run-script") && words.length === 1) return verdict("readonly", `${name} run`);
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

// ---- ツールごとの規則（表にないサブコマンドは neutral） ----

const BUILD_REASON = "ビルド・開発サーバーを実行";
const FORMAT_REASON = "ファイルを整形・修正";
const SAVE_REASON = "ファイルへ保存";
const WRITE_REASON = "ファイルへ書き込み";

/** パッケージ実行（`npx` など）で、パッケージ名をそのツールの規則で読むもの */
export const DEV_TOOLS: readonly string[] = (
  "mypy pyright basedpyright ty tsc tsgo vue-tsc knip actionlint tflint hadolint yamllint stylelint markdownlint oxlint eslint biome prettier ruff oxfmt djlint black isort gofmt " +
  "trivy trufflehog betterleaks gitleaks osv-scanner pip-audit semgrep pytest vitest jest playwright mocha phpunit tox nox vite next astro turbo nx webpack rollup esbuild tsup"
).split(" ");
/** スコープ付きのパッケージ名のうち、ツールとして読むもの */
const SCOPED_TOOLS: Readonly<Record<string, string>> = { "@biomejs/biome": "biome", "@playwright/test": "playwright" };

export const UV_ROWS: readonly Row[] = [
  ["readonly", "", "tree help pip/list pip/show pip/freeze pip/check pip/tree python/list python/find python/dir tool/list tool/dir cache/dir self/version"],
  ["caution", "依存関係を同期", "sync"],
  ["caution", "ロックファイルを更新", "lock"],
  ["caution", "依存関係を変更", "add remove"],
  ["caution", "インストール", "pip/install pip/sync tool/install python/install"],
  ["caution", "依存関係を解決", "pip/compile"],
  ["caution", "仮想環境を作成", "venv"],
  ["caution", "プロジェクトを初期化", "init"],
  ["caution", "パッケージを作成", "build"],
  ["caution", "Python のバージョンを固定", "python/pin"],
  ["caution", "パッケージを更新", "tool/upgrade self/update"],
  ["caution", "キャッシュを削除", "cache/clean cache/prune"],
  ["danger", "公開", "publish"],
  ["danger", "パッケージを削除", "pip/uninstall"],
  ["danger", "ツールを削除", "tool/uninstall"],
  ["danger", "Python を削除", "python/uninstall"],
];

/** `hs <group> <sub>`（hs --help の一覧に合わせる。`api` は hsRule() にある） */
export const HS_ROWS: readonly Row[] = [
  ["readonly", "", "help account/list account/ls account/info cms/list cms/ls list ls logs cms/function/list cms/function/ls cms/function/logs project/list project/ls project/logs project/info project/list-builds project/app-install-status hubdb/list hubdb/ls secret/list secret/ls custom-object/list-schemas"],
  ["caution", "HubSpot から取得", "fetch cms/fetch filemanager/fetch hubdb/fetch project/download custom-object/fetch-schema custom-object/fetch-all-schemas"],
  ["caution", "HubSpot へアップロード・デプロイ", "upload watch cms/upload cms/watch filemanager/upload project/upload project/deploy project/create project/dev project/watch hubdb/create custom-object/create custom-object/create-schema custom-object/update-schema"],
  ["caution", "HubSpot 上のファイルを移動", "cms/mv mv"],
  ["caution", "HubSpot の認証・アカウントを変更", "auth init account/auth account/use account/add account/remove account/rename account/clean account/create-override account/remove-override config/set config/migrate"],
  ["caution", "HubSpot のシークレットを変更", "secret/add secret/update"],
  ["caution", "アプリやファイルを開く", "open project/open"],
  ["caution", "インストール", "upgrade update project/install-deps"],
  ["danger", "HubSpot 上のデータを削除", "cms/delete cms/remove cms/rm remove filemanager/delete hubdb/delete hubdb/clear project/delete secret/delete sandbox/delete test-account/delete custom-object/delete-schema"],
];
const HS_ALIASES: Readonly<Record<string, string>> = { accounts: "account", secrets: "secret", sandboxes: "sandbox", projects: "project", "test-accounts": "test-account", co: "custom-object" };

/** `terraform` / `tofu`。`fmt` `plan` は terraformRule() にある */
export const TF_ROWS: readonly Row[] = [
  ["readonly", "", "version validate show output providers providers/schema state/list state/show state/pull graph workspace/list workspace/show metadata help"],
  ["caution", "プロバイダーを取得・初期化", "init"],
  ["caution", "ロックファイルを更新", "providers/lock"],
  ["caution", "プロバイダーを複製して保存", "providers/mirror"],
  ["caution", "モジュールを取得", "get"],
  ["caution", "ワークスペースを切り替え", "workspace/select"],
  ["caution", "ワークスペースを作成", "workspace/new"],
  ["caution", "ログイン", "login"],
  ["caution", "ログアウト", "logout"],
  ["caution", "テストを実行", "test"],
  ["caution", "対話コンソールを起動", "console"],
  ["caution", "状態を更新", "refresh"],
  ["caution", "状態に取り込み", "import"],
  ["caution", "状態を書き換え", "state/mv state/push state/replace-provider"],
  ["caution", "再作成の印を付け外し", "taint untaint"],
  ["danger", "インフラを変更", "apply"],
  ["danger", "インフラを削除", "destroy"],
  ["danger", "状態から削除", "state/rm"],
  ["danger", "ワークスペースを削除", "workspace/delete"],
  ["danger", "状態のロックを強制解除", "force-unlock"],
];

/** `wp <group> <sub>`。`search-replace` `db query` は wpRule() にある */
export const WP_ROWS: readonly Row[] = [
  ["readonly", "",
    "help cli/version cli/info core/version core/is-installed core/check-update core/verify-checksums plugin/list plugin/get plugin/status plugin/is-installed plugin/is-active plugin/path plugin/verify-checksums theme/list theme/get theme/status theme/is-installed theme/is-active theme/path option/get option/list post/list post/get user/list user/get site/list site/get term/list term/get comment/list comment/get menu/list menu/get db/size db/tables db/check db/prefix db/columns config/get config/list config/path config/has cron/event/list cron/schedule/list rewrite/list"],
  ["caution", "プラグインをインストール・切り替え", "plugin/install plugin/activate plugin/deactivate plugin/update plugin/toggle"],
  ["caution", "テーマをインストール・切り替え", "theme/install theme/activate theme/deactivate theme/update theme/toggle"],
  ["caution", "オプションを変更", "option/update option/add option/set"],
  ["caution", "投稿を作成・変更", "post/create post/update post/meta"],
  ["caution", "ユーザーを作成・変更", "user/create user/update user/meta"],
  ["caution", "タームを作成・変更", "term/create term/update term/meta"],
  ["caution", "WordPress 本体を更新・取得", "core/update core/install core/download core/update-db"],
  ["caution", "キャッシュを削除", "cache/flush"],
  ["caution", "リライトルールを再生成", "rewrite/flush"],
  ["caution", "一時データを削除", "transient/delete"],
  ["caution", "設定ファイルを書き換え", "config/set config/create"],
  ["caution", "メディアを取り込み・再生成", "media/import media/regenerate"],
  ["caution", "定期処理を実行", "cron/event/run"],
  ["caution", "ファイルへ書き込み", "db/export export"],
  ["caution", "スクリプトを実行", "eval eval-file shell"],
  ["danger", "データベースを削除", "db/drop db/reset db/clean"],
  ["danger", "データベースを上書き", "db/import"],
  ["danger", "プラグインを削除", "plugin/delete plugin/uninstall"],
  ["danger", "テーマを削除", "theme/delete"],
  ["danger", "投稿を削除", "post/delete post/meta/delete"],
  ["danger", "ユーザーを削除", "user/delete user/meta/delete"],
  ["danger", "オプションを削除", "option/delete"],
  ["danger", "サイトを削除", "site/delete"],
  ["danger", "サイトの内容を削除", "site/empty"],
  ["danger", "タームを削除", "term/delete term/meta/delete"],
  ["danger", "コメントを削除", "comment/delete"],
  ["danger", "メニューを削除", "menu/delete"],
];

export const COMPOSER_ROWS: readonly Row[] = [
  ["readonly", "", "validate show info outdated licenses why why-not depends prohibits check-platform-reqs diagnose status audit search help"],
  ["caution", "依存関係をインストール", "install i"],
  ["caution", "依存関係を更新", "update u upgrade"],
  ["caution", "依存関係を追加", "require"],
  ["caution", "依存関係を削除", "remove"],
  ["caution", "プロジェクトを作成", "create-project"],
  ["caution", "プロジェクトを初期化", "init"],
  ["caution", "バージョン指定を変更", "bump"],
  ["caution", "オートローダーを再生成", "dump-autoload dumpautoload"],
  ["caution", "スクリプトを実行", "run run-script exec"],
  ["caution", "全体の依存関係を操作", "global"],
  ["caution", "Composer を更新", "self-update selfupdate"],
  ["caution", "キャッシュを削除", "clear-cache clearcache cc"],
];

export const GO_ROWS: readonly Row[] = [
  ["readonly", "", "version env list vet doc help"],
  ["caution", "テストを実行", "test"],
  ["caution", BUILD_REASON, "build run"],
  ["caution", "インストール", "install"],
  ["caution", "依存関係を変更", "get mod"],
  ["caution", "コードを生成", "generate"],
  ["caution", "ビルド成果物を削除", "clean"],
  ["caution", FORMAT_REASON, "fmt"],
];

export const MISE_ROWS: readonly Row[] = [
  ["readonly", "", "ls list ls-remote current which where doctor version help tasks tasks/ls"],
  ["caution", "タスクを実行", "run r tasks/run"],
  ["caution", "インストール", "install i use u"],
];

/** `lftp -e` / `-c` の中の lftp コマンド（シェルの表とは別）。ここに無いものは caution */
export const LFTP_ROWS: readonly Row[] = [
  ["readonly", "", "ls cls nlist find du cat pwd cd lcd lpwd open user set debug echo bye quit exit help"],
  ["caution", "FTP サーバーへアップロード", "put mput reput"],
  ["caution", "FTP サーバーから取得", "get mget pget reget get1"],
  ["caution", "FTP サーバー上にディレクトリを作成", "mkdir"],
  ["caution", "FTP サーバー上のファイルを移動", "mv mmv rename"],
  ["caution", "FTP サーバー上の権限を変更", "chmod"],
  ["caution", "FTP サーバーへコマンドを送信", "quote site"],
  ["caution", "ローカルでコマンドを実行", "local shell"],
  ["caution", "スクリプトを実行", "source eval"],
  ["danger", "FTP サーバー上のファイルを削除", "rm mrm rmdir delete mdelete"],
];

const UV = table(UV_ROWS);
const HS = table(HS_ROWS);
const TF = table(TF_ROWS);
const WP = table(WP_ROWS);
const COMPOSER = table(COMPOSER_ROWS);
const GO = table(GO_ROWS);
const MISE = table(MISE_ROWS);
const LFTP = table(LFTP_ROWS);

/** `--name` / `--name=value` のどれかがある */
const hasOpt = (args: readonly string[], ...flags: string[]): boolean => args.some((a) => flags.includes(a.split("=", 1)[0]));
/** `--` より前の引数 */
const beforeDashes = (args: readonly string[]): readonly string[] => (args.includes("--") ? args.slice(0, args.indexOf("--")) : args);

const PYTHON_RE = /^python(\d+(\.\d+)*)?$/;
const PHP_RE = /^php(\d+(\.\d+)*)?$/;

/** lftp のコマンド。`!cmd` とパイプの後段は呼び出し側でシェルとして読む */
function lftpRule(name: string, args: readonly string[]): Verdict {
  const rule = `lftp ${name}`;
  const short = (l: string) => hasShortFlag(args, l);
  if (name === "glob" || name === "queue" || name === "repeat" || name === "command") {
    const at = args.findIndex((a) => LFTP.has(a) || a === "mirror");
    return at >= 0 ? lftpRule(args[at], args.slice(at + 1)) : verdict("caution", rule, "FTP コマンドを実行");
  }
  if (name === "mirror") {
    const reverse = has(args, "--reverse") || short("R");
    if (hasPrefix(args, "--Remove-source", "--Move")) return verdict("danger", "lftp mirror --Remove-source", "転送元のファイルを削除");
    if (hasPrefix(args, "--delete") || short("e")) {
      return reverse
        ? verdict("danger", "lftp mirror -R --delete", "FTP サーバー上のファイルを削除")
        : verdict("danger", "lftp mirror --delete", "ローカルのファイルを削除");
    }
    return reverse ? verdict("caution", "lftp mirror -R", "FTP サーバーへアップロード") : verdict("caution", rule, "FTP サーバーから取得");
  }
  // 転送後に元のファイルを消す指定
  if (/^(m?get|m?put|pget|reget|reput)$/.test(name) && short("E")) return verdict("danger", `${rule} -E`, "転送元のファイルを削除");
  const hit = LFTP.get(name);
  return hit ? verdict(hit[0], rule, hit[1]) : verdict("caution", rule, "FTP コマンドを実行");
}

const CURL_SHORT_VALUES = "AbcCdDeEFhHKmoPQrtTuUwxXyYz";
const STDOUT_TARGETS = ["-", "/dev/null", "/dev/stdout", "/dev/stderr"];
function curlRule(args: readonly string[]): Verdict {
  let method = "";
  const found: Verdict[] = [verdict("readonly", "curl GET")];
  const save = (to: string | undefined, flag: string) => {
    if (to === undefined || !STDOUT_TARGETS.includes(to)) found.push(verdict("caution", `curl ${flag}`, SAVE_REASON));
  };
  const send = (flag: string) => found.push(verdict("caution", `curl ${flag}`, "データを送信"));
  const option = (flag: string, value: () => string | undefined) => {
    if (flag === "-X" || flag === "--request") method = (value() ?? "?").toUpperCase();
    else if (flag === "-o" || flag === "--output") save(value(), "-o");
    else if (["-D", "--dump-header", "-c", "--cookie-jar", "--trace", "--trace-ascii", "--stderr", "--libcurl", "--etag-save", "--hsts", "--alt-svc"].includes(flag)) save(value(), flag);
    else if (["-O", "--remote-name", "--remote-name-all", "--output-dir"].includes(flag)) found.push(verdict("caution", "curl -O", SAVE_REASON));
    else if (flag === "-K" || flag === "--config") found.push(verdict("caution", "curl -K", "設定ファイルの内容で実行"));
    else if (["-d", "-F", "-T", "-Q", "--json", "--upload-file", "--quote"].includes(flag) || /^--(data|form)/.test(flag)) send(flag);
  };
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      option(eq < 0 ? a : a.slice(0, eq), () => (eq < 0 ? args[++i] : a.slice(eq + 1)));
    } else if (a.startsWith("-") && a.length > 1) {
      for (let k = 1; k < a.length; k++) {
        const takes = CURL_SHORT_VALUES.includes(a[k]);
        const rest = a.slice(k + 1);
        option(`-${a[k]}`, () => (takes ? rest || args[++i] : undefined));
        if (takes) {
          // 値を読まないオプションでも、次の語は値として飛ばす
          if (!rest && !"XoDcK".includes(a[k])) i++;
          break;
        }
      }
    } else if (a.includes("%output{")) found.push(verdict("caution", "curl -w %output", SAVE_REASON));
    // 配列や `$OPTS` は、どんなオプションに展開されるか分からない
    else if (/^\$\{?\w*(OPTS|ARGS|FLAGS|OPTIONS|opts|args|flags)\b|^\$\{\w+\[[@*]\]\}|^\$@/.test(a)) found.push(verdict("caution", "curl $args", "引数が変数で内容が不明"));
  }
  if (method === "DELETE") return verdict("danger", "curl -X DELETE", "DELETE リクエストを送信");
  if (method && method !== "GET" && method !== "HEAD") send("-X");
  return found.reduce(worst);
}

function wgetRule(args: readonly string[]): Verdict {
  let out: string | undefined;
  let method = "";
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const m = a.match(/^-[A-Za-z]*?O(.*)$/);
    if (m) out = m[1] || args[++i];
    else if (a.startsWith("--output-document=")) out = a.slice(18);
    else if (a === "--output-document") out = args[++i];
    else if (a.startsWith("--method=")) method = a.slice(9).toUpperCase();
    else if (a === "--method") method = (args[++i] ?? "?").toUpperCase();
  }
  if (method === "DELETE") return verdict("danger", "wget --method=DELETE", "DELETE リクエストを送信");
  if (hasOpt(args, "--post-data", "--post-file", "--body-data", "--body-file") || (method && method !== "GET" && method !== "HEAD")) {
    return verdict("caution", "wget --post", "データを送信");
  }
  if (hasOpt(args, "-e", "--execute", "--config")) return verdict("caution", "wget -e", "設定ファイルの内容で実行");
  const logs = hasOpt(args, "-o", "--output-file", "-a", "--append-output", "--save-cookies");
  if (!logs && has(args, "--spider")) return verdict("readonly", "wget --spider");
  if (!logs && out !== undefined && STDOUT_TARGETS.includes(out)) return verdict("readonly", "wget -O -");
  return verdict("caution", "wget", SAVE_REASON);
}

/** HTTPie / xh */
function httpRule(name: string, args: readonly string[], stdin: boolean): Verdict {
  if (hasOpt(args, "-d", "--download", "-o", "--output", "--session")) return verdict("caution", `${name} -o`, SAVE_REASON);
  const words = positionals(args, ["-a", "--auth", "-A", "--auth-type", "--timeout", "-p", "--print", "--verify", "--proxy", "--pretty", "-s", "--style"]);
  const method = /^[A-Z]+$/.test(words[0] ?? "") ? words.shift()! : "";
  if (method === "DELETE") return verdict("danger", `${name} DELETE`, "DELETE リクエストを送信");
  const data = words.slice(1).some((w) => ["=", ":=", "=@", ":=@", "@"].includes(w.match(/:=@|:=|==@|==|=@|=|@|:/)?.[0] ?? ""));
  if (data || stdin || hasOpt(args, "--raw", "--form", "-f", "--multipart") || (method && method !== "GET" && method !== "HEAD")) {
    return verdict("caution", `${name} (send)`, "データを送信");
  }
  return verdict("readonly", `${name} GET`);
}

function pythonRule(name: string, args: readonly string[]): Verdict {
  const script = verdict("caution", name, "スクリプトを実行");
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "--version" || a === "--help") return verdict("readonly", `${name} --version`);
    if (!a.startsWith("-") || a === "-" || a.startsWith("--")) return script;
    for (let k = 1; k < a.length; k++) {
      const c = a[k];
      if (c === "c") return script;
      if (c === "m") return pythonModule(a.slice(k + 1) || args[i + 1] || "", args.slice(a.slice(k + 1) ? i + 1 : i + 2));
      if (c === "X" || c === "W") {
        if (k === a.length - 1) i++;
        break;
      }
      if ((c === "V" || c === "h") && a.length === 2) return verdict("readonly", `${name} --version`);
    }
  }
  return script;
}
function pythonModule(mod: string, args: readonly string[]): Verdict {
  const rule = `python -m ${mod}`;
  if (mod === "json.tool") {
    return positionals(args, ["--indent"]).length > 1 ? verdict("caution", rule, WRITE_REASON) : verdict("readonly", rule);
  }
  if (["site", "sysconfig", "platform", "calendar", "tokenize", "ast", "dis"].includes(mod)) {
    return hasPrefix(args, "-o", "--output", "--user-") && !has(args, "--user-base", "--user-site") ? verdict("caution", rule, WRITE_REASON) : verdict("readonly", rule);
  }
  if (mod === "pip") {
    const v = lookup(PIP, "python -m pip", positionals(args).slice(0, 1));
    return v.risk === "neutral" ? verdict("caution", rule, "スクリプトを実行") : v;
  }
  if (mod === "pytest" || mod === "unittest") return verdict("caution", rule, "テストを実行");
  if (mod === "venv") return verdict("caution", rule, "仮想環境を作成");
  if (mod === "http.server") return verdict("caution", rule, "サーバーを起動");
  const tool = DEV_TOOLS.includes(mod) ? toolRule(mod, args, {}) : null;
  return tool && tool.risk !== "neutral" ? tool : verdict("caution", rule, "スクリプトを実行");
}

function phpRule(args: readonly string[]): Verdict {
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === "-l" || a === "--syntax-check") return verdict("readonly", "php -l");
    if (["-v", "--version", "-m", "-i", "--ini", "-h", "--help"].includes(a)) return verdict("readonly", `php ${a}`);
    if (a === "-S") return verdict("caution", "php -S", "開発サーバーを起動");
    if (a === "-d" || a === "-c") i++;
    else if (!a.startsWith("-") || ["-r", "-f", "-B", "-R", "-F", "-E"].includes(a)) break;
  }
  return verdict("caution", "php", "スクリプトを実行");
}

function uvRule(args: readonly string[]): Verdict {
  const values = ["--directory", "--project", "--config-file", "--cache-dir", "--color", "--python-preference", "--allow-insecure-host", "-p", "--python"];
  const at = positionalIndexes(args, values);
  if (!at.length) return onlyInfo(args) ? verdict("readonly", "uv --version") : verdict("neutral", "uv");
  const words = at.map((i) => args[i]);
  const rest = args.slice(at[0] + 1);
  if (has(rest, "--help") && words[0] !== "run") return verdict("readonly", "uv --help");
  if (words[0] === "run" || (words[0] === "tool" && words[1] === "run")) return verdict("caution", `uv ${words[0]}`, "コマンドを実行");
  if (words[0] === "export") {
    return hasOpt(rest, "-o", "--output-file") || rest.some((a) => /^-o./.test(a)) ? verdict("caution", "uv export -o", WRITE_REASON) : verdict("readonly", "uv export");
  }
  if (words[0] === "lock" && has(rest, "--check", "--locked", "--check-exists")) return verdict("readonly", "uv lock --check");
  if (words[0] === "version") {
    return hasOpt(rest, "--bump") || positionals(rest, [...values, "--output-format", "--package"]).length
      ? verdict("caution", "uv version --bump", "バージョンを変更")
      : verdict("readonly", "uv version");
  }
  return lookup(UV, "uv", words.slice(0, 2));
}

function hsRule(args: readonly string[]): Verdict {
  if (onlyInfo(args) || has(args, "--help", "-h")) return verdict("readonly", "hs --help");
  const values = ["-a", "--account", "-c", "--config", "-X", "--method", "--data"];
  const words = positionals(args, values);
  if (words.length) words[0] = HS_ALIASES[words[0]] ?? words[0];
  if (words[0] === "api") {
    // hs api --help: 既定は GET、`--data` があれば POST
    let method = "";
    for (let i = 0; i < args.length; i++) {
      const m = args[i].match(/^(?:-X=?|--method=?)(.*)$/);
      if (m) method = (m[1] || args[i + 1] || "?").toUpperCase();
    }
    if (method === "DELETE") return verdict("danger", "hs api DELETE", "HubSpot 上のデータを削除");
    if (hasOpt(args, "--data") || (method && method !== "GET")) return verdict("caution", "hs api (write)", "HubSpot API を呼び出し");
    return verdict("readonly", "hs api GET");
  }
  if (words[0] === "doctor") return hasOpt(args, "--output-dir") ? verdict("caution", "hs doctor", WRITE_REASON) : verdict("readonly", "hs doctor");
  return lookup(HS, "hs", words.slice(0, 3));
}

function terraformRule(name: string, args: readonly string[]): Verdict {
  if (has(args, "-help", "--help")) return verdict("readonly", `${name} -help`);
  const at = args.findIndex((a) => !a.startsWith("-"));
  if (at < 0) return has(args, "-version", "--version") ? verdict("readonly", `${name} -version`) : verdict("neutral", name);
  const words = args.slice(at).filter((a) => !a.startsWith("-"));
  const rest = args.slice(at + 1);
  if (words[0] === "fmt") {
    return rest.some((a) => /^--?(check(=true)?|write=false)$/.test(a)) ? verdict("readonly", `${name} fmt -check`) : verdict("caution", `${name} fmt`, "ファイルを整形");
  }
  if (words[0] === "plan") {
    return rest.some((a) => /^--?(out|generate-config-out)(=|$)/.test(a)) ? verdict("caution", `${name} plan -out`, WRITE_REASON) : verdict("readonly", `${name} plan`);
  }
  return lookup(TF, name, words.slice(0, 2));
}

const AWS_VALUES = ["--profile", "--region", "--output", "--endpoint-url", "--query", "--color", "--ca-bundle", "--cli-read-timeout", "--cli-connect-timeout", "--cli-binary-format", "--cli-input-json", "--cli-input-yaml"];
function awsRule(args: readonly string[]): Verdict {
  if (has(args, "--version")) return verdict("readonly", "aws --version");
  const [service = "", op = "", key = ""] = positionals(args, AWS_VALUES);
  const rule = `aws ${service} ${op}`.trim();
  if (service === "help" || op === "help") return verdict("readonly", "aws help");
  if (!service || !op) return verdict("neutral", rule);
  const secret = verdict("caution", rule, "認証情報を表示");
  if (service === "configure") {
    if (op === "list" || op === "list-profiles") return verdict("readonly", rule);
    if (op === "get") return /secret|token|access_key/i.test(key) ? secret : verdict("readonly", rule);
    if (op === "export-credentials") return secret;
    return verdict("caution", rule, "認証・設定を変更");
  }
  if (service === "sso") return op === "login" || op === "logout" ? verdict("caution", rule, "認証・設定を変更") : verdict("neutral", rule);
  if (
    /^(get-login-password|get-authorization-token|get-session-token|get-federation-token|assume-role.*|get-token|generate-db-auth-token|get-secret-value)$/.test(op) ||
    has(args, "--with-decryption")
  )
    return secret;
  if (service === "s3") {
    if (op === "ls" || op === "presign") return verdict("readonly", rule);
    if (op === "rm" || op === "rb") return verdict("danger", rule, "クラウドのリソースを削除");
    if (op === "sync" && has(args, "--delete")) return verdict("danger", "aws s3 sync --delete", "クラウドのリソースを削除");
    if (op === "cp" || op === "mv" || op === "sync") return verdict("caution", rule, "S3 とファイルをコピー");
  }
  if (/^(batch-)?(delete|terminate|remove|purge|deregister|destroy|rb|rm|revoke|release)(-|$)/.test(op)) return verdict("danger", rule, "クラウドのリソースを削除");
  // 結果を引数のファイルに書く操作
  if (/^(get-object|get-object-torrent|select-object-content)$/.test(op)) return verdict("caution", rule, SAVE_REASON);
  if (/^(describe|list|get|head|batch-get|search|lookup|query|scan|select|view|validate|check|estimate|preview|ls|wait|help|tail)(-|$)/.test(op)) return verdict("readonly", rule);
  return verdict("caution", rule, "クラウドのリソースを変更");
}

const GCLOUD_VALUES = ["--project", "--format", "--account", "--region", "--zone", "--configuration", "--filter", "--limit"];
const GCLOUD_READ = ["list", "describe", "get-value", "get-iam-policy", "ls", "cat", "read"];
const GCLOUD_DELETE = ["delete", "destroy", "rm"];
/** 変更する動詞。後ろの位置引数（`list` という名前など）を動詞と取り違えないために並べる */
const GCLOUD_CHANGE = "create update deploy set unset add remove add-iam-policy-binding remove-iam-policy-binding set-iam-policy ssh scp start stop restart reset resize enable disable submit call execute login revoke activate cp mv rsync import export apply patch publish".split(" ");
function gcloudRule(args: readonly string[]): Verdict {
  if (has(args, "--help", "--version", "-h")) return verdict("readonly", "gcloud --help");
  const words = positionals(beforeDashes(args), GCLOUD_VALUES);
  if (!words.length) return verdict("neutral", "gcloud");
  if (["info", "version", "help"].includes(words[0])) return verdict("readonly", `gcloud ${words[0]}`);
  if (words[0] === "auth" && words[1] === "list") return verdict("readonly", "gcloud auth list");
  const at = words.findIndex((w) => GCLOUD_READ.includes(w) || GCLOUD_DELETE.includes(w) || GCLOUD_CHANGE.includes(w) || /^print-(access|identity)-token$/.test(w));
  const verb = at < 0 ? "" : words[at];
  const rule = `gcloud ${words.slice(0, at < 0 ? 2 : at + 1).join(" ")}`;
  if (/^print-/.test(verb)) return verdict("caution", rule, "認証情報を表示");
  if (GCLOUD_DELETE.includes(verb)) return verdict("danger", rule, "クラウドのリソースを削除");
  if (GCLOUD_READ.includes(verb)) return verdict("readonly", rule);
  return verdict("caution", rule, "クラウドのリソースを変更");
}

// ---- データベース ----
const DB_DANGER = /\b(drop|truncate|delete|deleteOne|deleteMany|findOneAndDelete|findByIdAndDelete|dropDatabase|dropIndex|dropIndexes|dropCollection|flushall|flushdb)\b|\bremove\s*\(/i;
const DB_WRITE = /\b(insert|insertOne|insertMany|update|updateOne|updateMany|replace|replaceOne|findOneAndUpdate|findOneAndReplace|findAndModify|save|alter|create|createIndex|createCollection|grant|revoke|rename|renameCollection|bulkWrite|upsert|merge)\b|\$out\b|\$merge\b/i;
/** 読む語があっても readonly にしないもの（任意の処理・ファイル操作につながる） */
const DB_UNSURE = /\b(runCommand|adminCommand|load|eval|require|child_process|process|fs|spawn|execSync|Function|import|system|shell|copy|into|call|exec|execute|do|vacuum|reindex|attach|detach|lock|nextval|setval|set_config|load_file|load_extension|writefile|pg_terminate_backend|pg_cancel_backend|outfile|dumpfile|shutdownServer|killOp)\b|\\(!|copy|o\b|i\b|g\b|w\b)|(^|[\s;])\.(output|once|import|read|backup|save|restore|clone|excel|log)\b|pragma\s+[\w.]+\s*=|\$\(|`/i;
const DB_READ = /\b(select|show|explain|describe|find|findOne|count|countDocuments|estimatedDocumentCount|aggregate|getCollectionNames|getCollectionInfos|getIndexes|distinct|stats|ping)\b|(^|[\s;])\.(tables|schema|indexes|databases)\b|pragma\s+table_info/i;
function queryRule(tool: string, query: string): Verdict {
  if (DB_DANGER.test(query)) return verdict("danger", `${tool} (delete)`, "データを削除");
  if (DB_WRITE.test(query)) return verdict("caution", `${tool} (write)`, "データを変更");
  if (DB_READ.test(query) && !DB_UNSURE.test(query)) return verdict("readonly", `${tool} (read query)`);
  return verdict("caution", tool, "データベースを操作");
}

function redisRule(args: readonly string[]): Verdict {
  const values = ["-h", "-p", "-a", "-n", "-u", "-r", "-i", "-s", "--user", "--pass", "--pattern", "--count"];
  const at = positionalIndexes(args, values)[0];
  const other = verdict("caution", "redis-cli", "データベースを操作");
  if (has(args, "--pipe", "--eval", "--rdb")) return other;
  if (at === undefined) return has(args, "--scan") ? verdict("readonly", "redis-cli --scan") : other;
  const cmd = args[at].toLowerCase();
  const sub = (args[at + 1] ?? "").toLowerCase();
  const rule = `redis-cli ${cmd}`;
  if (["del", "unlink", "flushall", "flushdb", "hdel", "srem", "zrem", "getdel"].includes(cmd)) return verdict("danger", rule, "データを削除");
  if (cmd === "shutdown") return verdict("danger", rule, "データベースを停止");
  if (["get", "mget", "keys", "info", "ttl", "pttl", "exists", "scan", "ping", "hget", "hgetall", "hkeys", "hlen", "lrange", "llen", "smembers", "scard", "zrange", "type", "dbsize", "strlen"].includes(cmd) || (cmd === "config" && sub === "get")) {
    return verdict("readonly", rule);
  }
  if (/^(set|setex|mset|expire|persist|hset|hmset|lpush|rpush|lpop|rpop|sadd|zadd|incr|decr|incrby|append|rename)$/.test(cmd)) return verdict("caution", rule, "データを変更");
  return other;
}

function databaseRule(name: string, args: readonly string[]): Verdict {
  if (has(args, "--version", "--help") || (args.length === 1 && args[0] === "-V")) return verdict("readonly", `${name} --version`);
  if (name === "redis-cli") return redisRule(args);
  const other = verdict("caution", name, "データベースを操作");
  const queries: string[] = [];
  const flags = name === "mongosh" || name === "mongo" ? ["--eval"] : name === "psql" ? ["-c", "--command"] : name === "sqlite3" ? [] : ["-e", "--execute"];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    const eq = a.indexOf("=");
    if (flags.includes(a)) queries.push(args[++i] ?? "");
    else if (eq > 0 && flags.includes(a.slice(0, eq))) queries.push(a.slice(eq + 1));
  }
  if (name === "sqlite3") {
    const words = positionals(args, ["-separator", "-cmd", "-newline", "-nullvalue", "-init"]);
    queries.push(...words.slice(1));
    args.forEach((a, i) => args[i - 1] === "-cmd" && queries.push(a));
  }
  if (!queries.length) return other;
  let v = queries.map((q) => queryRule(name, q)).reduce(worst);
  // スクリプトファイルや出力先の指定があれば、問い合わせだけでは決まらない
  const file =
    (name === "psql" && args.some((a) => /^(-[A-Za-z]*[fo]|--file|--output|--log-file|-L)/.test(a))) ||
    ((name === "mongosh" || name === "mongo") && args.some((a) => a === "-f" || a === "--file" || /\.[cm]?js$/.test(a))) ||
    (name === "sqlite3" && has(args, "-init"));
  if (file) v = worst(v, other);
  return v;
}

/** 開発ツール。`npx` などの対象にも使う。対象外の名前は null */
function toolRule(name: string, args: readonly string[], ctx: { heredoc?: boolean; extraArgs?: boolean }): Verdict | null {
  const readonly = (label = name) => verdict("readonly", label);
  const caution = (reason: string, label = name) => verdict("caution", label, reason);
  const info = onlyInfo(args);
  const word = args.find((a) => !a.startsWith("-")) ?? "";
  const writesReport = (...flags: string[]) => (hasOpt(args, ...flags) ? caution(WRITE_REASON, `${name} ${flags[0]}`) : null);
  /** `--check` 系があれば読むだけ、無ければ書き換える整形ツール */
  const formatter = (...checks: string[]) => (info || args.some((a) => checks.includes(a)) ? readonly(info ? `${name} --version` : `${name} --check`) : caution(FORMAT_REASON));
  /** 指摘するだけのツール。`--fix` 系があれば書き換える */
  const linter = (...report: string[]) =>
    hasPrefix(args, "--fix", "--autofix") ? caution(FORMAT_REASON, `${name} --fix`) : (writesReport(...(report.length ? report : ["--output-file"])) ?? readonly());

  switch (name) {
    case "mypy":
      if (has(args, "--install-types")) return caution("インストール");
      return args.some((a) => /^--[a-z-]+-report(=|$)|^--junit-xml/.test(a)) ? caution(WRITE_REASON) : readonly();
    case "pyright":
    case "basedpyright":
      return hasOpt(args, "--createstub", "--writebaseline") ? caution(WRITE_REASON) : readonly();
    case "ty":
      if (info || word === "version") return readonly("ty --version");
      if (word && word !== "check") return verdict("neutral", `ty ${word}`);
      return has(args, "--fix", "--add-ignore") ? caution(FORMAT_REASON) : readonly("ty check");
    case "tsc":
    case "tsgo":
    case "vue-tsc":
      if (info) return readonly(`${name} --version`);
      return has(args, "--noEmit") && args[args.indexOf("--noEmit") + 1] !== "false" && !hasPrefix(args, "--build", "--generate", "--incremental", "--init") && !has(args, "-b")
        ? readonly(`${name} --noEmit`)
        : caution(WRITE_REASON);
    case "knip":
    case "hadolint":
    case "yamllint":
      return linter();
    case "actionlint":
      return has(args, "-init-config") ? caution(WRITE_REASON) : readonly();
    case "tflint":
      return has(args, "--init") ? caution("インストール") : linter();
    case "markdownlint":
      return has(args, "-f") ? caution(FORMAT_REASON, "markdownlint --fix") : linter("-o", "--output");
    case "stylelint":
    case "oxlint":
      return has(args, "--init") ? caution(WRITE_REASON) : linter("-o", "--output-file");
    case "eslint":
      return has(args, "--init") ? caution(WRITE_REASON) : linter("-o", "--output-file");
    case "biome": {
      if (info) return readonly("biome --version");
      if (!["check", "lint", "ci", "format"].includes(word)) return verdict("neutral", `biome ${word}`.trim());
      return hasOpt(args, "--write", "--fix", "--apply", "--apply-unsafe") ? caution(FORMAT_REASON, `biome ${word} --write`) : readonly(`biome ${word}`);
    }
    case "prettier":
      return hasOpt(args, "--write", "-w") ? caution(FORMAT_REASON, "prettier --write") : readonly();
    case "ruff":
      if (info || ["version", "rule", "linter"].includes(word)) return readonly(`ruff ${word || "--version"}`);
      if (word === "clean") return caution("キャッシュを削除", "ruff clean");
      if (word === "format") return has(args, "--check", "--diff") ? readonly("ruff format --check") : caution(FORMAT_REASON, "ruff format");
      if (word !== "check") return verdict("neutral", `ruff ${word}`.trim());
      if (hasPrefix(args, "--fix", "--add-noqa")) return caution(FORMAT_REASON, "ruff check --fix");
      return writesReport("-o", "--output-file") ?? readonly("ruff check");
    case "oxfmt":
      return formatter("--check", "--list-different");
    case "black":
      return formatter("--check", "--diff");
    case "isort":
      return formatter("--check", "--check-only", "--diff", "-c");
    case "djlint":
      if (has(args, "--reformat")) return caution(FORMAT_REASON);
      return info || has(args, "--check", "--lint") ? readonly("djlint --check") : verdict("neutral", "djlint");
    case "gofmt":
      return has(args, "-w") ? caution(FORMAT_REASON, "gofmt -w") : readonly();
    case "trivy":
      if (word === "clean") return caution("キャッシュを削除", "trivy clean");
      if (["plugin", "server", "login", "registry", "module", "vex"].includes(word)) return verdict("neutral", `trivy ${word}`);
      return writesReport("-o", "--output") ?? readonly();
    case "trufflehog":
      return readonly();
    case "gitleaks":
    case "betterleaks":
      return writesReport("-r", "--report-path") ?? readonly();
    case "osv-scanner":
      return word === "fix" ? caution(FORMAT_REASON, "osv-scanner fix") : (writesReport("--output", "--output-file") ?? readonly());
    case "pip-audit":
      return linter("-o", "--output");
    case "semgrep":
      if (word === "publish" || word === "login") return caution("Semgrep のサービスを操作", `semgrep ${word}`);
      return has(args, "-a") ? caution(FORMAT_REASON, "semgrep --autofix") : linter("-o", "--output", "--json-output");
    case "pytest":
    case "vitest":
    case "jest":
    case "mocha":
    case "phpunit":
    case "tox":
    case "nox":
      return info ? readonly(`${name} --version`) : caution("テストを実行");
    case "playwright":
      if (info) return readonly("playwright --version");
      if (word === "test") return caution("テストを実行", "playwright test");
      if (word === "install" || word === "install-deps") return caution("ブラウザをインストール", `playwright ${word}`);
      return word === "uninstall" ? caution("ブラウザを削除", "playwright uninstall") : caution("ブラウザを操作", `playwright ${word}`.trim());
    case "vite":
    case "next":
    case "astro":
    case "turbo":
    case "nx":
    case "webpack":
    case "rollup":
    case "esbuild":
    case "tsup":
      return info ? readonly(`${name} --version`) : caution(BUILD_REASON);
    default:
      return null;
  }
}

/** 言語・インフラ・クラウド・OS のコマンド。対象外の名前は null */
function extraRule(name: string, args: readonly string[], ctx: { heredoc?: boolean; extraArgs?: boolean }): Verdict | null {
  const readonly = (label = name) => verdict("readonly", label);
  const caution = (reason: string, label = name) => verdict("caution", label, reason);
  const danger = (reason: string, label = name) => verdict("danger", label, reason);
  const neutral = (label = name) => verdict("neutral", label);
  const info = onlyInfo(args);
  const word = args.find((a) => !a.startsWith("-")) ?? "";
  if (PYTHON_RE.test(name)) return pythonRule(name, args);
  if (PHP_RE.test(name)) return phpRule(args);

  switch (name) {
    case "uv":
      return uvRule(args);
    case "hs":
      return hsRule(args);
    case "terraform":
    case "tofu":
      return terraformRule(name, args);
    case "aws":
      return awsRule(args);
    case "gcloud":
      return gcloudRule(args);
    case "mongosh":
    case "mongo":
    case "psql":
    case "mysql":
    case "mariadb":
    case "sqlite3":
    case "redis-cli":
      return databaseRule(name, args);
    case "mongodump":
    case "pg_dump":
    case "mysqldump":
      return has(args, "--version", "--help") ? readonly(`${name} --version`) : caution(WRITE_REASON);
    case "mongorestore":
    case "pg_restore":
      return has(args, "--version", "--help") ? readonly(`${name} --version`) : danger("データベースを上書き");
    case "wp": {
      if (has(args, "--help", "--info", "--version")) return readonly("wp --info");
      if (hasOpt(args, "--require", "--exec")) return caution("スクリプトを実行", "wp --require");
      const words = args.filter((a) => !a.startsWith("-"));
      if (words[0] === "search-replace") return has(args, "--dry-run") ? readonly("wp search-replace --dry-run") : danger("データベースを書き換え", "wp search-replace");
      if (words[0] === "db" && words[1] === "query") return words.length > 2 ? queryRule("wp db query", words.slice(2).join(" ")) : caution("データベースを操作", "wp db query");
      return lookup(WP, "wp", words.slice(0, 3));
    }
    case "composer": {
      if (info || has(args, "--help")) return readonly("composer --version");
      const words = positionals(args, ["-d", "--working-dir"]);
      if (words[0] === "config") return has(args, "--list", "-l") ? readonly("composer config --list") : caution("設定を変更", "composer config");
      return lookup(COMPOSER, "composer", words.slice(0, 1));
    }
    case "lftp":
    case "sftp":
    case "ftp":
      return info ? readonly(`${name} --version`) : caution(name === "sftp" ? "SFTP サーバーに接続" : "FTP サーバーに接続");
    case "openssl": {
      const sub = args[0] ?? "";
      const rule = `openssl ${sub}`;
      const make = caution("鍵・証明書を作成・変換", rule);
      if (hasOpt(args, "-out", "-keyout", "-writerand", "-sess_out", "-keylogfile", "-CAserial", "-CAcreateserial")) return make;
      if (["genrsa", "genpkey", "ca", "pkcs12", "pkcs8", "enc"].includes(sub)) return make;
      if (sub === "ecparam") return has(args, "-genkey") ? make : neutral(rule);
      if (["x509", "req", "pkey", "rsa", "ec"].includes(sub)) {
        return has(args, "-new", "-newkey", "-signkey", "-CA") || (sub === "req" && has(args, "-x509")) ? make : readonly(rule);
      }
      return ["s_client", "verify", "crl", "asn1parse", "ciphers", "version", "dgst", "rand", "base64"].includes(sub) ? readonly(rule) : neutral(rule);
    }
    case "task": {
      const a = beforeDashes(args);
      if (has(a, "--list", "-l", "--list-all", "-a", "--version", "--summary", "--help", "-h")) return readonly("task --list");
      return has(a, "--init", "-i") ? caution("ファイルを作成", "task --init") : caution("タスクを実行");
    }
    case "make": {
      const a = beforeDashes(args);
      // `-p` だけでは、表示したあと通常どおり実行する
      return info || has(a, "-n", "--dry-run", "--just-print", "--version") ? readonly("make -n") : caution("タスクを実行");
    }
    case "just": {
      const a = beforeDashes(args);
      return has(a, "--list", "-l", "--summary", "--version", "--help") ? readonly("just --list") : caution("タスクを実行");
    }
    case "mise": {
      if (info) return readonly("mise --version");
      const words = args.filter((a) => !a.startsWith("-"));
      if (words[0] === "exec" || words[0] === "x") return caution("コマンドを実行", "mise exec");
      return lookup(MISE, "mise", words.slice(0, 2));
    }
    case "poetry":
    case "pipenv":
    case "hatch":
    case "pdm":
    case "rye":
      if (info) return readonly(`${name} --version`);
      return word === "run" ? caution("コマンドを実行", `${name} run`) : neutral(`${name} ${word}`.trim());
    case "nix": {
      const words = positionals(args, ["--experimental-features", "--extra-experimental-features"]);
      const sub = words[0] ?? "";
      if (info || has(args, "--version")) return readonly("nix --version");
      if (sub === "eval") return hasOpt(args, "--write-to") ? caution(WRITE_REASON, "nix eval") : readonly("nix eval");
      if (sub === "search") return readonly("nix search");
      if (sub === "flake") return words[1] === "show" || words[1] === "metadata" ? readonly(`nix flake ${words[1]}`) : neutral(`nix flake ${words[1] ?? ""}`.trim());
      if (sub === "run") return caution("パッケージを実行", "nix run");
      if (sub === "develop" || sub === "shell") return caution("開発シェルを起動", `nix ${sub}`);
      if (sub === "build") return caution("パッケージをビルド", "nix build");
      return sub === "profile" ? caution("プロファイルを変更", "nix profile") : neutral(`nix ${sub}`.trim());
    }
    case "go": {
      if (word === "env" && has(args, "-w", "-u")) return caution("設定を変更", "go env -w");
      if (hasPrefix(args, "-mod=mod", "-vettool", "-toolexec")) return caution(BUILD_REASON, `go ${word}`);
      return lookup(GO, "go", word ? [word] : []);
    }
    case "cargo":
      if (info) return readonly("cargo --version");
      if (word === "test") return caution("テストを実行", "cargo test");
      return word === "build" || word === "run" ? caution(BUILD_REASON, `cargo ${word}`) : neutral(`cargo ${word}`.trim());
    case "swift":
      if (info || has(args, "--version")) return readonly("swift --version");
      if (word === "test") return caution("テストを実行", "swift test");
      if (word === "build" || word === "run") return caution(BUILD_REASON, `swift ${word}`);
      return word === "package" ? caution("パッケージを管理", "swift package") : caution("スクリプトを実行", "swift");
    case "deno":
      return word === "test" ? caution("テストを実行", "deno test") : null;
    case "sysctl":
      return has(args, "-w", "-f", "-p", "--system", "--load") || args.some((a) => /^[\w.]+=/.test(a)) ? caution("カーネル設定を変更", "sysctl -w") : readonly();
    case "dmesg":
      return args.some((a) => /^-[A-Za-z]*[cCDEn]|^--(clear|read-clear|console)/.test(a)) ? caution("カーネルのログ設定を変更・消去") : readonly();
    case "memory_pressure":
      return args.every((a) => a === "-Q") ? readonly() : caution("メモリの負荷をかける");
    case "nc": {
      const flags = args.filter((a) => /^-[A-Za-z0-9]+$/.test(a)).join("");
      return flags.includes("z") && !/[lec]/.test(flags) ? readonly("nc -z") : caution("ネットワークに接続");
    }
    case "scutil":
      if (["--get", "--dns", "--proxy", "--nwi"].includes(args[0] ?? "")) return readonly(`scutil ${args[0]}`);
      return args[0] === "--set" ? caution("設定を変更", "scutil --set") : neutral();
    case "dscacheutil":
      if (args[0] === "-q") return readonly("dscacheutil -q");
      return args[0] === "-flushcache" ? caution("キャッシュを削除", "dscacheutil -flushcache") : neutral();
    case "xattr":
      return args.some((a) => /^-[A-Za-z]*[dcw]/.test(a)) ? caution("拡張属性を変更") : readonly();
    case "fdesetup":
      return word === "status" ? readonly("fdesetup status") : neutral(`fdesetup ${word}`.trim());
    case "tmutil":
      if (["listbackups", "latestbackup", "destinationinfo", "status"].includes(word)) return readonly(`tmutil ${word}`);
      return word === "delete" ? danger("バックアップを削除", "tmutil delete") : neutral(`tmutil ${word}`.trim());
    case "codesign":
      if (hasPrefix(args, "--sign", "--remove-signature") || args.some((a) => /^-[A-Za-z]*s/.test(a))) return caution("署名を変更", "codesign -s");
      return has(args, "--verify", "--display") || args.some((a) => /^-[dv]+$/.test(a)) ? readonly("codesign -d") : neutral();
    case "xcode-select":
      return args.length === 1 && ["-p", "--print-path", "-v", "--version"].includes(args[0]) ? readonly(`xcode-select ${args[0]}`) : neutral();
    case "getent":
    case "whois":
    case "fc-list":
    case "uuidgen":
    case "free":
    case "vm_stat":
    case "iostat":
    case "pdfinfo":
    case "pdffonts":
      return name === "fc-list" || !hasPrefix(args, "-o", "--output") ? readonly() : caution(WRITE_REASON);
    case "mount":
      return args.length ? neutral() : readonly();
    case "umount":
      return caution("ディスクを取り外し");
    case "log": {
      const sub = args[0] ?? "";
      if (["show", "stream", "stats", "help"].includes(sub)) return readonly(`log ${sub}`);
      if (sub === "erase") return danger("ログを削除", "log erase");
      return sub === "collect" ? caution(WRITE_REASON, "log collect") : neutral(`log ${sub}`.trim());
    }
    case "useradd":
    case "userdel":
    case "usermod":
    case "groupadd":
    case "groupdel":
    case "passwd":
      return danger("ユーザー・グループを変更");
    case "ffprobe":
      return has(args, "-o") ? caution(WRITE_REASON) : readonly();
    case "ffmpeg":
      return info || has(args, "-version") ? readonly("ffmpeg -version") : caution("メディアを変換");
    case "gifsicle":
      return has(args, "--info", "-I") && !hasOpt(args, "-o", "--output", "-b", "--batch") ? readonly("gifsicle --info") : caution("画像を変換");
    case "pdftotext":
      return args.at(-1) === "-" ? readonly("pdftotext -") : caution("ファイルを変換・作成");
    case "textutil":
    case "qlmanage":
      return caution("ファイルを変換・作成");
    case "pandoc":
      if (args.some((a) => /^(-F|-L|--filter|--lua-filter|-d|--defaults)/.test(a))) return caution("スクリプトを実行", "pandoc --filter");
      return args.some((a) => /^(-o|--output|--extract-media|--log)/.test(a)) ? caution("ファイルを変換・作成", "pandoc -o") : readonly();
    case "iconv":
      return args.some((a) => /^(-o|--output)/.test(a)) ? caution("ファイルを変換・作成", "iconv -o") : readonly();
    case "mkfifo":
      return caution("名前付きパイプを作成");
    case "install":
      // コンテナのイメージの後ろに書いた `install`（composer など）は、ファイルのコピーではない
      return positionals(args, ["-m", "-o", "-g", "-t"]).length > 1 || has(args, "-d", "-t") ? caution("ファイルをコピー") : neutral();
    case "kill":
      if (args[0] === "-0" || args[0] === "-l") return readonly(`kill ${args[0]}`);
      // PID の -1 は、自分が送れる全プロセス
      return args.slice(1).includes("-1") ? danger("すべてのプロセスを終了") : caution("プロセスを終了");
    case "chmod":
    case "chown":
    case "chgrp": {
      const recursive = has(args, "--recursive") || hasShortFlag(args, "R");
      const modes = positionals(args);
      if (!recursive && name === "chmod" && modes.length > 1 && /^[ugoa]*\+x$/.test(modes[0])) return caution("実行権限を付与", "chmod +x");
      const reason = name === "chmod" ? "権限を変更" : "所有者を変更";
      return recursive ? danger(reason, `${name} -R`) : caution(reason);
    }
    default:
      return toolRule(name, args, ctx);
  }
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
  const extra = extraRule(name, args, ctx);
  if (extra) return extra;
  if (INTERPRETERS.includes(name) && name !== "bun" && name !== "osascript") {
    if (onlyInfo(args)) return verdict("readonly", `${name} --version`);
    return verdict("caution", name, "スクリプトを実行");
  }
  if (INLINE_SHELLS.includes(name)) {
    return onlyInfo(args) && !ctx.heredoc ? verdict("readonly", `${name} --version`) : verdict("caution", name, "スクリプトを実行");
  }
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
      return curlRule(args);
    case "wget":
      return wgetRule(args);
    case "http":
    case "https":
    case "xh":
      return httpRule(name, args, ctx.heredoc === true);
    case "ssh":
      return verdict("caution", "ssh", "リモートで実行");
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
      if (sub === "apfs" && args[1] === "list") return verdict("readonly", "diskutil apfs list");
      if (/^(unmount|unmountDisk|eject)$/.test(sub)) return verdict("caution", `diskutil ${sub}`, "ディスクを取り外し");
      return sub === "list" || sub === "info" ? verdict("readonly", `diskutil ${sub}`) : verdict("neutral", `diskutil ${sub}`);
    }
    case "crontab":
      if (has(args, "-r")) return verdict("danger", "crontab -r", "定期実行の設定を削除");
      return has(args, "-l") ? verdict("readonly", "crontab -l") : verdict("caution", "crontab", "定期実行の設定を変更");
    case "pmset":
      return args[0] === "-g" ? verdict("readonly", "pmset -g") : verdict("neutral", "pmset");
    case "lsappinfo":
      return ["list", "info", "front", "find"].includes(args[0] ?? "") ? verdict("readonly", `lsappinfo ${args[0]}`) : verdict("neutral", "lsappinfo");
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

function parseInternal(src: string, depth: number, dialect: Dialect = "shell"): ParsedCommand {
  if (depth > MAX_DEPTH || !src.trim()) return emptyParsed();
  const { segs, sepAtoms, trailingSeparator } = lex(src);

  // ---- 意味付け ----
  const segments: Segment[] = [];
  let prevStage = -1;
  for (const sb of segs) {
    sb.words.sort((a, b) => a.start - b.start);
    // lftp の `|` の後ろはローカルのシェルが実行する
    const seg = analyze(src, sb, depth, sb.separator === "|" ? "shell" : dialect);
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

  // HTTPie はパイプの入力をリクエストの本文にする
  for (const s of segments) {
    if (s.pipeStage > 0 && ["http", "https", "xh"].includes(lastName(s) ?? "") && !argsAfterCommand(s).includes("--ignore-stdin") && RANK[s.ownRisk] < RANK.caution) {
      bumpOwnRisk(s, "caution", "データを送信");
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
  const name = s.runs?.name ?? last;
  const after = s.runs?.args ?? argsAfterCommand(s);
  if (INLINE_SHELLS.includes(name)) return true;
  if (PYTHON_RE.test(name)) return after.every((a) => /^-[IuBEsOq]*$/.test(a));
  return (INTERPRETERS.includes(name) || PHP_RE.test(name) || last === "uv") && after.every((a) => a === "-");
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
function parseScript(raw: string, depth: number, kind: "quoted" | "heredoc", dialect: Dialect = "shell"): { parts: Part[]; inner: ParsedCommand } {
  let head = "";
  let tail = "";
  let escapes: RegExp | null = kind === "heredoc" ? /[$`\\]/ : /./s;
  if (kind === "quoted") {
    const q = raw.startsWith("$'") ? "$'" : raw[0] === "'" || raw[0] === '"' ? raw[0] : "";
    const close = q.slice(-1);
    if (q && raw.length > q.length && raw.endsWith(close)) {
      head = q;
      tail = close;
      // `"` の中の `\` + 改行は両方残し、中のシェルの行継続として読む（改行だけ残すと、後ろの `--delete` などが別の行になる）
      escapes = q === "'" ? null : q === '"' ? /[$`"\\]/ : /./s;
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
  const inner = parseInternal(text, depth + 1, dialect);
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

/** スクリプトの読み方。lftp はコマンド語を LFTP_ROWS で判定する */
type Dialect = "shell" | "lftp";

/** ヒアドキュメント本体のトークンは、終端語を持つ */
type HeredocToken = Token & { terminator?: string };

/** ヒアドキュメント本体をシェルのスクリプトとして読み、トークンの parts を作る */
function parseHeredocScript(t: HeredocToken, depth: number, dialect: Dialect = "shell"): ParsedCommand {
  const cut = t.text.lastIndexOf("\n");
  const closed = t.text.slice(cut + 1).replace(/^\t+/, "").replace(/\r$/, "") === (t.terminator ?? "");
  const body = closed ? t.text.slice(0, Math.max(0, cut)) : t.text;
  const parsed = parseScript(body, depth, "heredoc", dialect);
  t.parts = closed ? [...parsed.parts, { kind: "punct", text: t.text.slice(body.length) }] : parsed.parts;
  t.innerCommands = chipsOf([parsed.inner], "script");
  return parsed.inner;
}

/** `<<< '...'` の語をシェルのスクリプトとして読む */
function parseHereString(t: Token, depth: number, dialect: Dialect = "shell"): ParsedCommand {
  const head = t.text.match(/^\d*<<<[ \t]*/)?.[0] ?? "";
  const parsed = parseScript(t.text.slice(head.length), depth, "quoted", dialect);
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
  dialect: Dialect;
  /** この行の入れ子のリスクと、中のコマンド */
  absorb: (inners: ParsedCommand[]) => void;
  note: (chip: Chip) => void;
  /** 中身をスクリプトとして読んだトークン（置換の走査はしない） */
  scripts: Set<Token>;
  /** 中身を読めなくてもスクリプトを実行する行 */
  ranScript: boolean;
  /** `uv run` などが実行するコマンド（パイプの入力がスクリプトになるかの判定用） */
  runs?: Runs;
}

/** トークン idx の中身をスクリプトとして読む */
function runScript(cx: RowContext, idx: number, dialect: Dialect = "shell"): ParsedCommand {
  const t = cx.tokens[idx];
  // lftp のコマンド列は、中のコマンドの色がそのまま行の色になる
  if (dialect === "shell") cx.ranScript = true;
  cx.scripts.add(t);
  const { parts, inner } = parseScript(t.text, cx.depth, "quoted", dialect);
  t.parts = parts;
  t.innerCommands = [...(t.innerCommands ?? []), ...chipsOf([inner], "script")];
  cx.absorb([inner]);
  return inner;
}

/** 引数で指定されたコマンド（`find -exec` など）を判定して、コマンドの印を付ける */
function runArgs(cx: RowContext, ids: number[], extra: ResolveOptions = {}, adjust: (v: Verdict) => Verdict = (v) => v): Resolved | null {
  if (!ids.length) return null;
  const r = resolve(cx, ids, extra);
  if (!r) return null;
  if (extra.label) r.names[0] = extra.label;
  const head = cx.tokens[r.chain[0]];
  const v = adjust(r.verdict);
  for (const idx of r.chain) {
    cx.tokens[idx].kind = "command";
    cx.tokens[idx].risk = v.risk;
    if (v.reason) cx.tokens[idx].reason = v.reason;
    else delete cx.tokens[idx].reason;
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
interface ResolveOptions {
  extraArgs?: boolean;
  /** コマンド語をこの名前として判定する（`eslint@9` など） */
  as?: string;
  /** チップに出す名前（パッケージはバージョンまで書かれたとおりに出す） */
  label?: string;
}
function resolve(cx: RowContext, ids: number[], extra: ResolveOptions = {}): Resolved | null {
  const tokens = cx.tokens;
  const first = tokens[ids[0]];
  const isArithmetic = first.text.startsWith("((");
  if (!isArithmetic && findSubstitutions(first.text).length > 0) return null;
  const word = unquote(first.text);
  const name = isArithmetic ? "((" : (extra.as ?? baseName(word));
  first.kind = "command";
  const rest = ids.slice(1);
  const args = rest.map((i) => unquote(tokens[i].text));
  const heredoc = cx.words.findIndex((w) => w.kind === "heredoc");
  if (cx.dialect === "lftp" && !isArithmetic) {
    // `!cmd` と `! cmd` はローカルのシェルで実行する
    const bang = word.startsWith("!") || tokens.some((t) => t.kind === "keyword" && t.text === "!");
    const local = word.startsWith("!") ? word.slice(1) : word;
    const v = bang ? worst(verdict("caution", "lftp !", "ローカルでコマンドを実行"), classify(baseName(local), args, {})) : lftpRule(word, args);
    return { chain: [ids[0]], names: [name], verdict: v };
  }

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
  v = argumentCommands(cx, name, rest, args, heredoc) ?? v;
  // パスで指定した実行ファイルは、同じ名前の既知のコマンドとは限らない
  if (word.includes("/") && !word.startsWith("@") && !isArithmetic && !SYSTEM_DIRS.test(word)) v = worst(v, verdict("caution", "<path>", "スクリプトを実行"));
  return { chain: [ids[0]], names: [name], verdict: v };
}

/** 値を取る `uv run` / `uvx` のオプション */
const UV_RUN_VALUES = "--with --with-requirements --with-editable -w -p --python --project --directory --group --only-group --no-group --extra --no-extra --env-file --index --default-index --index-url --extra-index-url -f --find-links -c --constraint --constraints --overrides --package --from --refresh-package --upgrade-package -P --reinstall-package --no-build-package --no-binary-package -C --config-setting --cache-dir --config-file --color --link-mode --resolution --prerelease --exclude-newer --python-platform --python-preference --index-strategy --keyring-provider".split(" ");
/** 値を取らないオプション。どちらにも無いものがあれば、対象の位置が怪しいので注意にする */
const UV_RUN_FLAGS = "--no-sync --frozen --locked --isolated --no-project --all-extras --all-groups --all-packages -q --quiet -v -vv --verbose --no-dev --dev --only-dev --no-cache -n --offline --refresh --exact --inexact --no-env-file --managed-python --no-managed-python --no-python-downloads --no-progress --no-config --no-default-groups --no-editable --compile-bytecode --reinstall --upgrade -U --no-build --no-binary --native-tls --system-certs -m --module -s --script --gui-script".split(" ");

/** `--name=value` と短いオプションを飛ばして、実行するコマンドの位置（args の添字）を探す */
function targetIndex(args: readonly string[], from: number, values: readonly string[], flags?: readonly string[]): { at: number; unsure: boolean } {
  let unsure = false;
  let i = from;
  for (; i < args.length && args[i].startsWith("-") && args[i] !== "-"; i++) {
    if (args[i] === "--") return { at: i + 1, unsure };
    if (values.includes(args[i])) i++;
    else if (flags && !flags.includes(args[i]) && !args[i].includes("=")) unsure = true;
  }
  return { at: i, unsure };
}

/**
 * 別のコマンドを実行するコマンド（`uv run` `npx` `pnpm exec` など）の対象。
 * package = 名前がパッケージ名かもしれない（開発ツールの表に無ければ fallback 以上）、
 * それ以外はプロジェクト内のコマンド（不明なら fallback）。
 * 返り値はランナー自身の判定（対象を読めたら readonly）。
 */
function runTarget(cx: RowContext, ids: number[], label: string, fallback: Verdict, pkg: boolean): Verdict {
  if (!ids.length) return fallback;
  const word = unquote(cx.tokens[ids[0]].text);
  if (ids.length === 1 && /\s|[;|&]/.test(stripOuterQuotes(cx.tokens[ids[0]].text))) {
    runScript(cx, ids[0]);
    return fallback;
  }
  const unversioned = word.replace(/(?!^)@[^/]*$/, "");
  const scoped = Object.hasOwn(SCOPED_TOOLS, unversioned) ? SCOPED_TOOLS[unversioned] : undefined;
  // スコープ付きのパッケージは、同じ名前のツールとは限らない
  const as = scoped ?? (pkg && unversioned.startsWith("@") ? unversioned : pkg ? baseName(unversioned) : undefined);
  const r = runArgs(cx, ids, pkg ? { as, label: word } : as ? { as } : {}, (v) => {
    // `hatch run test` の test はシェルの test ではなく、プロジェクトのスクリプト
    if (!pkg) return v.risk === "neutral" || word === "test" || /\.pyw?$/.test(word) ? worst(fallback, v) : v;
    const tool = DEV_TOOLS.includes(as ?? "") || PYTHON_RE.test(as ?? "");
    return tool && v.risk !== "neutral" ? v : worst(fallback, v);
  });
  if (!r) return fallback;
  const chain = r.chain.length;
  cx.runs = { name: chain === 1 ? (as ?? r.names[0]) : r.names[chain - 1], args: ids.slice(chain).map((i) => unquote(cx.tokens[i].text)) };
  return verdict("readonly", label);
}

/** 引数で別のコマンドやスクリプトを受け取るもの */
/** 返り値があれば、そのコマンド自身の判定を置き換える */
function argumentCommands(cx: RowContext, name: string, rest: number[], args: string[], heredoc: number): Verdict | void {
  const tokens = cx.tokens;
  /** 1 語の引用符付き文字列ならスクリプトとして、そうでなければコマンドと引数の並びとして読む */
  const command = (ids: number[]): void => {
    if (ids.length === 1 && /\s|[;|&]/.test(stripOuterQuotes(tokens[ids[0]].text))) runScript(cx, ids[0]);
    else runArgs(cx, ids);
  };
  /** ヒアドキュメント本体と `<<<` の文字列を、シェル（や lftp）のスクリプトとして読む */
  const script = (dialect: Dialect = "shell"): void => {
    tokens.forEach((t, i) => {
      if (i !== heredoc && !isHereString(t)) return;
      if (dialect === "shell") cx.ranScript = true;
      cx.scripts.add(t);
      cx.absorb([i === heredoc ? parseHeredocScript(t, cx.depth, dialect) : parseHereString(t, cx.depth, dialect)]);
    });
  };
  const packageRun = (label: string, ids: number[]): Verdict => runTarget(cx, ids, label, verdict("caution", "<package>", "パッケージを実行"), true);
  const projectRun = (label: string, ids: number[]): Verdict => runTarget(cx, ids, label, verdict("caution", label, "コマンドを実行"), false);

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
        if (args[i] === "-c" && name !== "uvx") {
          if (rest[i + 1] !== undefined) runScript(cx, rest[i + 1]);
          return;
        }
        if (args[i] === "--call") {
          if (rest[i + 1] !== undefined) runScript(cx, rest[i + 1]);
          return;
        }
        if (name === "uvx" ? UV_RUN_VALUES.includes(args[i]) : ["-p", "--package"].includes(args[i])) i++;
        else if (!args[i].startsWith("-")) return packageRun(name, rest.slice(i));
      }
      return;
    }
    case "uv": {
      const global = ["--directory", "--project", "--config-file", "--cache-dir", "--color", "--python-preference", "--allow-insecure-host", "-p", "--python"];
      const [first, second] = positionalIndexes(args, global);
      if (args[first] === "tool" && args[second] === "run") {
        const t = targetIndex(args, second + 1, UV_RUN_VALUES);
        return packageRun("uv tool run", rest.slice(t.at));
      }
      if (args[first] !== "run") return;
      const { at, unsure } = targetIndex(args, first + 1, UV_RUN_VALUES, UV_RUN_FLAGS);
      const fallback = verdict("caution", "uv run", "コマンドを実行");
      const module = args.slice(first + 1, at).some((a) => a === "-m" || a === "--module");
      if (module && rest[at] !== undefined) {
        const v = pythonModule(args[at], args.slice(at + 1));
        tokens[rest[at]].kind = "command";
        tokens[rest[at]].risk = v.risk;
        if (v.reason) tokens[rest[at]].reason = v.reason;
        cx.note({ name: args[at], risk: v.risk, nested: true, via: "arg", ...(v.reason ? { reason: v.reason } : {}), rule: v.rule, src: cx.src.slice(tokens[rest[at]].start, tokens[rest[rest.length - 1]].end) });
        tokens[rest[at]].innerCommands = [{ name: args[at], risk: v.risk, nested: true, via: "arg", ...(v.reason ? { reason: v.reason } : {}), rule: v.rule }];
        return unsure ? fallback : verdict("readonly", "uv run -m");
      }
      if (rest[at] === undefined && args.includes("--help")) return verdict("readonly", "uv run --help");
      if (args[at] === "-") return verdict("caution", "uv run -", "スクリプトを実行");
      const own = projectRun("uv run", rest.slice(at));
      return unsure ? fallback : own;
    }
    case "poetry":
    case "pipenv":
    case "hatch":
    case "pdm":
    case "rye": {
      const run = positionalIndexes(args, ["-C", "--directory", "-P", "--project", "-e", "--env"])[0];
      if (args[run] !== "run") return;
      const { at } = targetIndex(args, run + 1, []);
      return projectRun(`${name} run`, rest.slice(at));
    }
    case "mise": {
      const sub = positionals(args)[0];
      if (sub !== "exec" && sub !== "x") return;
      const c = args.findIndex((a) => a === "-c" || a === "--command");
      if (c >= 0 && rest[c + 1] !== undefined) {
        runScript(cx, rest[c + 1]);
        return;
      }
      const dashes = args.indexOf("--");
      return dashes < 0 ? undefined : projectRun("mise exec", rest.slice(dashes + 1));
    }
    case "nix": {
      if (!args.includes("develop") && !args.includes("shell")) return;
      const c = args.findIndex((a) => a === "-c" || a === "--command");
      return c < 0 ? undefined : projectRun("nix develop -c", rest.slice(c + 1));
    }
    case "bun": {
      const found = positionalIndexes(args, NPM_VALUES)[0];
      if (args[found] !== "x") return;
      return packageRun("bun x", rest.slice(targetIndex(args, found + 1, ["-p", "--package"]).at));
    }
    case "pnpm":
    case "yarn":
    case "npm": {
      const found = positionalIndexes(args, NPM_VALUES);
      const sub = args[found[0]];
      if (sub !== "dlx" && sub !== "exec" && sub !== "x") return;
      const c = args.findIndex((a) => a === "-c" || a === "--call" || a === "--shell-mode");
      if (c >= 0 && name === "npm" && rest[c + 1] !== undefined) {
        runScript(cx, rest[c + 1]);
        return;
      }
      const { at } = targetIndex(args, found[0] + 1, ["-p", "--package", ...NPM_VALUES]);
      return packageRun(`${name} ${sub}`, rest.slice(at));
    }
    case "lftp": {
      let scripted = false;
      let safe = true;
      for (let i = 0; i < args.length; i++) {
        const a = args[i];
        if (a === "-f") return verdict("caution", "lftp -f", "スクリプトを実行");
        if (a === "-u" || a === "-p" || a === "--user" || a === "--password") i++;
        else if ((a === "-e" || a === "-c") && rest[i + 1] !== undefined) {
          const inner = runScript(cx, rest[++i], "lftp");
          scripted = true;
          // `-e "$SCRIPT"` や、コマンドの位置が `$( )` の行のように中身が読めないもの
          safe &&= inner.commands.length > 0 && !/^\$[\w{@*]/.test(args[i]) && !inner.segments.some((s) => s.ownRisk === "neutral");
        }
      }
      if (heredoc >= 0 || tokens.some(isHereString)) {
        script("lftp");
        scripted = true;
      }
      return scripted && safe ? verdict("readonly", "lftp -e") : undefined;
    }
    case "sftp":
    case "ftp":
      script("lftp");
      return;
    case "mongosh":
    case "mongo":
    case "psql":
    case "mysql":
    case "mariadb":
    case "sqlite3": {
      // 標準入力で渡す SQL が削除を含むなら danger
      const body = tokens.filter((t, i) => i === heredoc || isHereString(t)).map((t) => t.text).join("\n");
      return body && DB_DANGER.test(body) ? verdict("danger", `${name} (delete)`, "データを削除") : undefined;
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

function stripOuterQuotes(text: string): string {
  if (text.length >= 2 && text.startsWith("'") && text.endsWith("'")) return text.slice(1, -1);
  if (text.length >= 2 && text.startsWith('"') && text.endsWith('"')) {
    return text.slice(1, -1).replace(/\\(["\\$`])/g, "$1");
  }
  return text;
}

/** 予約語のうち、後ろに自分のコマンドを持たないもの */
const WORDS_AFTER = new Set(["for", "select", "case", "fi", "done", "esac", "}", ")"]);

function analyze(src: string, sb: SegBuild, depth: number, dialect: Dialect): Segment {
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
    dialect,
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
    ...(cx.runs ? { runs: cx.runs } : {}),
  };
}
