import type { PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import { Pressable, Text, View } from "react-native";
import { contextMenuProps } from "./web";

type Colors = PluginWorkspacePanelProps["theme"]["colors"];

export type MenuEntry =
  | {
      kind: "item";
      key: string;
      label: string;
      /** Lucide icon name. */
      icon?: string;
      destructive?: boolean;
      disabled?: boolean;
      onPress: () => void;
    }
  | { kind: "header"; key: string; label: string }
  | { kind: "separator"; key: string };

const MENU_WIDTH = 240;
const ITEM_HEIGHT = 30;
const HEADER_HEIGHT = 24;
const SEPARATOR_HEIGHT = 1 + 8;
const PADDING = 4;
const MARGIN = 4;

function estimateHeight(entries: readonly MenuEntry[]): number {
  let height = PADDING * 2 + 2;
  for (const entry of entries) {
    height +=
      entry.kind === "item" ? ITEM_HEIGHT : entry.kind === "header" ? HEADER_HEIGHT : SEPARATOR_HEIGHT;
  }
  return height;
}

/** A menu over the whole panel; `anchor` is in the panel's own coordinates. */
export function ContextMenu({
  anchor,
  bounds,
  entries,
  colors,
  onClose,
}: {
  anchor: { x: number; y: number };
  bounds: { width: number; height: number };
  entries: readonly MenuEntry[];
  colors: Colors;
  onClose: () => void;
}) {
  const width = Math.min(MENU_WIDTH, Math.max(0, bounds.width - 8));
  const height = estimateHeight(entries);
  const left = Math.max(MARGIN, Math.min(anchor.x, bounds.width - width - MARGIN));
  const top = Math.max(
    MARGIN,
    anchor.y + height > bounds.height - MARGIN ? anchor.y - height : anchor.y,
  );
  return (
    <View style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0, zIndex: 10 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="メニューを閉じる"
        onPress={onClose}
        {...contextMenuProps(onClose)}
        style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
      />
      <View
        accessibilityRole="menu"
        style={{
          position: "absolute",
          left,
          top,
          width,
          padding: PADDING,
          borderRadius: 8,
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: colors.surface1,
          shadowColor: "#000",
          shadowOpacity: 0.25,
          shadowRadius: 12,
          shadowOffset: { width: 0, height: 4 },
          elevation: 8,
        }}
      >
        {entries.map((entry) => {
          if (entry.kind === "separator") {
            return (
              <View
                key={entry.key}
                style={{ height: 1, marginVertical: 4, backgroundColor: colors.border }}
              />
            );
          }
          if (entry.kind === "header") {
            return (
              <View key={entry.key} style={{ height: HEADER_HEIGHT, justifyContent: "center", paddingHorizontal: 8 }}>
                <Text numberOfLines={1} style={{ fontSize: 11, color: colors.foregroundMuted }}>
                  {entry.label}
                </Text>
              </View>
            );
          }
          const color = entry.disabled
            ? colors.foregroundMuted
            : entry.destructive
              ? colors.statusDanger
              : colors.foreground;
          return (
            <Pressable
              key={entry.key}
              accessibilityRole="menuitem"
              accessibilityLabel={entry.label}
              accessibilityState={{ disabled: Boolean(entry.disabled) }}
              disabled={entry.disabled}
              onPress={() => {
                onClose();
                entry.onPress();
              }}
              style={({ pressed, hovered }: { pressed: boolean; hovered?: boolean }) => ({
                height: ITEM_HEIGHT,
                flexDirection: "row",
                alignItems: "center",
                gap: 8,
                paddingHorizontal: 8,
                borderRadius: 4,
                backgroundColor: !entry.disabled && (pressed || hovered) ? colors.surface2 : "transparent",
              })}
            >
              {entry.icon ? <Icon name={entry.icon} size={14} color={color} /> : null}
              <Text numberOfLines={1} style={{ flex: 1, fontSize: 13, color }}>
                {entry.label}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
