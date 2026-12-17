import type { PluginHostProps } from "@getpaseo/plugin/client";
import { Image, Text, View } from "react-native";
import { useAvatars } from "./hooks";

type Theme = PluginHostProps["theme"];

/** プロファイルの画像。無いときはプロファイル色の丸に頭文字を出す。 */
export function ProfileAvatar({ theme, dir, name, size = 24 }: { theme: Theme; dir: string; name: string; size?: number }) {
  const avatars = useAvatars();
  const avatar = avatars.data?.[dir];
  // 行の中で縮められると楕円になり、cover で上下が切れる。枠を固定し（flexShrink: 0）、
  // 丸の切り抜きは外側の View（overflow: hidden）で行い、画像は枠いっぱいに敷く。
  const round = { width: size, height: size, minWidth: size, minHeight: size, borderRadius: size / 2, flexShrink: 0, overflow: "hidden" as const };
  if (avatar?.image) {
    return (
      <View style={round}>
        <Image source={{ uri: avatar.image }} resizeMode="cover" style={{ width: size, height: size }} accessibilityIgnoresInvertColors />
      </View>
    );
  }
  const initial = Array.from(name.trim())[0]?.toUpperCase() ?? "?";
  return (
    <View
      style={{ ...round, alignItems: "center", justifyContent: "center", backgroundColor: avatar?.color ?? theme.colors.surface2 }}
    >
      <Text style={{ color: avatar?.color ? "#ffffff" : theme.colors.foregroundMuted, fontSize: Math.round(size * 0.45), fontWeight: "600" }}>
        {initial}
      </Text>
    </View>
  );
}
