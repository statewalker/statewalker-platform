// What an editor of text opens: its text is one field of its view object, and a value the wire does
// not take is never sent, so a file that is longer would stand there empty. Instead of the editor a
// view says that the file is too long, and offers to download it.

import type { Resource } from "@statewalker/core.sdk";
import { editorRef } from "@statewalker/core.sdk/a2ui";
import type { ViewRef } from "@statewalker/core.sdk/views";
import { FileContent, NO_VIEWER } from "./api.js";

/** The longest text an editor opens, in bytes as JSON: below what the wire takes of one value
 * (960 KiB), with room to type. */
export const LONGEST_TEXT = 900_000;
/** One byte of a file is at most this many as JSON. */
const AS_JSON = 6;

/** Whether `resource`'s text is too long for an editor. */
export async function tooLong(resource: Resource): Promise<boolean> {
  const content = resource.require(FileContent);
  const stats = await content.files.stats(content.path);
  const size = stats?.kind === "file" ? stats.size : 0;
  if (size > LONGEST_TEXT) return true;
  if (size * AS_JSON <= LONGEST_TEXT) return false;
  const text = (await content.text()) ?? "";
  return new TextEncoder().encode(JSON.stringify(text)).length > LONGEST_TEXT;
}

/** The ref of the text editor `type` on `resource`, or of the view that says it is too long. */
export const textEditorRef = async (type: string, resource: Resource): Promise<ViewRef> =>
  editorRef((await tooLong(resource)) ? NO_VIEWER : type, resource.uri);
