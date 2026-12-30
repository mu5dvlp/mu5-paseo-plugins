import assert from "node:assert/strict";
import { mediaTypeOf } from "../shared/media.ts";
import { contentLine, firstHeading, isMarpDeck, parseJsonc, settingsThemes } from "../server/markdown.ts";
import { rewriteCss, rewriteHtml, type RewriteHooks } from "../server/rewrite.ts";

function collect() {
  const local: string[] = [];
  const remote = new Set<string>();
  const insecure: string[] = [];
  const hooks: RewriteHooks = {
    local: (p) => (local.includes(p) ? local.indexOf(p) : local.push(p) - 1),
    remote: (o) => remote.add(o),
    insecure: (u) => insecure.push(u),
  };
  return { local, remote, insecure, hooks };
}

{
  const t = collect();
  const out = rewriteHtml(
    '<img src="images/%E8%B2%B4%E3%82%82(1).webp?x#y" alt="a>b"><video poster=\'p.png\' src=v.mp4><source src="v.webm"></video>' +
      '<svg><image href="i.svg"/><image xlink:href="i.svg"></image></svg>' +
      '<figure style="background-image:url(&quot;images/a%20b.png&quot;);"></figure>',
    t.hooks,
  );
  assert.deepEqual(t.local, ["images/貴も(1).webp", "p.png", "v.mp4", "v.webm", "i.svg", "images/a b.png"]);
  assert.match(out, /src="__MARP_ASSET_0__" alt="a>b"/);
  assert.match(out, /poster="__MARP_ASSET_1__" src="__MARP_ASSET_2__"/);
  assert.match(out, /url\(&quot;__MARP_ASSET_5__&quot;\)/);
  assert.equal(out.match(/__MARP_ASSET_4__/g)?.length, 2);
}
{
  // 置き換えないもの
  const t = collect();
  const input =
    '<!-- <img src="c.png"> --><script src="s.js">x="<img src=a.png>"</script><a href="doc.md">d</a>' +
    '<img src="data:image/png;base64,AA"><img src="blob:x"><use href="#a"/><svg xmlns="http://www.w3.org/2000/svg"></svg>' +
    '<iframe src="a.html"></iframe><p>&lt;img src="code.png"&gt;</p>';
  assert.equal(rewriteHtml(input, t.hooks), input);
  assert.deepEqual(t.local, []);
}
{
  const t = collect();
  const out = rewriteHtml('<img src="https://cdn.jsdelivr.net/x.svg"><img src="//example.com/a.png"><img src="http://x.test/a.png">', t.hooks);
  assert.deepEqual([...t.remote], ["https://cdn.jsdelivr.net", "https://example.com"]);
  assert.deepEqual(t.insecure, ["http://x.test/a.png"]);
  assert.match(out, /src="https:\/\/example.com\/a.png"/);
}
{
  const t = collect();
  const css =
    '@import url("https://fonts.googleapis.com/css?f=A");a{background:url("images/q.png") no-repeat}' +
    "b{x:url(f.woff2?v=1#z)}c{x:url('data:image/svg+xml,<svg xmlns=\"http://www.w3.org/2000/svg\" a=\"url(n.png)\"/>')}" +
    '/* url(comment.png) */d::after{content:"url(text.png)"}';
  const out = rewriteCss(css, t.hooks);
  assert.deepEqual(t.local, ["images/q.png", "f.woff2"]);
  assert.deepEqual([...t.remote], ["https://fonts.googleapis.com", "https://fonts.gstatic.com"]);
  assert.match(out, /a\{background:url\("__MARP_ASSET_0__"\) no-repeat\}b\{x:url\("__MARP_ASSET_1__"\)\}/);
  assert.match(out, /content:"url\(text\.png\)"/);
}
{
  // 参照を置き換えても、元のパスで指定した CSS のセレクタが一致する
  const t = collect();
  const html = rewriteHtml('<img src="images/a.svg" alt="x"><video poster="p.png"></video><img src="https://e.test/a.svg">', t.hooks);
  assert.match(html, /<img src="__MARP_ASSET_0__" alt="x" data-mv-src="images\/a\.svg">/);
  assert.match(html, /<video poster="__MARP_ASSET_1__" data-mv-poster="p\.png">/);
  assert.match(html, /<img src="https:\/\/e\.test\/a\.svg">$/);
  assert.equal(
    rewriteCss('p:has(> img[src$="/a.svg"]){}img[src]{}[ SRC *= a.svg i ]{}img[alt="[src=x]"]{}/* [src] */a[href="b"]{}', t.hooks),
    'p:has(> img:is([src$="/a.svg"],[data-mv-src$="/a.svg"])){}img:is([src],[data-mv-src]){}' +
      ':is([ SRC *= a.svg i ],[data-mv-src*= a.svg i ]){}img[alt="[src=x]"]{}/* [src] */a[href="b"]{}',
  );
}

// JSONC
assert.deepEqual(
  settingsThemes(parseJsonc('\uFEFF{\n // c\n "a": "http://x/*y*/,}", /* b */\n "markdown.marp.themes": ["./themes/g.css", "https://e/x.css",],\n}')),
  ["./themes/g.css"],
);
assert.equal((parseJsonc('{"a":"//not, }",}') as { a: string }).a, "//not, }");

// front matter / 見出し / 行番号
assert.equal(isMarpDeck("---\nmarp: true # x\n---\n"), true);
assert.equal(isMarpDeck("# marp: true\n"), false);
assert.equal(isMarpDeck("---\nmarp: false\n---\n"), false);
assert.equal(firstHeading("---\nmarp: true\n---\n\n```\n# no\n```\n## <!--fit--> **目次**<br>2\n"), "目次 2");
const lines = ["---", "marp: true", "---", "", "# a", "", "---", "", "b"];
assert.equal(contentLine(lines, 0, 3), 5);
assert.equal(contentLine(lines, 6, 3), 9);

// メディア表
assert.equal(mediaTypeOf("a/B.GIF")?.kind, "gif");
assert.equal(mediaTypeOf("x.mp4")?.mime, "video/mp4");
assert.equal(mediaTypeOf("x.m4a")?.kind, "audio");
assert.equal(mediaTypeOf(".env"), null);
assert.equal(mediaTypeOf("x.constructor"), null);
assert.equal(mediaTypeOf("png"), null);

console.log("assets.test: ok");
