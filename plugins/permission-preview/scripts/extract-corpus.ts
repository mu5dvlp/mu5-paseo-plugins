// Claude Code のトランスクリプト（*.jsonl、再帰）から Bash ツールのコマンドを重複なしで取り出す。
// 使い方: node --experimental-strip-types scripts/extract-corpus.ts <transcript dir> <out.jsonl>
// 出力は個人のデータなので、リポジトリの中には置かない。
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const [dir, out] = process.argv.slice(2);
if (!dir || !out) {
  console.error("usage: extract-corpus.ts <transcript dir> <out.jsonl>");
  process.exit(2);
}
const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
if (resolve(out) === repo || resolve(out).startsWith(repo + sep)) {
  console.error("refusing to write the corpus inside the repository");
  process.exit(2);
}

function* jsonlFiles(d: string): Generator<string> {
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name);
    if (e.isDirectory()) yield* jsonlFiles(p);
    else if (e.isFile() && e.name.endsWith(".jsonl")) yield p;
  }
}

const commands = new Set<string>();
let files = 0;
let total = 0;
let badLines = 0;
for (const file of jsonlFiles(dir)) {
  files++;
  for (const line of readFileSync(file, "utf8").split("\n")) {
    if (!line.trim()) continue;
    let row: any;
    try {
      row = JSON.parse(line);
    } catch {
      badLines++;
      continue;
    }
    const content = row?.message?.content;
    if (!Array.isArray(content)) continue;
    for (const c of content) {
      if (c?.type === "tool_use" && c.name === "Bash" && typeof c.input?.command === "string" && c.input.command.trim()) {
        total++;
        commands.add(c.input.command);
      }
    }
  }
}
mkdirSync(dirname(resolve(out)), { recursive: true });
writeFileSync(out, [...commands].map((command) => JSON.stringify({ command })).join("\n") + "\n", { mode: 0o600 });
console.log(`files=${files} bash_tool_uses=${total} unique=${commands.size} unparsable_lines=${badLines}`);
