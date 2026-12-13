import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { useState } from "react";
import { ContainerList } from "./ContainerList";
import { ResourceList } from "./ResourceList";
import { Toolbar, type TabSpec } from "./Toolbar";
import { useOverview, useResource, type ResourceKind } from "./useDocker";

export const SCREEN_ID = "dashboard";

type Tab = "containers" | ResourceKind;

const TABS: readonly TabSpec<Tab>[] = [
  { value: "containers", label: "コンテナ" },
  { value: "images", label: "イメージ" },
  { value: "volumes", label: "ボリューム" },
  { value: "networks", label: "ネットワーク" },
];

const NOUN: Record<ResourceKind, string> = { images: "イメージ", volumes: "ボリューム", networks: "ネットワーク" };

export function DockerScreen({ theme, layout }: PluginScreenProps) {
  const [tab, setTab] = useState<Tab>("containers");
  const [query, setQuery] = useState("");
  const overview = useOverview();
  const resource = useResource(tab === "containers" ? "images" : tab, tab !== "containers");
  const active = tab === "containers" ? overview : resource;

  const toolbar = (
    <Toolbar
      theme={theme}
      compact={layout.compact}
      tabs={TABS}
      tab={tab}
      onTab={(next) => setTab(next as Tab)}
      query={query}
      onQuery={setQuery}
      placeholder={tab === "containers" ? "プロジェクト・サービス・イメージ・ポートで検索" : "名前で検索"}
      refreshing={active.isFetching}
      onRefresh={() => void active.refetch()}
    />
  );

  if (tab === "containers") {
    return <ContainerList theme={theme} compact={layout.compact} overview={overview} query={query} toolbar={toolbar} />;
  }
  return (
    <ResourceList theme={theme} compact={layout.compact} resource={resource} query={query} toolbar={toolbar} noun={NOUN[tab]} />
  );
}
