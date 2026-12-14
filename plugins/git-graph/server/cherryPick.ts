import type { RpcInput, RpcOutput } from "@getpaseo/plugin";
import type { cherryPickRpc } from "../shared/git";
import { NOT_REPO, envWith, errorText, isRepo, succeeds, validCommit } from "./common";
import { git } from "./git";

export async function cherryPick({
  directory,
  commit,
}: RpcInput<typeof cherryPickRpc>): Promise<RpcOutput<typeof cherryPickRpc>> {
  if (!(await isRepo(directory))) return { ok: false, error: NOT_REPO };
  if (!(await validCommit(directory, commit))) return { ok: false, error: "コミットが見つかりません。" };
  if (!(await succeeds(directory, ["symbolic-ref", "-q", "HEAD"]))) {
    return { ok: false, error: "HEAD が detached のため cherry-pick できません。" };
  }
  try {
    const head = (await git(directory, ["rev-parse", "HEAD"])).trim();
    if (head === commit) return { ok: false, error: "現在のブランチの先頭のコミットです。" };
    const parents = (await git(directory, ["rev-list", "--parents", "-n", "1", "--end-of-options", commit]))
      .trim()
      .split(/\s+/);
    if (parents.length > 2) return { ok: false, error: "マージコミットは cherry-pick できません。" };
    // Refuse if a cherry-pick was already in progress, so the abort below never undoes the user's own.
    if (await succeeds(directory, ["rev-parse", "--verify", "--quiet", "CHERRY_PICK_HEAD"])) {
      return { ok: false, error: "別の cherry-pick が進行中です。ターミナルで完了または中止してからやり直してください。" };
    }
    // Untracked files are left alone; git itself refuses if the pick would overwrite one.
    if ((await git(directory, ["status", "--porcelain", "--untracked-files=no"])).trim()) {
      return { ok: false, error: "未コミットの変更があります。コミットまたは退避してからやり直してください。" };
    }
  } catch (error) {
    const text = errorText(error);
    console.error("[git-graph] cherry-pick precheck failed:", text);
    return { ok: false, error: text };
  }

  // GIT_EDITOR=true keeps git from opening an editor on the daemon, which has no terminal.
  const env = envWith({ GIT_EDITOR: "true", GIT_TERMINAL_PROMPT: "0" });
  try {
    await git(directory, ["cherry-pick", "--end-of-options", commit], { env });
    return { ok: true };
  } catch (error) {
    const text = errorText(error);
    console.error("[git-graph] git cherry-pick failed:", text);
    // A conflict or an empty result leaves CHERRY_PICK_HEAD behind; undo so the worktree is clean again.
    const inProgress = await succeeds(directory, ["rev-parse", "--verify", "--quiet", "CHERRY_PICK_HEAD"]);
    if (!inProgress) return { ok: false, error: text };
    const unmerged = await git(directory, ["ls-files", "-u"]).then(
      (out) => out.trim().length > 0,
      () => true,
    );
    try {
      await git(directory, ["cherry-pick", "--abort"], { env });
    } catch (abortError) {
      const abortText = errorText(abortError);
      console.error("[git-graph] git cherry-pick --abort failed:", abortText);
      return {
        ok: false,
        error: `cherry-pick に失敗し、取り消しにも失敗しました。ターミナルで git cherry-pick --abort を実行してください: ${text} / ${abortText}`,
      };
    }
    return {
      ok: false,
      error: unmerged
        ? `コンフリクトしたため取り消しました: ${text}`
        : `変更が空になるため（既に取り込み済みの可能性があります）取り消しました: ${text}`,
    };
  }
}
