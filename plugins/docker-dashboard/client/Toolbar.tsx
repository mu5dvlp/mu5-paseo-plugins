import { Icon, TextInput } from "@getpaseo/plugin/client/ui";
import { ActivityIndicator, Pressable, Text, View } from "react-native";
import { Chip, type Theme } from "./common";

export interface TabSpec<T extends string> {
  value: T;
  label: string;
}

interface ToolbarProps<T extends string> {
  theme: Theme;
  compact: boolean;
  /** 見出し (パネルでは無い)。 */
  heading?: string;
  tabs?: readonly TabSpec<T>[];
  tab?: T;
  onTab?(tab: string): void;
  query: string;
  onQuery(query: string): void;
  placeholder: string;
  refreshing: boolean;
  onRefresh(): void;
  error?: string;
}

/** タブ・更新・検索。FlatList のヘッダーに「要素」として渡す (関数のまま渡すと入力のたびに作り直されフォーカスを失う)。 */
export function Toolbar<T extends string>(props: ToolbarProps<T>) {
  const c = props.theme.colors;
  return (
    <View style={{ gap: props.compact ? 10 : 12 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <View style={{ flex: 1, flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          {props.heading ? (
            <Text style={{ color: c.foreground, fontSize: 14, fontWeight: "600", alignSelf: "center", marginRight: 6 }}>
              {props.heading}
            </Text>
          ) : null}
          {props.tabs?.map((tab) => (
            <Chip
              key={tab.value}
              theme={props.theme}
              label={tab.label}
              selected={props.tab === tab.value}
              onPress={() => props.onTab?.(tab.value)}
            />
          ))}
        </View>
        <Pressable
          onPress={props.onRefresh}
          disabled={props.refreshing}
          accessibilityRole="button"
          accessibilityLabel={props.refreshing ? "更新中" : "更新"}
          accessibilityState={{ disabled: props.refreshing, busy: props.refreshing }}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            borderWidth: 1,
            borderColor: c.border,
            borderRadius: 6,
            paddingHorizontal: 10,
            paddingVertical: 5,
          }}
        >
          {props.refreshing ? (
            <ActivityIndicator size="small" color={c.foregroundMuted} />
          ) : (
            <Icon name="RefreshCw" size={14} color={c.foreground} />
          )}
          <Text style={{ color: c.foreground, fontSize: 12 }}>更新</Text>
        </Pressable>
      </View>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: 8,
          backgroundColor: c.surface2,
          borderColor: c.border,
          borderWidth: 1,
          borderRadius: 8,
          paddingHorizontal: 10,
        }}
      >
        <Icon name="Search" size={15} color={c.foregroundMuted} />
        <TextInput
          value={props.query}
          onChangeText={props.onQuery}
          placeholder={props.placeholder}
          placeholderTextColor={c.foregroundMuted}
          accessibilityLabel="検索"
          autoCapitalize="none"
          autoCorrect={false}
          style={{ flex: 1, minWidth: 0, paddingVertical: 8, color: c.foreground, fontSize: 13 }}
        />
      </View>
      {props.error ? (
        <Text selectable style={{ color: c.statusDanger, fontSize: 12 }}>
          {props.error}
        </Text>
      ) : null}
    </View>
  );
}
