import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { PanResponder, View, type GestureResponderHandlers, type LayoutChangeEvent } from "react-native";

export interface DragHandle {
  /** Spread onto the element that starts a drag (the grip). */
  handlers: GestureResponderHandlers;
  dragging: boolean;
}

interface Drag {
  key: string;
  from: number;
  to: number;
  dy: number;
  /** Item top when the drag started. Items may relayout (collapse) during a drag. */
  startY: number;
}


/**
 * A vertical list whose items are reordered by dragging a grip.
 * Built on PanResponder because the plugin SDK has no drag helpers; works on web and native.
 */
export function Reorderable<Item extends { key: string }>({
  items,
  renderItem,
  onReorder,
  onDragChange,
}: {
  items: readonly Item[];
  renderItem: (item: Item, index: number, handle: DragHandle) => ReactNode;
  /** Called with the new key order after a drop that moved an item. */
  onReorder: (keys: string[]) => void;
  onDragChange?: (dragging: boolean) => void;
}) {
  // Only heights are measured. react-native-web reports onLayout from a ResizeObserver, so it does
  // not fire when an item merely moves; positions are derived from the heights in current order.
  const heights = useRef(new Map<string, number>());
  const [drag, setDrag] = useState<Drag | null>(null);
  const [, relayout] = useState(0);
  const dragRef = useRef<Drag | null>(null);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  const callbacks = useRef({ onReorder, onDragChange });
  callbacks.current = { onReorder, onDragChange };

  const topOf = useCallback((index: number): number => {
    let y = 0;
    const list = itemsRef.current;
    for (let i = 0; i < index && i < list.length; i++) y += heights.current.get(list[i]!.key) ?? 0;
    return y;
  }, []);

  const update = useCallback((next: Drag | null) => {
    dragRef.current = next;
    setDrag(next);
  }, []);

  /**
   * Picks the slot whose resulting position is closest to where the item is drawn.
   * Moving down to slot t puts the item's bottom at item t's bottom; moving up puts its top at
   * item t's top. This works for items of different heights (expanded vs collapsed projects).
   */
  const targetIndex = useCallback((from: number, dy: number): number => {
    const list = itemsRef.current;
    const sourceY = topOf(from);
    const sourceHeight = heights.current.get(list[from]!.key) ?? 0;
    const top = (dragRef.current?.startY ?? sourceY) + dy;
    let best = from;
    let bestDistance = Math.abs(top - sourceY);
    let y = 0;
    for (let i = 0; i < list.length; i++) {
      const height = heights.current.get(list[i]!.key) ?? 0;
      if (i !== from) {
        const slotTop = i > from ? y + height - sourceHeight : y;
        const distance = Math.abs(top - slotTop);
        if (distance < bestDistance) {
          best = i;
          bestDistance = distance;
        }
      }
      y += height;
    }
    return best;
  }, [topOf]);

  const finish = useCallback(
    (commit: boolean) => {
      const current = dragRef.current;
      update(null);
      callbacks.current.onDragChange?.(false);
      if (!commit || !current || current.from === current.to) return;
      const keys = itemsRef.current.map((item) => item.key);
      const [moved] = keys.splice(current.from, 1);
      keys.splice(current.to, 0, moved!);
      callbacks.current.onReorder(keys);
    },
    [update],
  );

  const responders = useRef(new Map<string, GestureResponderHandlers>());
  const handlersFor = useCallback(
    (key: string): GestureResponderHandlers => {
      const cached = responders.current.get(key);
      if (cached) return cached;
      const responder = PanResponder.create({
        onStartShouldSetPanResponder: () => true,
        onStartShouldSetPanResponderCapture: () => true,
        onMoveShouldSetPanResponder: () => true,
        onMoveShouldSetPanResponderCapture: () => true,
        onPanResponderTerminationRequest: () => false,
        onShouldBlockNativeResponder: () => true,
        onPanResponderGrant: () => {
          const from = itemsRef.current.findIndex((item) => item.key === key);
          if (from < 0) return;
          update({ key, from, to: from, dy: 0, startY: topOf(from) });
          callbacks.current.onDragChange?.(true);
        },
        onPanResponderMove: (_event, gesture) => {
          const current = dragRef.current;
          if (!current || current.key !== key) return;
          update({ ...current, dy: gesture.dy, to: targetIndex(current.from, gesture.dy) });
        },
        onPanResponderRelease: () => finish(true),
        onPanResponderTerminate: () => finish(false),
      });
      responders.current.set(key, responder.panHandlers);
      return responder.panHandlers;
    },
    [finish, targetIndex, update, topOf],
  );

  const draggedHeight = drag ? (heights.current.get(drag.key) ?? 0) : 0;

  const offsetFor = (index: number, key: string): number => {
    if (!drag) return 0;
    if (key === drag.key) return drag.dy + drag.startY - topOf(index);
    if (drag.from < drag.to && index > drag.from && index <= drag.to) return -draggedHeight;
    if (drag.to < drag.from && index >= drag.to && index < drag.from) return draggedHeight;
    return 0;
  };

  const onLayouts = useMemo(() => new Map<string, (event: LayoutChangeEvent) => void>(), []);
  const onLayoutFor = (key: string) => {
    let handler = onLayouts.get(key);
    if (!handler) {
      handler = (event: LayoutChangeEvent) => {
        heights.current.set(key, event.nativeEvent.layout.height);
        // Re-render so a dragged item stays under the pointer after its list relayouts.
        if (dragRef.current) {
          const current = dragRef.current;
          relayout((n) => n + 1);
          update({ ...current, to: targetIndex(current.from, current.dy) });
        }
      };
      onLayouts.set(key, handler);
    }
    return handler;
  };

  return (
    <View>
      {items.map((item, index) => {
        const dragging = drag?.key === item.key;
        return (
          <View
            key={item.key}
            onLayout={onLayoutFor(item.key)}
            style={{
              transform: [{ translateY: offsetFor(index, item.key) }],
              zIndex: dragging ? 10 : 0,
              opacity: dragging ? 0.85 : 1,
            }}
          >
            {renderItem(item, index, { handlers: handlersFor(item.key), dragging })}
          </View>
        );
      })}
    </View>
  );
}

/** Applies a saved key order. Keys missing from `saved` go first (`newFirst`) or last. */
export function applyOrder<Item extends { key: string }>(
  items: readonly Item[],
  saved: readonly string[],
  newFirst: boolean,
): Item[] {
  const rank = new Map(saved.map((key, index) => [key, index]));
  const known = items.filter((item) => rank.has(item.key)).sort((a, b) => rank.get(a.key)! - rank.get(b.key)!);
  const unknown = items.filter((item) => !rank.has(item.key));
  return newFirst ? [...unknown, ...known] : [...known, ...unknown];
}

/** Saves the visible order while keeping the position of keys not currently shown (offline hosts). */
export function mergeOrder(visible: readonly string[], saved: readonly string[]): string[] {
  const shown = new Set(visible);
  return [...visible, ...saved.filter((key) => !shown.has(key))];
}
