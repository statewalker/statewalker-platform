// The previewer's public contract (statewalker/statewalker-root#859, the projects ADR's decision
// 14): a project's build output (the manifest's output folder) served on a session origin of its
// own, with PeerShare's session shell, and framed in a member's preview view. The page reads the
// output as its member, through the content route: what they may not read, the preview does
// not show. The view reloads when the change stream touches the output.

import { commandToken, type JsonSchema } from "@statewalker/core.kernel";

export const ID = "org.statewalker.preview";

/** The preview view's component (the client half's). */
export const PREVIEW_PANEL = "PreviewPanel";
export const PREVIEW_TYPE = `${ID}/preview`;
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

const object = (properties: Record<string, JsonSchema>, required: string[] = []): JsonSchema => ({
  type: "object",
  properties,
  required,
  additionalProperties: false,
});

/** Opens the caller's preview of a project (its name or folder URI; the first project they see
 * by default). */
export const ShowPreview = commandToken<{ project?: string }, { surfaceId: string }>(`${ID}/show`, {
  access: "read",
  input: object({
    project: { type: "string", description: "A project's name or its folder's URI" },
  }),
});
