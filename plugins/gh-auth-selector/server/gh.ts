import { execCommand } from "@getpaseo/plugin/server";
import { existsSync } from "node:fs";
import type { GhAccount } from "../shared/gh";
import { parseAuthStatusJson, parseAuthStatusText, redactSecrets } from "./parse";

/** デーモンの PATH が最小構成のときに探す一般的なインストール先。 */
const FALLBACK_PATHS = [
  "/opt/homebrew/bin/gh",
  "/usr/local/bin/gh",
  "/usr/bin/gh",
  "/home/linuxbrew/.linuxbrew/bin/gh",
  "C:\\Program Files\\GitHub CLI\\gh.exe",
];

interface GhResult {
  stdout: string;
  stderr: string;
  exitCode: number;
}

/**
 * gh コマンドの薄いラッパー。トークンを取得するフラグ (--show-token) は決して使わない。
 */
export class GhCli {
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

  /** 非 0 終了でも例外にせず結果を返す (gh auth status は問題のあるアカウントがあると 1 で終わる)。 */
  async run(args: string[]): Promise<GhResult> {
    try {
      return await exec(this.executable, args);
    } catch (error) {
      if (!isEnoent(error) || this.configuredPath.trim()) {
        if (isEnoent(error)) throw notFound(this.executable);
        throw error;
      }
      const fallback = FALLBACK_PATHS.find((candidate) => existsSync(candidate));
      if (!fallback) throw notFound(this.executable);
      console.log(`PATH で gh が見つからないため ${fallback} を使用します。`);
      this.detectedPath = fallback;
      return await exec(fallback, args);
    }
  }

  async authStatus(hostname: string): Promise<GhAccount[]> {
    const hostArgs = hostname ? ["--hostname", hostname] : [];
    const json = await this.run(["auth", "status", "--json", "hosts", ...hostArgs]);
    const combined = `${json.stdout}\n${json.stderr}`;
    if (json.stdout.trim().startsWith("{")) {
      return parseAuthStatusJson(json.stdout);
    }
    if (json.exitCode !== 0 && !/unknown flag|--json/i.test(combined)) {
      // 未ログインなど。テキストのパースも試し、空なら空配列を返す。
      const accounts = parseAuthStatusText(combined);
      if (accounts.length > 0) return accounts;
      if (/not logged in/i.test(combined)) return [];
      throw new Error(firstLine(combined) || `gh auth status が終了コード ${json.exitCode} で失敗しました。`);
    }
    // --json 非対応の古い gh。
    const text = await this.run(["auth", "status", ...hostArgs]);
    return parseAuthStatusText(`${text.stdout}\n${text.stderr}`);
  }

  async switchAccount(host: string, login: string): Promise<void> {
    const result = await this.run(["auth", "switch", "--hostname", host, "--user", login]);
    if (result.exitCode !== 0) {
      throw new Error(
        `gh auth switch に失敗しました: ${firstLine(`${result.stderr}\n${result.stdout}`)}`,
      );
    }
  }
}

async function exec(command: string, args: string[]): Promise<GhResult> {
  try {
    const { stdout, stderr } = await execCommand(command, args, {
      timeout: 15_000,
      maxBuffer: 4 * 1024 * 1024,
      env: { ...process.env, GH_PROMPT_DISABLED: "1", NO_COLOR: "1" },
    });
    return { stdout, stderr, exitCode: 0 };
  } catch (error) {
    if (isEnoent(error)) throw error;
    const failure = error as { stdout?: string; stderr?: string; code?: number | string; killed?: boolean };
    if (failure.killed) throw new Error(`gh ${args.join(" ")} がタイムアウトしました。`);
    return {
      stdout: failure.stdout ?? "",
      stderr: failure.stderr ?? "",
      exitCode: typeof failure.code === "number" ? failure.code : 1,
    };
  }
}

function notFound(path: string): Error {
  return new Error(
    `gh コマンドが見つかりません (試したパス: ${path})。GitHub CLI をインストールするか、プラグイン設定で gh のパスを指定してください。`,
  );
}

function firstLine(text: string): string {
  return redactSecrets(text.trim().split(/\r?\n/).find((l) => l.trim()) ?? "").trim();
}

function isEnoent(error: unknown): boolean {
  return (error as { code?: unknown } | undefined)?.code === "ENOENT";
}
