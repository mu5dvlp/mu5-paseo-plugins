// `variant.py status` の一覧と、このプラグインの差分ラベルが一致するかを確かめる。
// status は .variants を片付けることがあるので、必ず一時コピーで実行する。
// コピーを直接ワークスペースにした場合と、大きいワークスペースの下の階層に置いた場合の両方を比べる。
// 使い方: npm run parity -- <バリアントのあるリポジトリ>
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { entryLabels } from "../server/diff.ts";
import { diffVariant, listVariants, splitVariant } from "../server/repo.ts";
import { splitLines } from "../server/slides.ts";

const source = process.argv[2];
if (!source) throw new Error("usage: parity.ts <repo>");

const temp = realpathSync(mkdtempSync(join(tmpdir(), "deck-variants-parity-")));
let failed = false;
try {
  for (const [workspace, sub] of [
    [join(temp, "flat"), ""],
    [join(temp, "big"), "packages/talk"],
  ]) {
    const copy = join(workspace, sub);
    mkdirSync(workspace, { recursive: true });
    execFileSync("git", ["clone", "-q", resolve(source), copy]);
    // 未コミットの内容も同じ条件で比べる
    for (const name of readdirSync(source)) {
      if (name.endsWith(".md") || name === ".variants" || name === "scripts") cpSync(join(source, name), join(copy, name), { recursive: true });
    }
    const list = await listVariants(workspace);
    if (!list.ok) throw new Error(list.error);
    const output = execFileSync("python3", [join(copy, "scripts", "variant.py"), "status"], { encoding: "utf8" });

    const expected = new Map<string, string[]>();
    let current: string[] = [];
    for (const line of output.split("\n")) {
      const header = /^(\S.*) ← (.+)$/.exec(line);
      if (header) expected.set(join(sub, header[1]), (current = []));
      else if (line.startsWith("    ")) current.push(line.slice(4));
    }
    const found = list.nodes.filter((n) => n.kind === "variant").map((n) => n.path);
    const paths = new Set([...expected.keys(), ...found]);
    console.log(sub ? `ワークスペースの ${sub}/ に置いた場合` : "ワークスペース直下の場合");
    if (!paths.size) console.log("バリアントはありません");
    for (const path of paths) {
      const diff = await diffVariant(workspace, path, "overrides");
      const actual = diff.ok ? entryLabels(diff.entries) : [diff.error];
      const want = expected.get(path) ?? [];
      const same = JSON.stringify(actual) === JSON.stringify(want) && found.includes(path);
      failed ||= !same;
      console.log(`${same ? "OK" : "NG"} ${path}: ${actual.length} 行（status: ${want.length} 行）`);
      if (!same) console.log({ status: want, plugin: actual });

      // 左右比較の右側は、実ファイルそのものになる
      const split = await splitVariant(workspace, path, "overrides");
      const right = split.ok ? split.rows.flatMap((r) => (r.kind === "line" && r.right ? [r.right.text] : [])) : [];
      const whole = JSON.stringify(right) === JSON.stringify(splitLines(readFileSync(join(workspace, path), "utf8")));
      failed ||= !whole;
      console.log(`${whole ? "OK" : "NG"} ${path}: 左右比較の右側 ${right.length} 行`);
    }
  }
} finally {
  rmSync(temp, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
