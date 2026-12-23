// One side of a comparison, read as its caller: the file as it is now, or a version from the source
// that keeps it, as text.

import { Access, CommandFailure, type CommandScope, fail } from "@statewalker/core.sdk";
import { FileContent } from "@statewalker/system.files/api";
import {
  MAX_TEXT,
  ReadSide,
  type Side,
  type SideText,
  VersionSource,
  type VersionSourceApi,
} from "./api.js";
import { OFFICE, officeText, TooLarge } from "./office.js";

/** The bytes of a side; undefined when there is no such file, or was none. */
async function bytesOf(
  { workspace, caller }: CommandScope,
  side: Side,
): Promise<Uint8Array | undefined> {
  // first the caller's access: a hidden file is a 404 whatever a source would say of it
  if (caller) workspace.require(Access).assert(side.uri, "read", { caller });
  if (side.version === undefined) return workspace.resource(side.uri).require(FileContent).bytes();
  const source = workspace.registry
    .match(workspace, VersionSource.id)
    .map((provider) => provider.create(workspace) as VersionSourceApi)
    .find(({ id }) => id === side.source);
  if (!source) return fail(ReadSide, "unknown-source", { source: side.source ?? "" });
  try {
    return await source.read(side.uri, side.version, caller ? { caller } : {});
  } catch (e) {
    // a failure the source's own commands declare is told as this one's; a refusal stays one
    if (e instanceof CommandFailure) return fail(ReadSide, "unreadable", { reason: e.message });
    throw e;
  }
}

/** A file's bytes as text to compare. */
export function textOf(name: string, bytes: Uint8Array | undefined): SideText {
  if (!bytes) return { kind: "absent" };
  let text: string | undefined;
  let kind: SideText["kind"] = "text";
  try {
    if (OFFICE.test(name)) {
      kind = "document";
      text = officeText(bytes);
    } else if (!bytes.subarray(0, 8192).includes(0)) {
      if (bytes.length > MAX_TEXT * 4) return { kind: "too-large" };
      text = new TextDecoder().decode(bytes);
    }
  } catch (e) {
    if (e instanceof TooLarge) return { kind: "too-large" };
    throw e;
  }
  if (text === undefined) return { kind: "binary" };
  return text.length > MAX_TEXT ? { kind: "too-large" } : { kind, text };
}

export const readSide = async (scope: CommandScope, side: Side): Promise<SideText> =>
  textOf(side.uri, await bytesOf(scope, side));
