import type { PluginHostProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { ActivityIndicator, Pressable, View } from "react-native";

type Theme = PluginHostProps["theme"];

/** プロファイルの再読み込みボタン（アイコンのみ）。読み込み中は回転表示に替え、枠の大きさは変えない。 */
export function RefreshButton({ theme, refreshing, onPress }: { theme: Theme; refreshing: boolean; onPress(): void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={refreshing ? "読み込み中" : "プロファイルを再読み込み"}
      accessibilityState={{ disabled: refreshing, busy: refreshing }}
      disabled={refreshing}
      hitSlop={6}
      onPress={onPress}
    >
      <View style={{ width: 22, height: 22, alignItems: "center", justifyContent: "center" }}>
        {refreshing ? (
          <ActivityIndicator size="small" color={theme.colors.foregroundMuted} />
        ) : (
          <Icon name="RefreshCw" size={14} color={theme.colors.foregroundMuted} />
        )}
      </View>
    </Pressable>
  );
}
