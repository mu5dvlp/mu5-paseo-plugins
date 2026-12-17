import type { PluginClientContext } from "@getpaseo/plugin/client";
import { ActivityScreen, SCREEN_ID } from "./client/ActivityScreen";
import { activityIcon } from "./client/icons";
import { ActivitySidebarItem } from "./client/SidebarItem";

export default function contribute(client: PluginClientContext) {
  const removers = [
    client.addScreen({ id: SCREEN_ID, title: "稼働状況", Component: ActivityScreen }),
    client.addSidebarHeaderItem({ id: "activity", title: "稼働状況", Component: ActivitySidebarItem }),
    client.addCommandCenterItem({
      id: "open-activity",
      title: "稼働状況を開く (Paseo を閉じても大丈夫か確認)",
      icon: activityIcon,
      keywords: ["activity", "status", "quit", "close", "稼働", "終了", "閉じる", "実行中"],
      context: "global",
      onSelect({ openScreen }) {
        openScreen({ screenId: SCREEN_ID });
      },
    }),
  ];
  return () => {
    for (const remove of removers) remove();
  };
}
