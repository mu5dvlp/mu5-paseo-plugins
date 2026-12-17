import { useRpc, useSettings } from "@getpaseo/plugin/client";
import { useQuery } from "@tanstack/react-query";
import { type BindingValues, bindingSettings, profilesListRpc } from "../shared/profiles";

export const PROFILES_QUERY_KEY = ["browserProfiles", "list"] as const;

export function useProfiles() {
  const list = useRpc(profilesListRpc);
  return useQuery({
    queryKey: PROFILES_QUERY_KEY,
    queryFn: () => list({}),
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  });
}

/** バインド設定の読み書き。保存が競合したら読み直す。 */
export function useBindings() {
  const settings = useSettings(bindingSettings);
  const values = settings.status === "ready" ? settings.values : undefined;
  async function update(mutate: (current: BindingValues) => BindingValues): Promise<void> {
    if (settings.status !== "ready") return;
    const ok = await settings.save(mutate(settings.values), settings.revision);
    if (!ok) await settings.reload();
  }
  return { values, update, saveError: settings.saveError, status: settings.status };
}
