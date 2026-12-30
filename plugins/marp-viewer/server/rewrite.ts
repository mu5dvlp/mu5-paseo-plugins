// marp が出した HTML / CSS のローカル参照をトークンに置き換える (純粋な関数)

export const token = (index: number) => `__MARP_ASSET_${index}__`;

export interface RewriteHooks {
  /** ローカル参照 (デコード済みのパス) を受け取り、アセット番号を返す */
  local(path: string): number;
  /** https の外部リソースの origin */
  remote(origin: string): void;
  /** CSP で読めない http の参照 */
  insecure(url: string): void;
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    // `100%.png` のような素の % を含む名前
    return value.replace(/(%[0-9A-Fa-f]{2})+/g, (run) => {
      try {
        return decodeURIComponent(run);
      } catch {
        return run;
      }
    });
  }
}

/** 置き換え後の文字列。置き換えないときは null。 */
export function rewriteRef(raw: string, hooks: RewriteHooks): string | null {
  const ref = raw.trim();
  if (!ref || ref.startsWith("#") || ref.startsWith("__MARP_ASSET_")) return null;
  if (/^(https?:)?\/\//i.test(ref)) {
    let url: URL;
    try {
      url = new URL(ref, "https://relative.invalid");
    } catch {
      return null;
    }
    if (url.hostname === "www.w3.org") return null;
    if (url.protocol === "http:") hooks.insecure(ref);
    else {
      hooks.remote(url.origin);
      if (url.hostname === "fonts.googleapis.com") hooks.remote("https://fonts.gstatic.com");
    }
    // `//host/...` はフレーム内では解決できないので https を付ける
    return ref.startsWith("//") ? `https:${ref}` : null;
  }
  // `C:\` は対象外。それ以外の scheme (data:, blob:, file: など) はそのまま
  if (/^[a-z][a-z0-9+.-]+:/i.test(ref)) return null;
  const path = safeDecode(ref.replace(/[?#].*$/, ""));
  return path ? token(hooks.local(path)) : null;
}

/** 置き換える前の参照を残しておく属性 */
const originalAttr = (attr: string) => `data-mv-${attr.toLowerCase()}`;

export function rewriteCss(css: string, hooks: RewriteHooks): string {
  // コメントと文字列を先に消費して、その中の url( を拾わないようにする
  const pattern =
    /\/\*[\s\S]*?\*\/|@import\s+(["'])((?:\\.|(?!\1)[^\\\n])*)\1|url\(\s*(?:"((?:\\.|[^"\\])*)"|'((?:\\.|[^'\\])*)'|([^"'\s)][^)]*?)|)\s*\)|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\[\s*(src|poster)\s*((?:[~|^$*]?=\s*(?:"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|[^\]\s"']+)\s*[is]?\s*)?)\]/gi;
  return css.replace(pattern, (match, _q, imported, dq, sq, bare, attr, condition) => {
    // 置き換えたあとも `img[src$="/a.svg"]` のようなセレクタが元の参照で一致するようにする
    if (attr !== undefined) return `:is(${match},[${originalAttr(attr)}${condition}])`;
    if (imported !== undefined) {
      if (/^(https?:)?\/\//i.test(imported)) rewriteRef(imported, hooks);
      return match;
    }
    const value: string | undefined = dq ?? sq ?? bare;
    if (value === undefined) return match;
    const next = rewriteRef(value.replace(/\\(["'() ])/g, "$1"), hooks);
    return next === null ? match : `url("${next}")`;
  });
}

const ENTITIES: Record<string, string> = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">" };

export function decodeEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|quot|apos|lt|gt);/gi, (match, name: string) => {
    if (name[0] !== "#") return ENTITIES[name.toLowerCase()]!;
    const code = name[1]?.toLowerCase() === "x" ? parseInt(name.slice(2), 16) : Number(name.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : match;
  });
}

const encodeAttr = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const ATTR = /(\s+)([^\s"'=<>/]+)(?:(\s*=\s*)("[^"]*"|'[^']*'|[^\s"'=<>`]+))?/g;
const MARKUP =
  /<!--[\s\S]*?-->|<(script)\b[^>]*>[\s\S]*?<\/script>|(<style\b[^>]*>)([\s\S]*?)(<\/style>)|<([a-zA-Z][\w:-]*)((?:\s+[^\s"'=<>/]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'=<>`]+))?)*)(\s*\/?>)/g;

function isResourceAttr(tag: string, attr: string): boolean {
  if (attr === "src") return !["script", "iframe", "embed", "frame"].includes(tag);
  if (attr === "poster") return tag === "video";
  if (attr === "href" || attr === "xlink:href") return tag === "image" || tag === "feimage";
  return false;
}

export function rewriteHtml(html: string, hooks: RewriteHooks): string {
  return html.replace(MARKUP, (match, script, styleOpen, styleBody, styleClose, tag, attrs, end) => {
    if (script) return match;
    if (styleOpen) return styleOpen + rewriteCss(styleBody, hooks) + styleClose;
    if (!tag) return match;
    const name = (tag as string).toLowerCase();
    let originals = "";
    const next = (attrs as string).replace(ATTR, (attr, space, key: string, eq, quoted: string | undefined) => {
      if (quoted === undefined) return attr;
      const lower = key.toLowerCase();
      const value = decodeEntities(/^["']/.test(quoted) ? quoted.slice(1, -1) : quoted);
      let replaced: string | null = null;
      if (lower === "style") {
        const css = rewriteCss(value, hooks);
        if (css !== value) replaced = css;
      } else if (isResourceAttr(name, lower)) {
        replaced = rewriteRef(value, hooks);
        if (replaced !== null && (lower === "src" || lower === "poster")) originals += ` ${originalAttr(lower)}="${encodeAttr(value)}"`;
      }
      return replaced === null ? attr : `${space}${key}${eq}"${encodeAttr(replaced)}"`;
    });
    return `<${tag}${next}${originals}${end}`;
  });
}
