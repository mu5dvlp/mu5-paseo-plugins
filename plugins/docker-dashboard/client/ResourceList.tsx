import { FlatList } from "@getpaseo/plugin/client/ui";
import { useDeferredValue, useMemo, type ReactNode } from "react";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import type { Theme } from "./common";
import { filterResources, parseQuery, type ResourceItem } from "./filter";
import type { useResource } from "./useDocker";

interface ResourceListProps {
  theme: Theme;
  compact: boolean;
  resource: ReturnType<typeof useResource>;
  query: string;
  toolbar: ReactNode;
  noun: string;
}

/** イメージ・ボリューム・ネットワークの読み取り専用の一覧。 */
export function ResourceList({ theme, compact, resource, query, toolbar, noun }: ResourceListProps) {
  const c = theme.colors;
  const deferredQuery = useDeferredValue(query);
  const items = useMemo(() => filterResources(resource.data ?? [], deferredQuery), [resource.data, deferredQuery]);
  const pad = compact ? 12 : 20;
  const errorMessage = resource.error instanceof Error ? resource.error.message : resource.error ? String(resource.error) : undefined;

  let empty: ReactNode;
  if (errorMessage) {
    empty = (
      <View style={{ alignItems: "center", gap: 10, paddingVertical: 32 }}>
        <Text selectable style={{ color: c.statusDanger, fontSize: 13, textAlign: "center" }}>
          {errorMessage}
        </Text>
        <Pressable
          onPress={() => void resource.refetch()}
          accessibilityRole="button"
          accessibilityLabel="再試行"
          style={{ borderWidth: 1, borderColor: c.border, borderRadius: 6, paddingHorizontal: 14, paddingVertical: 6 }}
        >
          <Text style={{ color: c.foreground, fontSize: 13 }}>再試行</Text>
        </Pressable>
      </View>
    );
  } else if (!resource.data) {
    empty = (
      <View style={{ alignItems: "center", paddingVertical: 32 }}>
        <ActivityIndicator color={c.foregroundMuted} />
      </View>
    );
  } else {
    empty = (
      <View style={{ alignItems: "center", paddingVertical: 32 }}>
        <Text style={{ color: c.foregroundMuted, fontSize: 13 }}>
          {parseQuery(deferredQuery).length > 0 ? `条件に一致する${noun}はありません` : `${noun}がありません`}
        </Text>
      </View>
    );
  }

  return (
    <FlatList<ResourceItem>
      style={{ flex: 1, backgroundColor: c.surface0 }}
      contentContainerStyle={{ padding: pad, paddingBottom: pad * 2 }}
      data={errorMessage ? [] : items}
      keyExtractor={(item) => item.key}
      renderItem={({ item }) => (
        <View style={{ paddingVertical: 8, paddingHorizontal: 10, gap: 2, borderBottomWidth: 1, borderBottomColor: c.border }}>
          <Text selectable numberOfLines={2} style={{ color: c.foreground, fontSize: 13, fontWeight: "600" }}>
            {item.title}
          </Text>
          {item.subtitle ? (
            <Text selectable numberOfLines={2} style={{ color: c.foregroundMuted, fontSize: 12 }}>
              {item.subtitle}
            </Text>
          ) : null}
        </View>
      )}
      ListHeaderComponent={<View style={{ marginBottom: 6 }}>{toolbar}</View>}
      ListEmptyComponent={empty}
      keyboardShouldPersistTaps="handled"
      initialNumToRender={30}
      windowSize={9}
    />
  );
}
