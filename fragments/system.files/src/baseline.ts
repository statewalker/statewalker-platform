// A file's base version may move while its editor is open (a commit): what an editor's view type
// takes to have its page ask for it again, and mark the changed lines anew (./change-bars.ts).

import { changeWhen } from "@statewalker/core.sdk";
import { FileInfoChanged } from "./api.js";

/** Among an editor's `on`: what is known about its file (`params.uri`) changed. */
export const baseMayMove = changeWhen(FileInfoChanged, ({ uris }, { uri }) =>
  uris.some((at) => uri === at || String(uri).startsWith(`${at}/`)),
);

/** For the editor's `options` data, set by its `load`: another value each time. Its component's
 * `base` is bound to it. */
export const newBase = () => String(Date.now());
