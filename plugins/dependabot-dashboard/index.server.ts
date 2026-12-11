import type { PluginServerContext } from "@getpaseo/plugin/server";
import {
  dashboardSettings,
  overviewRpc,
  refreshRpc,
  snapshotRpc,
  type DashboardSettings,
} from "./shared/alerts";
import { GhCli } from "./server/gh";
import { DashboardStore } from "./server/store";

export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(dashboardSettings);

  async function readSettings(): Promise<DashboardSettings> {
    const state = await settings.read();
    return state.status === "ready" ? state.values : dashboardSettings.schema.parse({});
  }

  const store = new DashboardStore({
    gh: new GhCli(),
    readSettings,
    events: {
      onStart: () => console.log("Dependabot アラートの取得を開始します。"),
      onDone: (snapshot, ms) => {
        const alerts = snapshot.repos.reduce((n, repo) => n + repo.alerts.length, 0);
        console.log(
          `Dependabot アラートを取得しました: ${alerts} 件 / ${snapshot.repos.length} リポジトリ (${(ms / 1000).toFixed(1)} 秒)`,
        );
      },
      onError: (message) => console.error(`Dependabot アラートの取得に失敗: ${message}`),
    },
  });

  server.handle(overviewRpc, () => store.overview());
  server.handle(snapshotRpc, () => store.snapshot());
  server.handle(refreshRpc, () => store.refresh());

  return () => store.dispose();
}
