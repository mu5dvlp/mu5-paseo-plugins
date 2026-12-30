import type { PluginHostProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { Pressable, Text } from "react-native";

export type Theme = PluginHostProps["theme"];

export function IconButton({
  theme,
  icon,
  label,
  onPress,
  disabled,
}: {
  theme: Theme;
  icon: string;
  label: string;
  onPress(): void;
  disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled }}
      style={{ paddingHorizontal: 6, paddingVertical: 5, borderRadius: 6, opacity: disabled ? 0.35 : 1 }}
    >
      <Icon name={icon} size={16} color={theme.colors.foreground} />
    </Pressable>
  );
}

export function Message({ theme, text }: { theme: Theme; text: string }) {
  return <Text style={{ color: theme.colors.foregroundMuted, padding: 16, fontSize: 13 }}>{text}</Text>;
}
