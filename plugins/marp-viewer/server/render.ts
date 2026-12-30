import { Marp } from "@marp-team/marp-core";
import { readdir, readFile, stat } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { mediaTypeOf } from "../shared/media.ts";
import type { Asset, Deck } from "../shared/rpc.ts";
import { contentLine, frontMatter, parseJsonc, plainText, settingsThemes } from "./markdown.ts";
import { resolveInside } from "./paths.ts";
import { rewriteCss, rewriteHtml, type RewriteHooks } from "./rewrite.ts";
import { stampOf, type Stamps } from "./stamps.ts";

export const MAX_ASSET_BYTES = 200 * 1024 * 1024;
const MAX_DECK_BYTES = 2 * 1024 * 1024;

export type RenderResult = (Deck | { ok: false; error: string }) & { stamps?: Stamps };

async function themeFiles(root: string, deckDir: string, stamps: Stamps, warnings: string[]): Promise<string[]> {
  const candidates: string[] = [];
  const settings = join(root, ".vscode", "settings.json");
  stamps.set(settings, await stampOf(settings));
  const inside = await resolveInside(root, settings);
  if (inside.ok) {
    try {
      for (const entry of settingsThemes(parseJsonc(await readFile(inside.file.real, "utf8")))) {
        candidates.push(resolve(root, entry));
      }
    } catch {
      warnings.push(".vscode/settings.json を読み取れませんでした");
    }
  }
  for (const dir of new Set([root, deckDir].flatMap((base) => [join(base, "themes"), join(base, "theme")]))) {
    stamps.set(dir, await stampOf(dir));
    const found = await resolveInside(root, dir);
    if (!found.ok) continue;
    const names = await readdir(found.file.real).catch(() => [] as string[]);
    for (const name of names.sort()) if (name.endsWith(".css")) candidates.push(join(dir, name));
  }
  const files = new Map<string, string>();
  for (const path of candidates) {
    stamps.set(path, await stampOf(path));
    const found = await resolveInside(root, path);
    if (found.ok) files.set(found.file.real, found.file.rel);
    else warnings.push(`テーマを読み込めません: ${path} (${found.reason === "missing" ? "見つかりません" : "ワークスペース外"})`);
  }
  return [...files.keys()];
}

