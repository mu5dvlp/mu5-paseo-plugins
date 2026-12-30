// Paseo のコンパイラは依存の型定義まで辿り、解決できない型 import があるとビルドを失敗させる
// (highlight.js/private や markdown-it/lib など)。tsconfig の paths で依存の型をここに差し替える。
// esbuild は .d.ts への paths を無視するので、実行時は本物が読み込まれる。
export declare class Marp {
  constructor(options?: { html?: boolean; inlineSVG?: boolean; script?: false | { source: "inline" | "cdn" } });
  themeSet: { add(css: string): unknown; has(name: string): boolean };
  markdown: { parse(source: string, env: object): unknown[] };
  render(source: string, env: { htmlAsArray: true }): { html: string[]; css: string };
}
