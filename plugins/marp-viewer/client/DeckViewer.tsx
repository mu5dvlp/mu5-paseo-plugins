import { useRpc, useSubscription, useTabState, useWorkspaceLayout, type PluginWorkspacePanelProps } from "@getpaseo/plugin/client";
import { HtmlFrame, Loading, ScrollView, type HtmlFrameHandle } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { z } from "zod";
import { assetRead, deckRender, deckWatch } from "../shared/rpc";
import { createAssetLoader } from "./assetLoader";
import { IconButton, Message } from "./common";
import { PAGE_HTML } from "./frame/page.ts";
import { PANEL_ID } from "./panelId";
import { postToFrame } from "./transport";

export type PanelParams = { path?: string; slide?: number };

const stateSchema = z.object({ mode: z.enum(["scroll", "single"]) });
const fileName = (path: string) => path.slice(path.lastIndexOf("/") + 1);

export function DeckViewer({ theme, layout, workspaceId, params, revision, tab, path }: PluginWorkspacePanelProps<PanelParams> & { path: string }) {
  const c = theme.colors;
  const render = useRpc(deckRender);
  const read = useRpc(assetRead);
  const workspaceLayout = useWorkspaceLayout(workspaceId);
  const query = useQuery({
    queryKey: ["marp-viewer", "deck", workspaceId, path],
    queryFn: () => render({ workspaceId, path }),
  });
  useSubscription(deckWatch, { workspaceId, path }, () => void query.refetch());

  const [{ mode }, setState] = useTabState(tab, stateSchema, { mode: "scroll" });
  const [index, setIndex] = useState(0);
  const [ready, setReady] = useState(0);
  const [warningsOpen, setWarningsOpen] = useState(false);
  const frame = useRef<HtmlFrameHandle>(null);
  const deck = query.data?.ok ? query.data : null;

  // ローダーは作り直さず、読み出し先だけ最新を参照する
  const latest = useRef({ deck, read, index });
  latest.current = { deck, read, index };
  const loader = useMemo(
    () =>
      createAssetLoader(
        (assetPath, offset) => latest.current.read({ workspaceId, path: assetPath, offset }),
        (message) => postToFrame(frame.current, message),
      ),
    [workspaceId],
  );
  useEffect(() => () => loader.reset(), [loader]);

  // 配列が変わるとフレームが読み直されるので、中身が同じ間は同じものを使う
  const origins = deck?.remoteOrigins.join("\n");
  const [keptOrigins, setKeptOrigins] = useState("");
  if (origins !== undefined && origins !== keptOrigins) setKeptOrigins(origins);
  const csp = useMemo(() => ({ resourceDomains: keptOrigins ? keptOrigins.split("\n") : [] }), [keptOrigins]);

  useEffect(() => {
    if (!ready) return;
    postToFrame(frame.current, { t: "theme", colors: { surface0: c.surface0, surface1: c.surface1, muted: c.foregroundMuted } });
  }, [ready, c.surface0, c.surface1, c.foregroundMuted]);
  useEffect(() => {
    if (ready) postToFrame(frame.current, { t: "mode", mode });
  }, [ready, mode]);
  const shownIn = useRef(0);
  useEffect(() => {
    if (!ready || !deck) return;
    // 外部 origin が増えるとフレームが読み直されるので、見ていた位置に戻す
    const reloaded = shownIn.current > 0 && shownIn.current !== ready;
    shownIn.current = ready;
    postToFrame(frame.current, {
      t: "deck",
      css: deck.css,
      script: deck.script,
      slides: deck.slides.map((s) => s.html),
      assets: deck.assets,
    });
    if (reloaded) postToFrame(frame.current, { t: "goto", index: latest.current.index });
  }, [ready, deck]);
  // params.slide は 1 始まり。同じ指定の再送は revision で分かる
  useEffect(() => {
    if (params.slide !== undefined) postToFrame(frame.current, { t: "goto", index: Math.max(0, params.slide - 1) });
  }, [ready > 0, revision, params.slide]);

  const onMessage = (message: unknown) => {
    const m = message as { t?: string; key?: string; index?: number };
    if (m.t === "ready") {
      loader.reset();
      setReady((n) => n + 1);
    } else if (m.t === "asset") {
      const asset = latest.current.deck?.assets.find((a) => a.key === m.key);
      if (asset) loader.request(asset);
    } else if (m.t === "current" && typeof m.index === "number") {
      setIndex(m.index);
    }
  };

  const total = deck?.slides.length ?? 0;
  const goto = (next: number) => postToFrame(frame.current, { t: "goto", index: Math.max(0, Math.min(total - 1, next)) });

  const openSource = () => {
    const line = deck?.slides[index]?.line;
    const { panes } = workspaceLayout.get();
    // プレビューを隠さないよう、別のペイン (なければ横) に開く
    const other = panes.find((p) => p.kind === "main" && !p.tabIds.includes(tab.id));
    workspaceLayout.open(
      { panelId: "paseo/file", params: { path: deck?.path ?? path, lineStart: line } },
      { placement: other ? { type: "pane", paneId: other.id } : { type: "beside" } },
    );
  };

  const problem = query.data && !query.data.ok ? query.data.error : query.error ? `読み込めませんでした: ${query.error.message}` : null;

  return (
    <View style={{ flex: 1, backgroundColor: c.surface0 }}>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          gap: layout.compact ? 0 : 4,
          paddingHorizontal: 8,
          paddingVertical: 4,
          borderBottomWidth: 1,
          borderBottomColor: c.border,
        }}
      >
        <Pressable
          onPress={() => workspaceLayout.open({ panelId: PANEL_ID })}
          accessibilityRole="button"
          accessibilityLabel="デッキの一覧に戻る"
          style={{ flex: 1, minWidth: 0, paddingVertical: 4 }}
        >
          <Text numberOfLines={1} style={{ color: c.foreground, fontSize: 13, fontWeight: "600" }}>
            {fileName(path)}
          </Text>
        </Pressable>
        <Text numberOfLines={1} style={{ color: c.foregroundMuted, fontSize: 12, fontVariant: ["tabular-nums"] }}>
          {total ? `${index + 1} / ${total}` : "–"}
        </Text>
        <IconButton theme={theme} icon="ChevronLeft" label="前のスライド" disabled={index <= 0} onPress={() => goto(index - 1)} />
        <IconButton theme={theme} icon="ChevronRight" label="次のスライド" disabled={index >= total - 1} onPress={() => goto(index + 1)} />
        <IconButton
          theme={theme}
          icon={mode === "scroll" ? "Square" : "Rows3"}
          label={mode === "scroll" ? "1 枚ずつ表示する" : "縦に並べて表示する"}
          onPress={() => setState({ mode: mode === "scroll" ? "single" : "scroll" })}
        />
        <Pressable
          onPress={openSource}
          disabled={!deck}
          accessibilityRole="button"
          accessibilityLabel="このスライドのソースを開く"
          style={{ paddingHorizontal: 6, paddingVertical: 4, opacity: deck ? 1 : 0.35 }}
        >
          <Text style={{ color: c.foreground, fontSize: 12 }}>ソース</Text>
        </Pressable>
        <IconButton theme={theme} icon="RefreshCw" label="更新" disabled={query.isFetching} onPress={() => void query.refetch()} />
      </View>
      {deck?.warnings.length ? (
        <View style={{ borderBottomWidth: 1, borderBottomColor: c.border }}>
          <Pressable
            onPress={() => setWarningsOpen((v) => !v)}
            accessibilityRole="button"
            accessibilityState={{ expanded: warningsOpen }}
            style={{ paddingHorizontal: 8, paddingVertical: 3 }}
          >
            <Text numberOfLines={1} style={{ color: c.statusWarning, fontSize: 12 }}>
              {`${warningsOpen ? "▾" : "▸"} 警告 ${deck.warnings.length} 件`}
              {warningsOpen ? "" : `: ${deck.warnings[0]}`}
            </Text>
          </Pressable>
          {warningsOpen ? (
            <ScrollView style={{ maxHeight: 120 }} contentContainerStyle={{ paddingHorizontal: 8, paddingBottom: 6 }}>
              {deck.warnings.map((warning, i) => (
                <Text key={i} selectable style={{ color: c.foregroundMuted, fontSize: 12 }}>
                  {warning}
                </Text>
              ))}
            </ScrollView>
          ) : null}
        </View>
      ) : null}
      {problem ? <Message theme={theme} text={problem} /> : null}
      {!HtmlFrame ? (
        <Message theme={theme} text="この Paseo アプリは古いため表示できません。更新してください。" />
      ) : deck ? (
        <HtmlFrame ref={frame} html={PAGE_HTML} csp={csp} fill onMessage={onMessage} />
      ) : problem ? null : (
        <Loading />
      )}
    </View>
  );
}
