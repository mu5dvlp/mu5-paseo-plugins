import { execCommand } from "@getpaseo/plugin/server";
import { existsSync } from "node:fs";
import { firstLine } from "./redact";

/** デーモンの PATH が最小構成のときに探す一般的なインストール先。 */
const FALLBACK_PATHS = [
  "/opt/homebrew/bin/gh",
  "/usr/local/bin/gh",
  "/usr/bin/gh",
  "/home/linuxbrew/.linuxbrew/bin/gh",
  "C:\\Program Files\\GitHub CLI\\gh.exe",
];

const HOST = "github.com";

interface GhResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

export interface GraphqlResult {
  /** GraphQL の data。部分成功のときも入る。 */
  data: unknown;
  /** GraphQL の errors の message (トークンを伏せ、短くしたもの)。 */
  errors: string[];
}

/** scan / store が使う gh の窓口。テストで差し替えられるよう型だけ分ける。 */
export interface GhClient {
  graphql(
    query: string,
    variables?: Record<string, string>,
    signal?: AbortSignal,
  ): Promise<GraphqlResult>;
  /** アクティブな gh アカウント。ローカル参照のみ。失敗したら ""。 */
  activeUser(signal?: AbortSignal): Promise<string>;
  setConfiguredPath(path: string): void;
}

/**
 * gh コマンドの薄いラッパー。読み取り (query) 専用。
 * トークンを取得するコマンド・フラグや hosts.yml の読み取りは決して使わない。
 */
export class GhCli implements GhClient {
  private detectedPath: string | undefined;

  constructor(private configuredPath = "") {}

  setConfiguredPath(path: string): void {
    if (path === this.configuredPath) return;
    this.configuredPath = path;
    this.detectedPath = undefined;
  }

  private get executable(): string {
    return this.configuredPath.trim() || this.detectedPath || "gh";
  }

  /** 非 0 終了でも例外にせず結果を返す (GraphQL は部分成功でも 1 で終わる)。 */
  private async run(args: string[], signal?: AbortSignal): Promise<GhResult> {
    try {
      return await exec(this.executable, args, signal);
    } catch (error) {
      if (!isEnoent(error)) throw error;
      if (this.configuredPath.trim()) throw notFound(this.executable);
      const fallback = FALLBACK_PATHS.find((candidate) => existsSync(candidate));
      if (!fallback) throw notFound(this.executable);
      console.log(`PATH で gh が見つからないため ${fallback} を使用します。`);
      this.detectedPath = fallback;
      return await exec(fallback, args, signal);
    }
  }

  async graphql(
    query: string,
    variables: Record<string, string> = {},
    signal?: AbortSignal,
  ): Promise<GraphqlResult> {
    // 文字列は必ず -f (raw)。-F は @file や型変換を解釈するので使わない。
    const args = ["api", "graphql", "--hostname", HOST, "-f", `query=${query}`];
    for (const [key, value] of Object.entries(variables)) args.push("-f", `${key}=${value}`);
    const result = await this.run(args, signal);

    const body = parseJson(result.stdout);
    const combined = `${result.stderr}\n${result.stdout}`;
    if (body && typeof body === "object") {
      const { data, errors, message, status } = body as {
        data?: unknown;
        errors?: unknown;
        message?: unknown;
        status?: unknown;
      };
      const messages = errorMessages(errors);
      if (data !== undefined && data !== null) return { data, errors: messages };
      if (String(status) === "401" || /bad credentials/i.test(String(message ?? ""))) {
        throw new Error("GitHub の認証に失敗しました。`gh auth login` でログインし直してください。");
      }
      const reason =
        messages[0] ?? (typeof message === "string" ? firstLine(message) : "") ?? "";
      throw new Error(reason || firstLine(result.stderr) || "GraphQL の応答に data がありません。");
    }

    if (/gh auth login|not logged in|authentication required/i.test(combined)) {
      throw new Error("GitHub にログインしていません。`gh auth login` でログインしてください。");
    }
    throw new Error(
      firstLine(combined) || `gh api graphql が終了コード ${result.exitCode} で失敗しました。`,
    );
  }

  async activeUser(signal?: AbortSignal): Promise<string> {
    try {
      const result = await this.run(["config", "get", "user", "-h", HOST], signal);
      return result.exitCode === 0 ? result.stdout.trim() : "";
    } catch {
      return "";
    }
  }
}

async function exec(command: string, args: string[], signal?: AbortSignal): Promise<GhResult> {
  try {
    const { stdout, stderr } = await execCommand(command, args, {
      timeout: 60_000,
      maxBuffer: 32 * 1024 * 1024,
      env: { ...process.env, GH_PROMPT_DISABLED: "1", NO_COLOR: "1" },
      signal,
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
    if (signal?.aborted || failure.name === "AbortError") throw new Error("中止しました。");
    if (failure.killed) throw new Error("gh がタイムアウトしました。");
    return {
      stdout: failure.stdout ?? "",
      stderr: failure.stderr ?? "",
      exitCode: typeof failure.code === "number" ? failure.code : 1,
    };
  }
}

function parseJson(text: string): unknown {
  const trimmed = text.trim();
  if (!trimmed.startsWith("{")) return undefined;
  try {
    return JSON.parse(trimmed);
  } catch {
    return undefined;
  }
}

function errorMessages(errors: unknown): string[] {
  if (!Array.isArray(errors)) return [];
  const messages: string[] = [];
  for (const entry of errors) {
    const message = (entry as { message?: unknown } | null)?.message;
    if (typeof message === "string" && message.trim()) messages.push(firstLine(message));
  }
  return messages;
}

function notFound(path: string): Error {
  return new Error(
    `gh コマンドが見つかりません (試したパス: ${path})。GitHub CLI をインストールするか、プラグイン設定で gh のパスを指定してください。`,
  );
}

function isEnoent(error: unknown): boolean {
  return (error as { code?: unknown } | undefined)?.code === "ENOENT";
}

