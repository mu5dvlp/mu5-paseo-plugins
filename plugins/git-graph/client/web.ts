import { Platform } from "react-native";

interface NativeMouseEvent {
  clientX?: number;
  clientY?: number;
  pageX?: number;
  pageY?: number;
}

interface ContextMenuEvent {
  preventDefault?: () => void;
  nativeEvent?: NativeMouseEvent;
}

/**
 * Props that open a context menu on right-click. react-native-web's Pressable forwards
 * `onContextMenu` to the DOM, but React Native's types do not know it, so callers spread this in.
 * Empty on native, where long-press is used instead.
 */
export function contextMenuProps(
  open: (point: { pageX: number; pageY: number }) => void,
): Record<string, unknown> {
  if (Platform.OS !== "web") return {};
  return {
    onContextMenu(event: ContextMenuEvent) {
      event.preventDefault?.();
      const native = event.nativeEvent ?? {};
      open({ pageX: native.clientX ?? native.pageX ?? 0, pageY: native.clientY ?? native.pageY ?? 0 });
    },
  };
}
