import { defineRpc, defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

/** Chrome の 1 プロファイル。Claude in Chrome 拡張を持つ場合は deviceId などが入る。 */
export const chromeProfileSchema = z.object({
  /** プロファイルのディレクトリ名 (例: "Default", "Profile 3")。バインドのキーに使う。 */
  dir: z.string(),
  name: z.string(),
  email: z.string(),
  hasClaudeExtension: z.boolean(),
  deviceId: z.string().optional(),
  displayName: z.string().optional(),
  defaultDisplayName: z.string().optional(),
  error: z.string().optional(),
});
export type ChromeProfileInfo = z.infer<typeof chromeProfileSchema>;

export const profilesListRpc = defineRpc({
  name: "browser-profiles.list",
  input: z.object({}),
  output: z.array(chromeProfileSchema),
});

/** プロファイルの画像（データ URI）と色。キーはプロファイルのディレクトリ名。一覧とは別に、まれにだけ取る。 */
export const profileAvatarsRpc = defineRpc({
  name: "browser-profiles.avatars",
  input: z.object({}),
  output: z.record(z.string(), z.object({ image: z.string().optional(), color: z.string().optional() })),
});

export const pathBindingSchema = z.object({
  path: z.string(),
  profileDir: z.string(),
});
export type PathBinding = z.infer<typeof pathBindingSchema>;

export const bindingSettings = defineSettings({
  id: "bindings",
  scope: "host",
  version: 1,
  schema: z.object({
    /** ワークスペース ID → Chrome プロファイルのディレクトリ名。 */
    workspaceBindings: z.record(z.string(), z.string()).default({}),
    /** パス (前方一致、境界考慮) → Chrome プロファイルのディレクトリ名。 */
    pathBindings: z.array(pathBindingSchema).default([]),
  }),
});
export type BindingValues = z.infer<typeof bindingSettings.schema>;

function trimSlash(p: string): string {
  return p.length > 1 ? p.replace(/\/+$/, "") : p;
}

/** ワークスペースのバインドを優先し、なければ cwd を含む最長のパスバインドを返す。 */
export function resolveProfileDir(
  values: Pick<BindingValues, "workspaceBindings" | "pathBindings">,
  workspaceId: string | null,
  cwd: string,
): string | undefined {
  if (workspaceId) {
    const dir = values.workspaceBindings[workspaceId];
    if (dir) return dir;
  }
  const target = trimSlash(cwd);
  let best: PathBinding | undefined;
  for (const binding of values.pathBindings) {
    const base = trimSlash(binding.path.trim());
    if (!base || !binding.profileDir) continue;
    const inside = target === base || target.startsWith(base === "/" ? "/" : `${base}/`);
    if (inside && (!best || trimSlash(best.path.trim()).length < base.length)) best = binding;
  }
  return best?.profileDir;
}

export function formatDeviceId(id: string | undefined): string {
  return id ?? "-";
}
