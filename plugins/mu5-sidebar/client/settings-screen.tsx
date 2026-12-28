import type { PluginSurfaceProps } from "@getpaseo/plugin/client";
import { useSettings } from "@getpaseo/plugin/client";
import { SettingsCard, SettingsInput, SettingsSection, SettingsSelect, SettingsSwitch } from "@getpaseo/plugin/client/ui";
import { useState } from "react";
import { Text, View } from "react-native";
import { MAX_FONT_SIZE, MIN_FONT_SIZE, sidebarOptions } from "../shared/options";

const OVERFLOW_OPTIONS: { label: string; value: "truncate" | "wrap" }[] = [
  { label: "1 行で切り詰める", value: "truncate" },
  { label: "折り返す", value: "wrap" },
];

const CHILD_OPTIONS: { label: string; value: "tree" | "hide" | "flat" }[] = [
  { label: "ツリーで表示", value: "tree" },
  { label: "表示しない", value: "hide" },
  { label: "通常の行と同じに並べる", value: "flat" },
];

function parseFontSize(text: string): number | null {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return null;
  const n = Number(trimmed);
  return n >= MIN_FONT_SIZE && n <= MAX_FONT_SIZE ? n : null;
}

export function SettingsScreen({ theme }: PluginSurfaceProps) {
  const settings = useSettings(sidebarOptions);
  const [fontSizeInvalid, setFontSizeInvalid] = useState(false);

  if (settings.status !== "ready") {
    return <Text style={{ color: theme.colors.foregroundMuted }}>読み込み中...</Text>;
  }
  const { values, revision } = settings;

  return (
    <View style={{ gap: 16 }}>
      <SettingsSection title="表示">
        <SettingsCard>
          <SettingsSwitch
            label="プロジェクトの非表示ボタンを表示"
            hint="見出しに目のアイコンを出し、プロジェクトをサイドバーから隠せるようにします。非表示にしたプロジェクトは一覧の一番下から戻せます。"
            value={values.showHideButton}
            onValueChange={(showHideButton) => void settings.save({ ...values, showHideButton }, revision)}
          />
          <SettingsSwitch
            label="ワークスペースに関連する PR を表示"
            hint="ワークスペースのブランチに対応する GitHub の PR を、状態（オープン・ドラフト・マージ済み・クローズ）の色つきで出します。デーモンのマシンで gh を実行します。"
            value={values.showPullRequests}
            onValueChange={(showPullRequests) => void settings.save({ ...values, showPullRequests }, revision)}
          />
          <SettingsSelect
            label="サブエージェントのワークスペース"
            hint="別のワークスペースのエージェントが作ったワークスペースは、そのワークスペースの下に入ります。親がアーカイブされたものは、常に通常の行として表示します。"
            value={values.childWorkspaces}
            options={CHILD_OPTIONS}
            onValueChange={(childWorkspaces) => void settings.save({ ...values, childWorkspaces }, revision)}
          />
          <SettingsSelect
            label="プロジェクト名"
            hint="幅に収まらないときに 1 行で切り詰めるか、折り返すかを選びます。"
            value={values.projectNameOverflow}
            options={OVERFLOW_OPTIONS}
            onValueChange={(projectNameOverflow) => void settings.save({ ...values, projectNameOverflow }, revision)}
          />
          <SettingsSelect
            label="ワークスペース名"
            hint="幅に収まらないときに 1 行で切り詰めるか、折り返すかを選びます。"
            value={values.workspaceNameOverflow}
            options={OVERFLOW_OPTIONS}
            onValueChange={(workspaceNameOverflow) => void settings.save({ ...values, workspaceNameOverflow }, revision)}
          />
          <SettingsSelect
            label="ブランチ名"
            hint="幅に収まらないときに 1 行で切り詰めるか、折り返すかを選びます。"
            value={values.branchOverflow}
            options={OVERFLOW_OPTIONS}
            onValueChange={(branchOverflow) => void settings.save({ ...values, branchOverflow }, revision)}
          />
          <SettingsSelect
            label="PR タイトル"
            hint="幅に収まらないときに 1 行で切り詰めるか、折り返すかを選びます。"
            value={values.pullRequestTitleOverflow}
            options={OVERFLOW_OPTIONS}
            onValueChange={(pullRequestTitleOverflow) => void settings.save({ ...values, pullRequestTitleOverflow }, revision)}
          />
          <SettingsInput
            label="文字の大きさ（px）"
            hint="ワークスペース名の文字の大きさです（9〜24）。ほかの文字は同じ比率で変わります。"
            initialValue={String(values.fontSize)}
            placeholder="12"
            error={fontSizeInvalid ? `${MIN_FONT_SIZE}〜${MAX_FONT_SIZE} の整数を入力してください。` : null}
            onChangeText={(text) => {
              const fontSize = parseFontSize(text);
              setFontSizeInvalid(fontSize === null);
              if (fontSize !== null && fontSize !== values.fontSize) void settings.save({ ...values, fontSize }, revision);
            }}
          />
        </SettingsCard>
      </SettingsSection>
      {settings.saveError ? <Text style={{ color: theme.colors.statusDanger }}>{String(settings.saveError)}</Text> : null}
    </View>
  );
}
