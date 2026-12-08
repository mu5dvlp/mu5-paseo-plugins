import type { PluginServerContext } from "@getpaseo/plugin/server";
import { GhCli } from "./server/gh";
import { redactSecrets } from "./server/parse";
import { type AuthState, authStatusRpc, authSwitchRpc, ghSettings, sortAccounts } from "./shared/gh";

export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(ghSettings);
  const cli = new GhCli();

  async function currentSettings() {
    const state = await settings.read();
    return state.status === "ready" ? state.values : ghSettings.schema.parse({});
  }

  async function readState(): Promise<AuthState> {
    const values = await currentSettings();
    cli.setConfiguredPath(values.ghPath);
    const hostname = values.hostname.trim();
    try {
      const accounts = await cli.authStatus(hostname);
      return { accounts: sortAccounts(accounts), hostname, showHostname: values.showHostname };
    } catch (error) {
      const message = redactSecrets(error instanceof Error ? error.message : String(error));
      console.error(`認証状態の取得に失敗: ${message}`);
      return { accounts: [], error: message, hostname, showHostname: values.showHostname };
    }
  }

  server.handle(authStatusRpc, () => readState());

  server.handle(authSwitchRpc, async ({ host, login }) => {
    const values = await currentSettings();
    cli.setConfiguredPath(values.ghPath);
    console.log(`切り替え: ${login}@${host}`);
    await cli.switchAccount(host, login);
    return readState();
  });

  return () => {};
}