export async function renderDeck(root: string, input: string): Promise<RenderResult> {
  const stamps: Stamps = new Map();
  const found = await resolveInside(root, input);
  if (!found.ok) {
    stamps.set(found.full, await stampOf(found.full));
    const error = found.reason === "missing" ? "ファイルが見つかりません" : "ワークスペースの外のファイルは開けません";
    return { ok: false, error: `${error}: ${input}`, stamps };
  }
  const deck = found.file;
  stamps.set(deck.full, await stampOf(deck.full));
  if (!/\.(md|markdown)$/i.test(deck.rel)) return { ok: false, error: `Markdown ファイルではありません: ${deck.rel}`, stamps };
  const info = await stat(deck.real);
  if (!info.isFile() || info.size > MAX_DECK_BYTES) return { ok: false, error: "ファイルが大きすぎるか、ファイルではありません", stamps };
  const source = (await readFile(deck.real, "utf8")).replace(/^\uFEFF/, "");

  const warnings: string[] = [];
  const marp = new Marp({ html: true, inlineSVG: true, script: { source: "inline" } });
  const deckDir = dirname(deck.full);
  for (const file of await themeFiles(resolve(root), deckDir, stamps, warnings)) {
    try {
      marp.themeSet.add(await readFile(file, "utf8"));
    } catch (error) {
      warnings.push(`テーマを読み込めません: ${file} (${error instanceof Error ? error.message : String(error)})`);
    }
  }

  let rendered: { html: string[]; css: string };
  try {
    rendered = marp.render(source, { htmlAsArray: true });
  } catch (error) {
    return { ok: false, error: `変換できませんでした: ${error instanceof Error ? error.message : String(error)}`, stamps };
  }
  const theme = (marp as unknown as { lastGlobalDirectives?: { theme?: string } }).lastGlobalDirectives?.theme;
  // 存在しないテーマ名は directive に残らないので front matter も見る
  const named = theme ?? /^theme:[ \t]*["']?([^"'#\r\n]+?)["']?[ \t]*(#.*)?$/m.exec(frontMatter(source)?.body ?? "")?.[1];
  if (named && !marp.themeSet.has(named)) warnings.push(`テーマ「${named}」が見つかりません。既定のテーマで表示します`);

  // marp のランタイムは最後のスライドの末尾に付くので、抜き出して別に返す
  let script = "";
  const html = [...rendered.html];
  const last = html.length - 1;
  const from = html[last]?.lastIndexOf("<script>") ?? -1;
  const to = html[last]?.lastIndexOf("</script>") ?? -1;
  if (from >= 0 && to > from) {
    script = html[last]!.slice(from + "<script>".length, to);
    html[last] = html[last]!.slice(0, from) + html[last]!.slice(to + "</script>".length);
  }

  // 参照の収集 (同期) と、ファイルの確認 (非同期) を分ける
  const refs: string[] = [];
  const indexOf = new Map<string, number>();
  const origins = new Set<string>();
  const insecure = new Set<string>();
  const hooks: RewriteHooks = {
    local(path) {
      let index = indexOf.get(path);
      if (index === undefined) {
        index = refs.push(path) - 1;
        indexOf.set(path, index);
      }
      return index;
    },
    remote: (origin) => origins.add(origin),
    insecure: (url) => insecure.add(url),
  };
  const slideHtml = html.map((part) => rewriteHtml(part, hooks));
  const css = rewriteCss(rendered.css, hooks);

  const assets: Asset[] = await Promise.all(refs.map((ref) => describeAsset(resolve(root), deckDir, ref, stamps)));
  for (const asset of assets) if (asset.error) warnings.push(`${asset.error}: ${asset.path}`);
  for (const url of insecure) warnings.push(`http の参照は表示できません: ${url}`);

  const lines = source.split(/\r?\n/);
  const skip = frontMatter(source)?.lines ?? 0;
  const tokens = marp.markdown.parse(source, {}) as { type: string; map: [number, number] | null; content: string }[];
  const marks: { line: number; title: string }[] = [];
  tokens.forEach((t, i) => {
    if (t.type === "marpit_slide_open") marks.push({ line: contentLine(lines, t.map?.[0] ?? 0, skip), title: "" });
    const current = marks[marks.length - 1];
    if (t.type === "heading_open" && current && !current.title) current.title = plainText(tokens[i + 1]?.content ?? "");
  });

  return {
    ok: true,
    path: deck.rel,
    slides: slideHtml.map((part, i) => ({ html: part, line: marks[i]?.line ?? 1, title: marks[i]?.title ?? "" })),
    css,
    script,
    warnings,
    remoteOrigins: [...origins].sort(),
    assets,
    stamps,
  };
}

/** 参照はデッキのあるフォルダからの相対 (marp と同じく CSS の url() も同様) */
async function describeAsset(root: string, deckDir: string, ref: string, stamps: Stamps): Promise<Asset> {
  const type = mediaTypeOf(ref);
  const base = { mime: type?.mime ?? "application/octet-stream", kind: type?.kind ?? ("image" as const), size: 0 };
  const fail = (path: string, error: string): Asset => ({ ...base, key: `error:${ref}`, path, error });
  const full = resolve(deckDir, ref);
  const found = await resolveInside(root, full);
  if (!found.ok) {
    if (found.reason === "outside") return fail(ref, "ワークスペースの外は読み込めません");
    stamps.set(full, await stampOf(full));
    return fail(ref, "ファイルが見つかりません");
  }
  stamps.set(full, await stampOf(full));
  const { rel, real } = found.file;
  if (!type || !mediaTypeOf(real)) return fail(rel, "対応していない形式です");
  const info = await stat(real);
  if (!info.isFile()) return fail(rel, "ファイルではありません");
  if (info.size > MAX_ASSET_BYTES) return fail(rel, "ファイルが大きすぎます (200 MB まで)");
  return { ...base, key: `${rel}:${Math.round(info.mtimeMs)}:${info.size}`, path: rel, size: info.size };
}
