import type { PluginServerContext } from "@getpaseo/plugin/server";
import {
  containerActionRpc,
  dockerSettings,
  imagesRpc,
  logsRpc,
  networksRpc,
  overviewRpc,
  projectActionRpc,
  volumesRpc,
  type DockerSettings,
} from "./shared/docker";
import { DockerCli } from "./server/docker";
import { DockerService } from "./server/service";

export default function contribute(server: PluginServerContext) {
  const settings = server.registerSettings(dockerSettings);
  const docker = new DockerCli();
  const service = new DockerService(docker);

  async function readSettings(): Promise<DockerSettings> {
    const state = await settings.read();
    return state.status === "ready" ? state.values : dockerSettings.schema.parse({});
  }

  /** 設定の docker パスを、呼び出しのたびに反映する。 */
  function withSettings<Input, Output>(run: (input: Input) => Promise<Output>) {
    return async (input: Input): Promise<Output> => {
      docker.setConfiguredPath((await readSettings()).dockerPath.trim());
      return run(input);
    };
  }

  server.handle(overviewRpc, withSettings(() => service.overview()));
  server.handle(imagesRpc, withSettings(() => service.images()));
  server.handle(volumesRpc, withSettings(() => service.volumes()));
  server.handle(networksRpc, withSettings(() => service.networks()));
  server.handle(containerActionRpc, withSettings(({ id, action }) => service.containerAction(id, action)));
  server.handle(projectActionRpc, withSettings(({ project, action }) => service.projectAction(project, action)));
  server.handle(logsRpc, withSettings(({ id, tail }) => service.logs(id, tail)));

  return () => {};
}
