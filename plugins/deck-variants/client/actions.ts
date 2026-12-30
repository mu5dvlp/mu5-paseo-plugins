import { useWorkspaceLayout } from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import type { DiffMode, SlideRef, VariantState } from "../shared/variants";
import type { EntryAction } from "./EntryRow";

const VIEWER_PANEL = "marp-viewer/preview";

export type Comparison = { path: string; base: string; mode: DiffMode; state: VariantState };

/** スライドごとの「ソース」「スライド」「本家のスライド」。 */
export function useSlideActions(workspaceId: string, meta: Comparison | null) {
  const layout = useWorkspaceLayout(workspaceId);
  const toast = useToast();

  const openSource = (path: string, line?: number) => {
    try {
      layout.open({ panelId: "paseo/file", params: line ? { path, lineStart: line } : { path } });
    } catch {
      toast.error("ソースを開けませんでした");
    }
  };
  // ビューワーは任意の別プラグイン。未導入なら open() が例外を投げる。
  const openSlide = (path: string, slide: SlideRef) => {
    try {
      layout.open({ panelId: VIEWER_PANEL, params: { path, slide: slide.page } }, { placement: { type: "beside" } });
    } catch {
      openSource(path, slide.line);
      toast.show("Marp Viewer が未導入のためソースを開きました", { variant: "info" });
    }
  };

  return (old: SlideRef | undefined, next: SlideRef | undefined): EntryAction[] => {
    if (!meta) return [];
    const pending = meta.mode === "pending";
    const newPath = pending ? meta.base : meta.path;
    const synced = meta.state === "synced";
    const source = () => {
      if (next) openSource(newPath, next.line);
      // 旧側の行番号が実ファイルと合うのは、本家が同期済みのときだけ
      else openSource(meta.base, !pending && synced ? old?.line : undefined);
    };
    const actions: EntryAction[] = next || meta.state !== "base-missing" ? [{ label: "ソース", onPress: source }] : [];
    if (next && next.page > 0) {
      actions.push({ label: pending ? "本家のスライド" : "スライド", onPress: () => openSlide(newPath, next) });
    }
    if (!pending && synced && old && old.page > 0) {
      actions.push({ label: "本家のスライド", onPress: () => openSlide(meta.base, old) });
    }
    return actions;
  };
}
