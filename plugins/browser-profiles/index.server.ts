import type { PluginServerContext } from "@getpaseo/plugin/server";
import { type ChromeProfile, listChromeProfiles } from "./server/chrome-profiles";
import { listProfileAvatars } from "./server/avatars";
import { bindingSettings, profileAvatarsRpc, profilesListRpc, resolveProfileDir } from "./shared/profiles";

const READ_TIMEOUT_MS = 3000;

async function readProfiles(): Promise<ChromeProfile[] | undefined> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      listChromeProfiles(),
      new Promise<undefined>((resolve) => {
        timer = setTimeout(() => resolve(undefined), READ_TIMEOUT_MS);
      }),
    ]);
  } catch (error) {
    console.error(`Chrome プロファイルの読み取りに失敗: ${error instanceof Error ? error.message : String(error)}`);
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

export function buildInstruction(profile: ChromeProfile | undefined, profileDir: string): string {
  const label = profile?.email ? `「${profile.name}」(${profile.email})` : `「${profile?.name ?? profileDir}」`;
  if (profile?.deviceId) {
    return (
      `Claude in Chrome: このワークスペースでは Chrome プロファイル${label}を使う。` +
      `ブラウザを操作する前に必ず list_connected_browsers を呼び、deviceId が ${profile.deviceId} のブラウザを select_browser で選ぶこと` +
      `（表示名は ${profile.displayName ?? profile.defaultDisplayName ?? "未設定"}）。` +
      `一覧に無ければブラウザを操作せず、そのプロファイルの Chrome を開いて拡張を接続するようユーザーに頼むこと。` +
      `他のプロファイルのブラウザは使わない。`
    );
  }
  const display = profile?.displayName ?? profile?.defaultDisplayName;
  return (
    `Claude in Chrome: このワークスペースでは Chrome プロファイル${label}を使う。` +
    `ブラウザを操作する前に必ず list_connected_browsers を呼び、` +
    (display ? `表示名が「${display}」のブラウザを` : `このプロファイルのブラウザ（deviceId は取得できなかった）を`) +
    `select_browser で選ぶこと。特定できない・一覧に無い場合はブラウザを操作せず、ユーザーに確認すること。` +
    `他のプロファイルのブラウザは使わない。`
  );
}

export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(bindingSettings);

  server.handle(profilesListRpc, async () => (await readProfiles()) ?? []);
  server.handle(profileAvatarsRpc, async () => listProfileAvatars());

  server.addHook("agent.open.before", async ({ request }) => {
    if (request.background || !request.capabilities.appendSystemPrompt) return;
    const state = await settings.read();
    if (state.status !== "ready") return;
    const profileDir = resolveProfileDir(state.values, request.workspaceId, request.cwd);
    if (!profileDir) return;
    const profile = (await readProfiles())?.find((p) => p.dir === profileDir);
    console.log(`Chrome プロファイルを注入: ${profileDir} (deviceId ${profile?.deviceId ? "あり" : "なし"})`);
    return {
      ...request,
      appendSystemPrompt: [...(request.appendSystemPrompt ?? []), buildInstruction(profile, profileDir)],
    };
  });

  return () => {};
}
