import type { PluginSurfaceProps } from "@getpaseo/plugin/client";
import { useSettings } from "@getpaseo/plugin/client";
import { SettingsCard, SettingsInput, SettingsSection } from "@getpaseo/plugin/client/ui";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { Text, View } from "react-native";
import { dockerSettings } from "../shared/docker";
import { OVERVIEW_KEY } from "./useDocker";

export function SettingsScreen({ theme }: PluginSurfaceProps) {
  const settings = useSettings(dockerSettings);
  const queryClient = useQueryClient();
  const ready = settings.status === "ready";
  const revision = ready ? settings.revision : "";
  const values = ready ? settings.values : undefined;

  // 保存されたら一覧を取り直す (docker のパスが変わるため)。
  const lastRevision = useRef(revision);
  useEffect(() => {
    if (revision && lastRevision.current && revision !== lastRevision.current) {
      void queryClient.invalidateQueries({ queryKey: ["docker"] });
      void queryClient.invalidateQueries({ queryKey: OVERVIEW_KEY });
    }
    lastRevision.current = revision;
  }, [revision, queryClient]);

  // 入力欄はキー入力ごとに保存すると revision が競合するため、まとめて遅延保存する。
  const latest = useRef({ values, revision, save: settings.save });
  latest.current = { values, revision, save: settings.save };
  const pending = useRef<Partial<NonNullable<typeof values>>>({});
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current ?? 0), []);

  if (!values) return null;

  const saveLater = (patch: Partial<NonNullable<typeof values>>) => {
    pending.current = { ...pending.current, ...patch };
    clearTimeout(timer.current ?? 0);
    timer.current = setTimeout(() => {
      const { values: v, revision: r, save: doSave } = latest.current;
      if (!v) return;
      const next = { ...v, ...pending.current };
      pending.current = {};
      void doSave(next, r);
    }, 600);
  };

  return (
    <View style={{ gap: 16 }}>
      <SettingsSection title="取得">
        <SettingsCard>
          <SettingsInput
            label="docker のパス"
            hint="空の場合は PATH と一般的なインストール先 (/usr/local/bin、/opt/homebrew/bin、Docker.app 内など) から自動検出します。"
            placeholder="/usr/local/bin/docker"
            initialValue={values.dockerPath}
            onChangeText={(dockerPath) => saveLater({ dockerPath: dockerPath.trim() })}
          />
          <SettingsInput
            label="自動更新の間隔 (秒)"
            hint="画面やパネルを開いている間、この間隔で一覧を取り直します。0 で自動更新しません。"
            placeholder="5"
            initialValue={String(values.refreshSeconds)}
            onChangeText={(text) => {
              const n = Number.parseInt(text, 10);
              if (Number.isFinite(n) && n >= 0 && n <= 3600) saveLater({ refreshSeconds: n });
            }}
          />
        </SettingsCard>
      </SettingsSection>
      {settings.saveError ? <Text style={{ color: theme.colors.statusDanger }}>{String(settings.saveError)}</Text> : null}
    </View>
  );
}
