// 使い方（プラグインのフォルダで）: node scripts/render/shoot.mjs [--out <dir>]
import { build } from "esbuild";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { launch } from "./chrome.mjs";
import { SAMPLES } from "./samples.mjs";
import { THEMES, WIDTHS } from "./theme.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);

const outFlag = process.argv.indexOf("--out");
if (outFlag >= 0 && !process.argv[outFlag + 1]) throw new Error("--out には出力先ディレクトリが必要です");
const out = resolve(outFlag >= 0 ? process.argv[outFlag + 1] : "/tmp/pp-render/out");
const work = join(out, "_build");
await mkdir(work, { recursive: true });

const harness = {
  name: "harness",
  setup(b) {
    b.onResolve({ filter: /\/usePendingPermissions$/ }, () => ({ path: join(here, "mockPendingPermissions.mjs") }));
    // 表示する cwd の判定に使う useAgent の代わり
    b.onResolve({ filter: /^@getpaseo\/plugin\/client$/ }, () => ({ path: join(here, "mockPluginClient.mjs") }));
    // パーサは本物を使い、mock: true のサンプルだけ結果を後から加工する
    b.onResolve({ filter: /^\.\/shell$/ }, (a) =>
      a.importer.endsWith("PermissionPreview.tsx") ? { path: join(here, "mockShell.mjs") } : undefined,
    );
    // コンポーネント側の node_modules ではなく、こちらの React を使う（React が 2 つになると壊れる）
    b.onResolve({ filter: /^react(-dom)?(\/.*)?$/ }, (a) => ({ path: require.resolve(a.path) }));
    b.onResolve({ filter: /^react-native$/ }, () => ({
      path: join(dirname(require.resolve("react-native-web/package.json")), "dist/index.js"),
    }));
    // ほかの SDK の実行時 import が増えたら、ここで気づいてスタブを足す
    b.onResolve({ filter: /^@getpaseo\// }, (a) => ({
      errors: [{ text: `runtime import of ${a.path} from ${a.importer}: add a stub to the render harness` }],
    }));
  },
};

await build({
  entryPoints: [join(here, "entry.jsx")],
  outfile: join(work, "bundle.js"),
  bundle: true,
  format: "iife",
  platform: "browser",
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"', __DEV__: "false" },
  plugins: [harness],
  logLevel: "warning",
});

async function writePage(name, config) {
  const file = join(work, `${name}.html`);
  await writeFile(
    file,
    `<!doctype html><html lang="en"><meta charset="utf-8"><style>body{margin:0}</style><div id="root"></div>` +
      `<script>window.__PP_CASE=${JSON.stringify(config)}</script><script src="bundle.js"></script></html>`,
  );
  return pathToFileURL(file).href;
}

const chrome = await launch();
const problems = [];
try {
  for (const theme of Object.keys(THEMES)) {
    for (const [width, size] of Object.entries(WIDTHS)) {
      const variant = `${theme}-${width}`;
      await mkdir(join(out, variant), { recursive: true });
      const shot = async (name, png, ids, captions, scale) => {
        const url = await writePage(name, { theme, width, ids, captions });
        const info = await chrome.shoot(url, png, size.width, scale);
        if (info.cards !== ids.length) problems.push(`${name}: カードの枠が ${info.cards} 個（期待 ${ids.length}）`);
        if (info.missing.length) problems.push(`${name}: カードが出ていない ${info.missing.join(", ")}`);
        if (info.overflow) problems.push(`${name}: 右にはみ出した要素が ${info.overflow} 個`);
        console.log(png);
      };
      for (const { id } of SAMPLES) await shot(`${variant}-${id}`, join(out, variant, `${id}.png`), [id], false, 2);
      await shot(`sheet-${variant}`, join(out, `sheet-${variant}.png`), SAMPLES.map((s) => s.id), true, 1);
    }
  }
} finally {
  await chrome.close();
}
console.log(problems.length ? `\n要確認:\n${problems.join("\n")}` : "\nはみ出し・カード欠落なし");
