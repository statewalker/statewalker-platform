// The previewer's public contract (statewalker/statewalker-root#859, the projects ADR's decision
// 14): a project's build output (the manifest's output folder) served on a session origin of its
// own, with PeerShare's session shell, and framed in a member's preview view. The page reads the
// output as its member, through the content route: what they may not read, the preview does
// not show. The view reloads when the change stream touches the output.

import { declare, s } from "@statewalker/core.sdk/schema";

export const ID = "org.statewalker.preview";
const { command, key } = declare(ID);

/** The preview view's component (the client half's). */
export const PREVIEW_PANEL = "PreviewPanel";
export const PREVIEW_TYPE = key("preview");
export const PREVIEW_VIEW_PREFIX = "preview-";
/** A member's preview view (one per member: it shows one project at a time). */
export const previewView = (user: string) =>
  `${PREVIEW_VIEW_PREFIX}${user ? encodeURIComponent(user) : "-"}`;

/** The session origin's name for a member's preview of a project: a DNS label, stable, so the
 * page frames the same origin for it again (`ps-<name>.localhost` on the loopback). */
export function sessionName(user: string, project: string): string {
  let h = 0x811c9dc5;
  for (const c of `${user}\n${project}`) {
    h ^= c.codePointAt(0) ?? 0;
    h = Math.imul(h, 0x01000193);
  }
  return `pv-${(h >>> 0).toString(36)}`;
}

/** The caller's view of the page that one file becomes (a notebook): to show beside its text
 * (`BuiltPage`), so it has the page and its console, and none of the preview's own bar. */
export const pageView = (user: string, uri: string) =>
  `${PREVIEW_VIEW_PREFIX}page-${encodeURIComponent(user)}-${encodeURIComponent(uri)}`;
export const ShowPage = command("page", {
  title: "Preview of a Page",
  access: "read",
  embed: "at-once",
  input: { uri: s.string({ description: "The file (resource://…) a build makes a page of" }) },
  output: s.object({ surfaceId: s.string({ description: "The view's id" }) }),
  errors: {
    "no-page": s.object({ uri: s.string() }, { description: 'No build makes a page of "{uri}"' }),
  },
});

/** Opens the caller's preview of a project (its name or folder URI; the first project they see
 * by default). A project they do not see, or whose output folder they may not read, is a refusal
 * (404); an agent's call too (403): neither is a failure of the command. */
export const ShowPreview = command("show", {
  title: "Preview",
  access: "read",
  input: { project: s.optional(s.string({ description: "A project's name or its folder's URI" })) },
  output: s.object({ surfaceId: s.string({ description: "The preview view's id" }) }),
});
