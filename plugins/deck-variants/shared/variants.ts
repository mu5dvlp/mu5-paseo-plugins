import { defineRpc, defineSubscription } from "@getpaseo/plugin";
import { z } from "zod";

// SDK 0.22.4 の型に permissions が無いので展開して渡す（余剰プロパティ検査を避ける）。
// 権限を検査する新しいデーモンでは、指定が無いと Owner 専用になる。
const access = { permissions: ["workspace.read"] };

const state = z.enum(["synced", "behind", "base-missing", "snapshot-missing"]);
const mode = z.enum(["overrides", "pending"]);
const counts = z.object({ changed: z.number(), added: z.number(), removed: z.number() });
const node = z.object({
  /** ワークスペース相対。本家がワークスペース外なら、その指し先の文字列。 */
  path: z.string(),
  /** origin はバリアントでない本家。 */
  kind: z.enum(["origin", "variant"]),
  base: z.string().nullable(),
  exists: z.boolean(),
  state: state.nullable(),
  counts: counts.nullable(),
  cycle: z.boolean(),
  syncCommand: z.string().nullable(),
});

const slideRef = z.object({ page: z.number(), heading: z.string(), line: z.number() });
const segment = z.object({ text: z.string(), hl: z.boolean() });
const diffLine = z.object({
  type: z.enum(["ctx", "add", "del"]),
  text: z.string(),
  segments: z.array(segment).optional(),
});
const entry = z.object({
  kind: z.enum(["changed", "added", "removed", "equal-run"]),
  old: slideRef.optional(),
  new: slideRef.optional(),
  /** equal-run のスライド数。それ以外は 1。 */
  count: z.number(),
  hunks: z.array(diffLine),
  conflict: z.literal("possible").optional(),
});

const sideLine = z.object({
  /** 実ファイルの行番号（1 始まり）。 */
  n: z.number(),
  /** 左右が同じ行は右側だけが持つ。 */
  text: z.string().optional(),
  segments: z.array(segment).optional(),
});
const splitRow = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("slide"),
    change: z.enum(["equal", "changed", "added", "removed"]),
    old: slideRef.optional(),
    new: slideRef.optional(),
  }),
  z.object({
    kind: z.literal("line"),
    /** marker は variant-of 行で、変更に数えない。 */
    change: z.enum(["equal", "changed", "marker"]),
    left: sideLine.optional(),
    right: sideLine.optional(),
  }),
]);

const failure = z.object({ ok: z.literal(false), error: z.string() });
const comparison = { ok: z.literal(true), path: z.string(), base: z.string(), state, mode };

export const listRpc = defineRpc({
  name: "variants.list",
  ...access,
  input: z.object({ workspaceId: z.string() }),
  output: z.discriminatedUnion("ok", [
    z.object({ ok: z.literal(true), nodes: z.array(node), truncated: z.boolean() }),
    failure,
  ]),
});

const comparisonInput = z.object({ workspaceId: z.string(), path: z.string(), mode });

export const diffRpc = defineRpc({
  name: "variants.diff",
  ...access,
  input: comparisonInput,
  output: z.discriminatedUnion("ok", [z.object({ ...comparison, counts, entries: z.array(entry) }), failure]),
});

export const splitRpc = defineRpc({
  name: "variants.split",
  ...access,
  input: comparisonInput,
  output: z.discriminatedUnion("ok", [z.object({ ...comparison, rows: z.array(splitRow) }), failure]),
});

export const locateRpc = defineRpc({
  name: "variants.locate",
  ...access,
  input: z.object({ workspaceId: z.string(), path: z.string() }),
  output: z.discriminatedUnion("ok", [z.object({ ok: z.literal(true), path: z.string() }), failure]),
});

export const watchSubscription = defineSubscription({
  name: "variants.watch",
  ...access,
  input: z.object({ workspaceId: z.string() }),
  event: z.object({ type: z.literal("changed") }),
});

export type VariantState = z.infer<typeof state>;
export type DiffMode = z.infer<typeof mode>;
export type VariantNode = z.infer<typeof node>;
export type SideLine = z.infer<typeof sideLine>;
export type SplitRow = z.infer<typeof splitRow>;
export type SplitResult = z.infer<typeof splitRpc.output>;
export type SlideRef = z.infer<typeof slideRef>;
export type Segment = z.infer<typeof segment>;
export type DiffLine = z.infer<typeof diffLine>;
export type DiffEntry = z.infer<typeof entry>;
export type ListResult = z.infer<typeof listRpc.output>;
export type DiffResult = z.infer<typeof diffRpc.output>;
