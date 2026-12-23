import type { PluginClientContext } from "@getpaseo/plugin/client";
import { PermissionPreview } from "./client/PermissionPreview";

export default function contribute(client: PluginClientContext) {
  // addChatFooterItem は Paseo 0.22.2 以降。古いホストでは何もしない。
  if (!client.addChatFooterItem) return () => {};
  const remove = client.addChatFooterItem({ id: "command-breakdown", Component: PermissionPreview });
  return () => {
    remove();
  };
}
