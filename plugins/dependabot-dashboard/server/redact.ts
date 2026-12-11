/** ログやエラー文にトークンが混ざらないよう伏せる。 */
export function redactSecrets(text: string): string {
  return text
    .replace(/\b(gh[pousr]_[A-Za-z0-9]{20,})\b/g, "gh*_***")
    .replace(/\bgithub_pat_[A-Za-z0-9_]{20,}\b/g, "github_pat_***")
    .replace(/(token[:=]\s*)\S+/gi, "$1***");
}

/** 先頭の空でない行だけを取り出し、トークンを伏せる。 */
export function firstLine(text: string): string {
  const line = text.trim().split(/\r?\n/).find((l) => l.trim()) ?? "";
  return redactSecrets(line).trim().slice(0, 300);
}
