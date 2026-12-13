// PROTOTYPE: the views every UI fragment agrees on. "editor": the surface a resource opens in;
// fragments provide it per MIME type (markdown, image, pdf; files as the fallback).

import { viewToken } from "../model/tokens.ts";
import type { A2uiMessage } from "./messages.ts";

export const Editor = viewToken<A2uiMessage[]>("editor");
