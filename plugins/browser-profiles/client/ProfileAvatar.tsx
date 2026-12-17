import type { PluginHostProps } from "@getpaseo/plugin/client";
import { Image, type StyleProp, Text, View, type ViewStyle } from "react-native";
import { useAvatars } from "./hooks";

type Theme = PluginHostProps["theme"];

/** プロファイルの画像。無いときはプロファイル色の丸に頭文字を出す。 */
export function ProfileAvatar({
  theme,
  dir,
  name,
  size = 24,
  style,
}: {
  theme: Theme;
  dir: string;
  name: string;
  size?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const avatars = useAvatars();
  const avatar = avatars.data?.[dir];
  // 行の中で縮められると楕円になるので、枠を固定する（flexShrink: 0）。丸の切り抜きは外側の View で行う。
  // 画像を通常の配置で置くと数 px 下にずれ、丸の上が欠けて平らに見えた。絶対配置で枠の左上に固定する。
  const round = { width: size, height: size, minWidth: size, minHeight: size, borderRadius: size / 2, flexShrink: 0, overflow: "hidden" as const };
  if (avatar?.image) {
    return (
      <View style={[round, style]}>
        <Image
          source={{ uri: avatar.image }}
          resizeMode="cover"
          style={{ position: "absolute", top: 0, left: 0, width: size, height: size, margin: 0 }}
          accessibilityIgnoresInvertColors
        />
      </View>
    );
  }
  const initial = Array.from(name.trim())[0]?.toUpperCase() ?? "?";
  return (
    <View
      style={[{ ...round, alignItems: "center", justifyContent: "center", backgroundColor: avatar?.color ?? theme.colors.surface2 }, style]}
    >
      <Text style={{ color: avatar?.color ? "#ffffff" : theme.colors.foregroundMuted, fontSize: Math.round(size * 0.45), fontWeight: "600" }}>
        {initial}
      </Text>
    </View>
  );
}
