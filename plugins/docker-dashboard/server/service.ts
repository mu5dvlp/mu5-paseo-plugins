import { existsSync } from "node:fs";
import {
  CONTAINER_ID_PATTERN,
  PROJECT_NAME_PATTERN,
  type ComposeProject,
  type DockerAction,
  type DockerOverview,
} from "../shared/docker";
import { ACTION_TIMEOUT_MS, LIST_TIMEOUT_MS, describeFailure, type DockerClient } from "./docker";
import {
  groupContainers,
  mergeLogs,
  parseComposeLs,
  parseImages,
  parseJsonLines,
  parseNetworks,
  parseVolumes,
} from "./parse";

const PS_ARGS = ["ps", "-a", "--no-trunc", "--format", "{{json .}}"];
/** ログは末尾この文字数に切る。 */
export const LOG_MAX_CHARS = 200_000;

export type Result<T> = ({ ok: true } & T) | { ok: false; error: string };

/** RPC の中身。docker の呼び出しは `DockerClient` 経由だけ。 */
export class DockerService {
  constructor(private readonly docker: DockerClient) {}

  async overview(): Promise<Result<Omit<DockerOverview, "ok">>> {
    return guard(async () => {
      const [ps, ls] = await Promise.all([
        this.docker.runOk(PS_ARGS, { timeout: LIST_TIMEOUT_MS }),
        // 停止中のプロジェクトを拾うための補助。失敗しても全体は落とさない。
        this.docker
          .run(["compose", "ls", "-a", "--format", "json"], { timeout: LIST_TIMEOUT_MS })
          .then((result) => (result.exitCode === 0 ? parseComposeLs(result.stdout) : []))
          .catch(() => []),
      ]);
      const { projects, standalone } = groupContainers(parseJsonLines(ps.stdout), ls);
      return { projects, standalone, fetchedAt: new Date().toISOString() };
    });
  }

  async images() {
    return guard(async () => {
      const result = await this.docker.runOk(["images", "--format", "{{json .}}"], { timeout: LIST_TIMEOUT_MS });
      return { images: parseImages(parseJsonLines(result.stdout)) };
    });
  }

  async volumes() {
    return guard(async () => {
      const result = await this.docker.runOk(["volume", "ls", "--format", "{{json .}}"], { timeout: LIST_TIMEOUT_MS });
      return { volumes: parseVolumes(parseJsonLines(result.stdout)) };
    });
  }

  async networks() {
    return guard(async () => {
      const result = await this.docker.runOk(["network", "ls", "--no-trunc", "--format", "{{json .}}"], {
        timeout: LIST_TIMEOUT_MS,
      });
      return { networks: parseNetworks(parseJsonLines(result.stdout)) };
    });
  }

  /** 実在するコンテナの ID (フル) を返す。短縮 ID は前方一致で 1 件に決まるときだけ受け付ける。 */
  private async resolveContainer(id: string): Promise<string> {
    if (!CONTAINER_ID_PATTERN.test(id)) throw new Error("コンテナ ID の形式が正しくありません。");
    const result = await this.docker.runOk(["ps", "-a", "--no-trunc", "--format", "{{.ID}}"], {
      timeout: LIST_TIMEOUT_MS,
    });
    const matches = result.stdout
      .split("\n")
      .map((line) => line.trim().toLowerCase())
      .filter((known) => known === id || (id.length < 64 && known.startsWith(id)));
    if (matches.length !== 1) throw new Error("コンテナが見つかりません。一覧を更新してください。");
    return matches[0]!;
  }

  async containerAction(id: string, action: DockerAction) {
    return guard(async () => {
      const full = await this.resolveContainer(id);
      // `--` で、ID がオプションとして解釈されるのを防ぐ。
      await this.docker.runOk(["container", action, "--", full], { timeout: ACTION_TIMEOUT_MS });
      return {};
    });
  }

  async projectAction(name: string, action: DockerAction) {
    return guard(async () => {
      if (!PROJECT_NAME_PATTERN.test(name)) throw new Error("プロジェクト名の形式が正しくありません。");
      const project = await this.findProject(name);
      if (!project) throw new Error("プロジェクトが見つかりません。一覧を更新してください。");

      // まずラベルだけで実行する (compose ファイルを読まないので、ファイルが消えていても動く)。
      const first = await this.docker.run(["compose", "-p", name, action], { timeout: ACTION_TIMEOUT_MS });
      if (first.exitCode === 0) return {};

      // 設定ファイルが要る場合だけ、実在するファイルを渡して取り直す。start / stop / restart は何度実行しても同じ結果。
      const files = project.configFiles.filter((file) => existsSync(file));
      if (files.length === 0) throw new Error(describeFailure(first));
      const args = ["compose", "-p", name];
      for (const file of files) args.push("-f", file);
      if (project.workingDir && existsSync(project.workingDir)) args.push("--project-directory", project.workingDir);
      args.push(action);
      const second = await this.docker.run(args, { timeout: ACTION_TIMEOUT_MS });
      if (second.exitCode !== 0) throw new Error(describeFailure(second));
      return {};
    });
  }

  private async findProject(name: string): Promise<ComposeProject | undefined> {
    const overview = await this.overview();
    if (!overview.ok) throw new Error(overview.error);
    return overview.projects.find((project) => project.name === name);
  }

  async logs(id: string, tail: number) {
    return guard(async () => {
      const full = await this.resolveContainer(id);
      const result = await this.docker.runOk(["logs", "--tail", String(tail), "--timestamps", "--", full], {
        timeout: LIST_TIMEOUT_MS,
        maxBuffer: 64 * 1024 * 1024,
      });
      let text = mergeLogs(result.stdout, result.stderr);
      let truncated = false;
      if (text.length > LOG_MAX_CHARS) {
        truncated = true;
        text = text.slice(-LOG_MAX_CHARS);
        const newline = text.indexOf("\n");
        if (newline >= 0) text = text.slice(newline + 1);
      }
      return { text, truncated };
    });
  }
}

async function guard<T extends object>(run: () => Promise<T>): Promise<Result<T>> {
  try {
    return { ok: true, ...(await run()) };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}
