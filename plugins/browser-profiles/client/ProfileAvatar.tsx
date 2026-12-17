import type { PluginHostProps } from "@getpaseo/plugin/client";
import { Image, Text, View } from "react-native";
import { useAvatars } from "./hooks";

type Theme = PluginHostProps["theme"];

/** プロファイルの画像。無いときはプロファイル色の丸に頭文字を出す。 */
export function ProfileAvatar({ theme, dir, name, size = 24 }: { theme: Theme; dir: string; name: string; size?: number }) {
  const avatars = useAvatars();
  const avatar = avatars.data?.[dir];
  const round = { width: size, height: size, borderRadius: size / 2 };
  if (avatar?.image) {
    return <Image source={{ uri: avatar.image }} style={round} accessibilityIgnoresInvertColors />;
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
