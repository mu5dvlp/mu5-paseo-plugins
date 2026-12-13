import { execCommand } from "@getpaseo/plugin/server";
import { existsSync } from "node:fs";
import { dirname } from "node:path";

/** デーモンの PATH が最小構成のときに探す一般的なインストール先。 */
const FALLBACK_PATHS = [
  "/usr/local/bin/docker",
  "/opt/homebrew/bin/docker",
  "/Applications/Docker.app/Contents/Resources/bin/docker",
  "/usr/bin/docker",
  "C:\\Program Files\\Docker\\Docker\\resources\\bin\\docker.exe",
];

/** 一覧系のタイムアウト。 */
export const LIST_TIMEOUT_MS = 15_000;
/** 起動・停止などの操作のタイムアウト。 */
export const ACTION_TIMEOUT_MS = 60_000;

export interface DockerResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

export interface RunOptions {
  timeout?: number;
  signal?: AbortSignal;
  maxBuffer?: number;
}

/** service が使う docker の窓口。テストで差し替えられるよう型だけ分ける。 */
export interface DockerClient {
  /** 非 0 終了でも例外にせず結果を返す。起動できない・タイムアウトは例外。 */
  run(args: string[], options?: RunOptions): Promise<DockerResult>;
  /** 非 0 終了を、分かりやすい文言の例外にして返す。 */
  runOk(args: string[], options?: RunOptions): Promise<DockerResult>;
  setConfiguredPath(path: string): void;
}

/** docker コマンドの薄いラッパー。シェルは通さず、引数は必ず配列で渡す。 */
export class DockerCli implements DockerClient {
  private detectedPath: string | undefined;

  constructor(private configuredPath = "") {}

  setConfiguredPath(path: string): void {
    if (path === this.configuredPath) return;
    this.configuredPath = path;
    this.detectedPath = undefined;
  }

  private get executable(): string {
    return this.configuredPath.trim() || this.detectedPath || "docker";
  }

  async run(args: string[], options: RunOptions = {}): Promise<DockerResult> {
    try {
      return await exec(this.executable, args, options);
    } catch (error) {
      if (!isEnoent(error)) throw error;
      if (this.configuredPath.trim()) throw notFound(this.executable);
      const fallback = FALLBACK_PATHS.find((candidate) => existsSync(candidate));
      if (!fallback) throw notFound(this.executable);
      console.log(`PATH で docker が見つからないため ${fallback} を使用します。`);
      this.detectedPath = fallback;
      return await exec(fallback, args, options);
    }
  }

  async runOk(args: string[], options: RunOptions = {}): Promise<DockerResult> {
    const result = await this.run(args, options);
    if (result.exitCode !== 0) throw new Error(describeFailure(result));
    return result;
  }
}

async function exec(command: string, args: string[], options: RunOptions): Promise<DockerResult> {
  // `docker compose` や認証ヘルパーは docker と同じ場所のコマンドを PATH から探すので、そこを足す。
  const env: NodeJS.ProcessEnv = { ...process.env, NO_COLOR: "1", DOCKER_CLI_HINTS: "false" };
  if (command.includes("/") || command.includes("\\")) {
    const separator = process.platform === "win32" ? ";" : ":";
    env.PATH = [dirname(command), env.PATH].filter(Boolean).join(separator);
  }
  try {
    const { stdout, stderr } = await execCommand(command, args, {
      timeout: options.timeout ?? LIST_TIMEOUT_MS,
      maxBuffer: options.maxBuffer ?? 32 * 1024 * 1024,
      env,
      signal: options.signal,
    });
    return { stdout, stderr, exitCode: 0 };
  } catch (error) {
    if (isEnoent(error)) throw error;
    const failure = error as {
      stdout?: string;
      stderr?: string;
      code?: number | string;
      killed?: boolean;
      name?: string;
    };
    if (options.signal?.aborted || failure.name === "AbortError") throw new Error("中止しました。");
    if (failure.killed) throw new Error("docker がタイムアウトしました。");
    if (failure.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") throw new Error("docker の出力が大きすぎます。");
    return {
      stdout: failure.stdout ?? "",
      stderr: failure.stderr ?? "",
      exitCode: typeof failure.code === "number" ? failure.code : 1,
    };
  }
}

/** 失敗した docker の出力から、画面に出す文言を作る。 */
export function describeFailure(result: Pick<DockerResult, "stderr" | "stdout" | "exitCode">): string {
  const text = `${result.stderr}\n${result.stdout}`;
  if (/cannot connect to the docker daemon|is the docker daemon running|error during connect|docker daemon is not running/i.test(text)) {
    return "Docker デーモンに接続できません。Docker Desktop (または dockerd) を起動してください。";
  }
  if (/permission denied while trying to connect/i.test(text)) {
    return "Docker のソケットに接続する権限がありません。ユーザーを docker グループに追加するか、権限を確認してください。";
  }
  if (/is not a docker command|unknown shorthand flag|unknown command/i.test(text) && /compose/i.test(text)) {
    return "docker compose が使えません。Docker Compose プラグインをインストールしてください。";
  }
  const line = text
    .split("\n")
    .map((entry) => entry.trim())
    .find(Boolean);
  const message = line ? (line.length > 300 ? `${line.slice(0, 300)}…` : line) : "";
  return message || `docker が終了コード ${result.exitCode} で失敗しました。`;
}

function notFound(path: string): Error {
  return new Error(
    `docker コマンドが見つかりません (試したパス: ${path})。Docker をインストールするか、プラグイン設定で docker のパスを指定してください。`,
  );
}

function isEnoent(error: unknown): boolean {
  return (error as { code?: unknown } | undefined)?.code === "ENOENT";
}
