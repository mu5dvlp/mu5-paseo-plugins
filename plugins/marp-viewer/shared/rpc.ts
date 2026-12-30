import { defineRpc, defineSubscription } from "@getpaseo/plugin";
import { z } from "zod";

// SDK 0.22.4 の型に permissions がないので展開して渡す (新しいホストはこの権限で許可を判定する)
const access = { permissions: ["workspace.read"] };

const failure = z.object({ ok: z.literal(false), error: z.string() });

export const assetSchema = z.object({
  key: z.string(),
  /** ワークスペースからの相対パス。解決できないときはデッキに書かれた参照そのまま */
  path: z.string(),
  mime: z.string(),
  kind: z.enum(["image", "gif", "video", "audio", "font"]),
  size: z.number(),
  error: z.string().optional(),
});
export type Asset = z.infer<typeof assetSchema>;

export const slideSchema = z.object({ html: z.string(), line: z.number(), title: z.string() });

export const deckSchema = z.object({
  ok: z.literal(true),
  path: z.string(),
  slides: z.array(slideSchema),
  css: z.string(),
  script: z.string(),
  warnings: z.array(z.string()),
  remoteOrigins: z.array(z.string()),
  assets: z.array(assetSchema),
});
export type Deck = z.infer<typeof deckSchema>;

export const decksList = defineRpc({
  name: "decks.list",
  ...access,
  input: z.object({ workspaceId: z.string() }),
  output: z.discriminatedUnion("ok", [
    z.object({
      ok: z.literal(true),
      decks: z.array(z.object({ path: z.string(), title: z.string(), mtime: z.number() })),
      truncated: z.boolean(),
    }),
    failure,
  ]),
});

export const deckRender = defineRpc({
  name: "deck.render",
  ...access,
  input: z.object({ workspaceId: z.string(), path: z.string() }),
  output: z.discriminatedUnion("ok", [deckSchema, failure]),
});

export const assetRead = defineRpc({
  name: "asset.read",
  ...access,
  input: z.object({ workspaceId: z.string(), path: z.string(), offset: z.number().int().min(0) }),
  output: z.discriminatedUnion("ok", [
    z.object({ ok: z.literal(true), base64: z.string(), nextOffset: z.number().nullable() }),
    failure,
  ]),
});

export const deckWatch = defineSubscription({
  name: "deck.watch",
  ...access,
  input: z.object({ workspaceId: z.string(), path: z.string() }),
  event: z.object({ type: z.literal("changed") }),
});
