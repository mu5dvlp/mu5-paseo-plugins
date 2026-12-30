// HtmlFrame に載せる固定の 1 ページ。デッキは含めない (html を変えるとフレームが読み直されるため)
import { CORE_SOURCE } from "./core.ts";
import { MEDIA_HANDLERS } from "./media/index.ts";
import { PLAYER_SOURCE } from "./media/player.ts";

const PAGE_CSS = `
html,body{margin:0;height:100%;overflow:hidden;background:var(--mv-surface0,#888)}
#root{position:relative;height:100%;box-sizing:border-box;padding:8px;overflow-y:auto;overflow-x:hidden;background:var(--mv-surface1,transparent)}
#root.single{display:flex;align-items:center;justify-content:center;overflow:hidden}
.slot{position:relative;margin:0 auto 10px;overflow:hidden;background:#fff;box-shadow:0 1px 4px rgba(0,0,0,.35)}
#root.single .slot{display:none;margin:0;flex:none}
#root.single .slot.current{display:block}
.slot>.marpit,.slot>.marpit>svg{display:block;width:100%;height:100%}
#status{position:fixed;left:0;right:0;top:40%;text-align:center;font:14px sans-serif;color:var(--mv-muted,#888);pointer-events:none}
.mv-missing{display:inline-block;padding:8px 12px;border:2px dashed #c0392b;color:#c0392b;background:#fff;font:18px/1.4 sans-serif;overflow-wrap:anywhere}
.mv-player{position:relative;display:inline-block;max-width:100%;vertical-align:middle}
.mv-player video{display:block;max-width:100%;background:#000}
.mv-player video:not([width]):not([style*="width"]):not([controls]){width:480px;height:270px;background:#000}
.mv-player button{font:600 22px/1 sans-serif;padding:14px 20px;border:0;border-radius:999px;background:rgba(0,0,0,.75);color:#fff;cursor:pointer;white-space:nowrap}
.mv-player.mv-video button{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%)}
`;

const inline = (js: string) => js.replace(/<\/(script)/gi, "<\\/$1");

const handlers = MEDIA_HANDLERS.map((h) => `handlers[${JSON.stringify(h.kind)}] = { load: ${JSON.stringify(h.load)}, mount: ${h.source} };`);

export const PAGE_HTML = `<!doctype html>
<html lang="ja">
<head>
<meta charset="utf-8">
<style>${PAGE_CSS}</style>
<style id="deck-css"></style>
</head>
<body>
<div id="root" class="scroll" tabindex="-1"></div>
<div id="status">読み込み中…</div>
<script>
${inline(`(function () {
var handlers = {};
${handlers.join("\n")}
${PLAYER_SOURCE}
${CORE_SOURCE}
})();`)}
</script>
</body>
</html>
`;
