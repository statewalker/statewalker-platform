// The Matrix view's texts: English here, de, fr and ru in the sidecar (src/l10n/).

/** What the texts need of a view's context: its translator. */
interface Scope {
  t(key: string, english: string, params?: Record<string, unknown>): Promise<string>;
}

export async function labels(ctx: Scope): Promise<Record<string, string>> {
  return {
    checking: await ctx.t("view.checking", "Looking for the Matrix homeserver…"),
    down: await ctx.t("view.down", "No Matrix homeserver answers at {homeserver}."),
    start: await ctx.t(
      "view.start",
      "Start it with {command} in cellb.dev's apps/matrix, then press Retry.",
    ),
    retry: await ctx.t("view.retry", "Retry"),
    open: await ctx.t("view.open", "Open in a new tab"),
    badclient: await ctx.t(
      "view.badclient",
      "The client setting is not an http(s) address: {client}",
    ),
    nohomeserver: await ctx.t(
      "view.nohomeserver",
      "No homeserver set: the client uses its own origin (the browser installation; keep its host tab open).",
    ),
  };
}
