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
import { TooLarge } from "./archive.js";
import { OFFICE, officeText } from "./office.js";

/** The bytes of a side; undefined when there is no such file, or was none. */
async function bytesOf(
  { workspace, caller, runtime }: CommandScope,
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
    const agent = caller && runtime.principal({ caller }).agent;
    return await source.read(side.uri, side.version, {
      ...(caller ? { caller } : {}),
      ...(agent ? { agent } : {}),
    });
  } catch (e) {
    // a failure the source's own commands declare is told as this one's; a refusal stays one
    if (e instanceof CommandFailure) return fail(ReadSide, "unreadable", { reason: e.message });
    throw e;
  }
}

/** Text as it is written, its mark (BOM) included: UTF-8, else Windows-1252, which gives every byte a
 * character of its own. Two files that differ have another text, or another encoding. */
function decoded(bytes: Uint8Array): Pick<SideText, "text" | "encoding"> {
  try {
    return { text: new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes) };
  } catch {
    return { text: new TextDecoder("windows-1252").decode(bytes), encoding: "windows-1252" };
  }
}

/** A file's bytes as text to compare. */
export function textOf(name: string, bytes: Uint8Array | undefined): SideText {
  if (!bytes) return { kind: "absent" };
  let read: Pick<SideText, "text" | "encoding"> = {};
  let kind: SideText["kind"] = "text";
  try {
    if (OFFICE.test(name)) {
      kind = "document";
      read = { text: officeText(bytes) };
    } else if (!bytes.subarray(0, 8192).includes(0)) {
      if (bytes.length > MAX_TEXT * 4) return { kind: "too-large" };
      read = decoded(bytes);
    }
  } catch (e) {
    if (e instanceof TooLarge) return { kind: "too-large" };
    throw e;
  }
  if (read.text === undefined) return { kind: "binary" };
  return read.text.length > MAX_TEXT ? { kind: "too-large" } : { kind, ...read };
}

export const readSide = async (scope: CommandScope, side: Side): Promise<SideText> =>
  textOf(side.uri, await bytesOf(scope, side));
