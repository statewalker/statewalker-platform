// The Matrix view's texts: English here, de, fr and ru in the sidecar (src/l10n/).

/** What the texts need of a view's context: its translator. */
interface Scope {
  t(key: string, english: string, params?: Record<string, unknown>): Promise<string>;
}

export async function labels(ctx: Scope): Promise<Record<string, string>> {
  return {
    checking: await ctx.t("view.checking", "Looking for the Matrix server…"),
    down: await ctx.t("view.down", "No Matrix server answers at {homeserver}."),
    start: await ctx.t(
      "view.start",
      "Start it with {command} in cellb.dev's apps/matrix, then press Retry.",
    ),
    check: await ctx.t(
      "view.check",
      "Check its address in the settings, or ask whoever runs it whether it is on. Then press Retry.",
    ),
    unset: await ctx.t(
      "view.unset",
      "Matrix is an open network for chats between people. To chat here, give the address of a Matrix client's page, and of your server, in the settings.",
    ),
    settings: await ctx.t("view.settings", "Open the settings"),
    retry: await ctx.t("view.retry", "Retry"),
    open: await ctx.t("view.open", "Open in a new tab"),
    badclient: await ctx.t(
      "view.badclient",
      "The address of the client in the settings is not a web address: {client}. One looks like https://chat.example.com",
    ),
    nohomeserver: await ctx.t("view.nohomeserver", "No server is set: the client uses its own."),
  };
}
