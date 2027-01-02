// The Matrix launcher's public contract (statewalker/statewalker-root#1039): a view that frames
// the browser Matrix client of cellb.dev's `apps/matrix` (matrix-js-sdk) on its own origin,
// pointed at a Matrix homeserver the fragment does not run. The homeserver stays the plain CellB
// app it is (`pnpm matrix node`, or `pnpm matrix browser`); the fragment's settings say where the
// client and the homeserver are. Research: statewalker-root
// subjects/platform/research/matrix-on-the-platform.md, option C.

import { declare, s } from "@statewalker/core.sdk/schema";

export const ID = "org.statewalker.matrix";
const { command, key } = declare(ID);

/** The Matrix view's component (the client half's). */
export const MATRIX_PANEL = "MatrixPanel";

/** The Matrix view's object: one per app runtime (the settings are the runtime's; who is signed
 * in to Matrix is the frame's own, per browser). */
export const MATRIX_VIEW = "matrix";
export const MATRIX_TYPE = key("matrix");

/** The addresses `pnpm matrix node` prints (cellb.dev `apps/matrix`, scripts/launch.ts). */
export const DEFAULT_CLIENT = "http://localhost:5173/__cellb/client.html";
export const DEFAULT_HOMESERVER = "http://127.0.0.1:8008";

/** The command that starts the homeserver and the client, in cellb.dev's `apps/matrix`. */
export const START_COMMAND = "pnpm matrix node";

/** The settings: where the client page is, and the homeserver it uses (its `?hs=`). An empty
 * homeserver leaves the client on its own default: the client's origin, which is the browser
 * installation (`pnpm matrix browser`, its host tab open). */
export const CLIENT_SETTING = "client";
export const HOMESERVER_SETTING = "homeserver";

/** An address of the web as a person types it: without its "https://" too, and this computer's own
 * without its "http://". */
export function webAddress(typed: string): string {
  const text = typed.trim().replace(/\/+$/, "");
  const host = /^(localhost|[a-z\d-]+(?:\.[a-z\d-]+)+)(?::\d+)?(?:[/?#]|$)/i.exec(text)?.[1];
  if (!host) return text;
  return `${/^(localhost|127(\.\d+){3})$/i.test(host) ? "http" : "https"}://${text}`;
}

/**
 * The address the view frames: the client page with the homeserver as its `?hs=`, or the
 * client page as it is when no homeserver is set. Undefined for a client address that is not an
 * absolute http(s) URL.
 */
export function frameUrl(client: string, homeserver: string): string | undefined {
  let url: URL;
  try {
    url = new URL(webAddress(client));
  } catch {
    return undefined;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return undefined;
  const hs = webAddress(homeserver);
  if (hs) url.searchParams.set("hs", hs);
  return url.href;
}

/** Opens the Matrix view. */
export const ShowMatrix = command("show", {
  title: "Matrix",
  categories: ["Sharing"],
  tags: ["messages", "sharing"],
  access: "read",
  output: s.object({ surfaceId: s.string({ description: "The Matrix view's id" }) }),
});
