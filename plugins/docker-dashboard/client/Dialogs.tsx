import { Modal, ScrollView, copyText, useToast } from "@getpaseo/plugin/client/ui";
import { useEffect, useRef, useState } from "react";
import { ActivityIndicator, Text, View } from "react-native";
import { LOG_TAIL_DEFAULT, LOG_TAIL_MAX, type Container } from "../shared/docker";
import { Chip, MONO, SmallButton, type Theme } from "./common";
import { useLogs } from "./useDocker";

export interface ConfirmRequest {
  title: string;
  message: string;
  confirmLabel: string;
  run(): void;
}

export function ConfirmDialog({
  theme,
  request,
  onClose,
}: {
  theme: Theme;
  request: ConfirmRequest | undefined;
  onClose(): void;
}) {
  const c = theme.colors;
  // 閉じるアニメーション中に文言が消えないよう、最後の内容を残す。
  const last = useRef(request);
  if (request) last.current = request;
  const shown = request ?? last.current;
  return (
    <Modal title={shown?.title ?? ""} open={!!request} onOpenChange={(open) => !open && onClose()}>
      <Modal.Content>
        <Text style={{ color: c.foreground, fontSize: 14 }}>{shown?.message}</Text>
        <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 8 }}>
          <SmallButton theme={theme} label="キャンセル" onPress={onClose} />
          <SmallButton
            theme={theme}
            label={shown?.confirmLabel ?? "実行"}
            onPress={() => {
              const run = request?.run;
              onClose();
              run?.();
            }}
          />
        </View>
      </Modal.Content>
    </Modal>
  );
}

const TAILS = [100, LOG_TAIL_DEFAULT, 500, LOG_TAIL_MAX] as const;

export function LogsDialog({
  theme,
  compact,
  container,
  onClose,
}: {
  theme: Theme;
  compact: boolean;
  container: Container | undefined;
  onClose(): void;
}) {
  const last = useRef(container);
  if (container) last.current = container;
  const shown = container ?? last.current;
  return (
    <Modal title={shown ? `ログ: ${shown.service ?? shown.name}` : ""} open={!!container} onOpenChange={(open) => !open && onClose()}>
      <Modal.Content scrollable={false}>
        {container ? <LogsBody theme={theme} compact={compact} container={container} /> : null}
      </Modal.Content>
    </Modal>
  );
}

function LogsBody({ theme, compact, container }: { theme: Theme; compact: boolean; container: Container }) {
  const c = theme.colors;
  const toast = useToast();
  const [tail, setTail] = useState<number>(LOG_TAIL_DEFAULT);
  const logs = useLogs(container.id, tail);
  const scroll = useRef<{ scrollToEnd(options?: { animated?: boolean }): void } | null>(null);
  const text = logs.data?.text ?? "";
  useEffect(() => {
    scroll.current?.scrollToEnd({ animated: false });
  }, [text]);

  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
        {TAILS.map((value) => (
          <Chip key={value} theme={theme} label={`末尾 ${value} 行`} selected={tail === value} onPress={() => setTail(value)} />
        ))}
        <SmallButton
          theme={theme}
          label="更新"
          accessibilityLabel="ログを更新"
          busy={logs.isFetching}
          onPress={() => void logs.refetch()}
        />
        <SmallButton
          theme={theme}
          label="コピー"
          disabled={!text}
          onPress={() => copyText(text).then(() => toast.show("ログをコピーしました", { variant: "success" }), () => toast.error("コピーできませんでした"))}
        />
      </View>
      <View
        style={{
          height: compact ? 320 : 440,
          borderWidth: 1,
          borderColor: c.border,
          borderRadius: 8,
          backgroundColor: c.surface0,
        }}
      >
        {logs.error ? (
          <Text selectable style={{ color: c.statusDanger, fontSize: 12, padding: 10 }}>
            ログを取得できませんでした: {logs.error instanceof Error ? logs.error.message : String(logs.error)}
          </Text>
        ) : logs.data === undefined ? (
          <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
            <ActivityIndicator color={c.foregroundMuted} />
          </View>
        ) : (
          <ScrollView ref={scroll as never} style={{ flex: 1 }} contentContainerStyle={{ padding: 10 }}>
            {logs.data.truncated ? (
              <Text style={{ color: c.statusWarning, fontSize: 11, marginBottom: 6 }}>長いため末尾 200KB だけを表示しています。</Text>
            ) : null}
            <Text selectable style={[{ color: c.foreground, fontSize: 11, lineHeight: 16 }, MONO]}>
              {text || "ログはありません。"}
            </Text>
          </ScrollView>
        )}
      </View>
    </View>
  );
}
