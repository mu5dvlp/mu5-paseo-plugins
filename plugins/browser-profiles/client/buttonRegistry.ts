// ヘッダーボタンの登録をワークスペースごとに保持する。ラベルは命令的な `update` でしか変えられないので、
// 設定を購読しているアイコン部品（BindingIcon）からここを通してラベルを書き換える。
type Registration = { update(patch: { label?: string }): void };

const registrations = new Map<string, Registration>();
const labels = new Map<string, string>();

export const DEFAULT_LABEL = "Browser";

export function registerButton(workspaceId: string, registration: Registration): void {
  registrations.set(workspaceId, registration);
  labels.set(workspaceId, DEFAULT_LABEL);
}

export function unregisterButton(workspaceId: string): void {
  registrations.delete(workspaceId);
  labels.delete(workspaceId);
}

/** 変わったときだけ `update` する（再描画のたびに呼ぶと描画が循環する）。 */
export function setButtonLabel(workspaceId: string, label: string): void {
  if (labels.get(workspaceId) === label) return;
  const registration = registrations.get(workspaceId);
  if (!registration) return;
  labels.set(workspaceId, label);
  registration.update({ label });
}
