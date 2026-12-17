// The sandbox's grant (statewalker/statewalker-root#848; ADR 2026-11-19-code-kinds-and-trust):
// what a sandbox may reach, empty by default. Checked here, by the fragment's set-grant command and
// by the page's broker alike, and turned into the Biscuit block that narrows the page's token
// (core.kernel/client `ClientContext.narrow`), so the runtime's authorizer refuses what the grant does not
// name even if the broker were wrong.
//
// What a sandbox is never granted: a system fragment's command (installing fragments, the vault,
// security, the files outside its folder), the sandbox's own commands (it would widen its grant), a
// folder that is not a resource URI or that climbs out with `..`, a network entry that is not an
// http(s) origin.

/** What a sandbox may reach. */
export interface SandboxGrant {
  /** The folder the sandbox sees as its `/`, a resource URI (`resource://notes/demo`); none: no
   * files. */
  readonly folder?: string;
  /** The commands it may call, `<fragment-id>/<command-id>`: never a system fragment's. */
  readonly commands: readonly string[];
  /** The origins its requests are proxied to (`https://api.example.org`). */
  readonly network: readonly string[];
}

/** Nothing: every sandbox starts with it. */
export const EMPTY_GRANT: SandboxGrant = Object.freeze({
  commands: Object.freeze([]) as readonly string[],
  network: Object.freeze([]) as readonly string[],
});

/** A grant refused (a system command, a folder out of the URI form, a bad origin). */
export class SandboxGrantError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SandboxGrantError";
  }
}

/** The fragment's id (api.ts repeats it; here so the broker needs nothing else). */
const OWN = "org.statewalker.sandbox";

/** The system.files commands the broker runs for the granted folder: granted with a folder only,
 * and never through `call`. */
export const FILE_COMMANDS = ["system.files/list", "system.files/read", "system.files/write"];

const COMMAND = /^([a-z][a-z0-9-]*(?:\.[a-z0-9-]+)*)\/([a-z][a-z0-9-]*)$/;

/** May a sandbox be granted `command`? Not a system fragment's, not the sandbox's own. */
export function isGrantable(command: string): boolean {
  const fragment = COMMAND.exec(command)?.[1];
  if (!fragment) return false;
  return !(fragment === "system" || fragment.startsWith("system.") || fragment === OWN);
}

const FOLDER = /^resource:\/\/([^/\\]+)((?:\/[^/\\]+)*)\/?$/;

/** The grant as it may be given, normalized; throws `SandboxGrantError` for any refused part.
 * `offered`: the commands the runtime offers a sandbox (commands outside it are refused). */
export function checkGrant(grant: SandboxGrant, offered?: readonly string[]): SandboxGrant {
  const commands = [...new Set(grant.commands ?? [])];
  for (const command of commands) {
    if (typeof command !== "string" || !COMMAND.test(command))
      throw new SandboxGrantError(`"${command}" is not a command id (<fragment-id>/<command-id>)`);
    if (!isGrantable(command))
      throw new SandboxGrantError(
        `"${command}" is a system or the sandbox's own command: a sandbox is never granted one`,
      );
    if (offered && !offered.includes(command))
      throw new SandboxGrantError(`"${command}" is not offered to sandboxes on this runtime`);
  }
  const network = [...new Set(grant.network ?? [])].map((entry) => {
    let url: URL;
    try {
      url = new URL(entry);
    } catch {
      throw new SandboxGrantError(`"${entry}" is not an origin`);
    }
    if (
      (url.protocol !== "https:" && url.protocol !== "http:") ||
      url.origin !== String(entry).replace(/\/$/, "")
    )
      throw new SandboxGrantError(`"${entry}" is not an http(s) origin`);
    return url.origin;
  });
  let folder: string | undefined;
  if (grant.folder !== undefined && grant.folder !== "") {
    const match = typeof grant.folder === "string" ? FOLDER.exec(grant.folder) : null;
    const segments = (match?.[2] ?? "").split("/").filter(Boolean);
    // a segment is refused as it is and as the files layer decodes it (`%2e%2e` is `..`, `%2f` a
    // slash): the folder shown is the folder the runtime resolves
    // and nothing the URL parser strips or moves (controls, spaces, a query, a fragment, a user
    // or port in the host): the folder parses back to itself (gate pass 2 of #303)
    const plain = ![...String(grant.folder).slice("resource://".length)].some(
      (c) => c.charCodeAt(0) <= 0x20 || c.charCodeAt(0) === 0x7f || "?#@:".includes(c),
    );
    const parsed = [`resource://${match?.[1]}`, ...segments].join("/");
    if (
      !match ||
      !plain ||
      /%/.test(match[1] ?? "") ||
      !segments.every(isName) ||
      !roundTrips(parsed)
    )
      throw new SandboxGrantError(
        `"${grant.folder}" is not a folder (resource://<project>/<path>)`,
      );
    folder = parsed;
  }
  return Object.freeze({
    ...(folder ? { folder } : {}),
    commands: Object.freeze(commands),
    network: Object.freeze(network),
  });
}

/** Does `uri` parse back to itself, with no query or fragment? */
function roundTrips(uri: string): boolean {
  try {
    const url = new URL(uri);
    return url.href === uri && !url.search && !url.hash;
  } catch {
    return false;
  }
}

/** Is `segment` one name, as given and once decoded: not `.` or `..`, no slash of either kind? */
function isName(segment: string): boolean {
  let decoded: string;
  try {
    decoded = decodeURIComponent(segment);
  } catch {
    return false;
  }
  return ![segment, decoded].some((s) => s === "." || s === ".." || /[/\\]/.test(s));
}

/** The URI of `path` inside the granted folder (the sandbox's `/`); throws outside it. A path is
 * literal names: each segment is percent-encoded into the URI, so an encoded dot segment
 * (`%2e%2e`) is a name in the folder, which the URL parser never resolves and the files layer
 * decodes back to the name (gate pass 1 of statewalker/statewalker-platform#303). */
export function inFolder(grant: SandboxGrant, path: string): string {
  if (!grant.folder) throw new SandboxGrantError("no folder is granted to this sandbox");
  const segments = String(path).split(/[/\\]/).filter(Boolean);
  if (segments.some((s) => s === "." || s === ".."))
    throw new SandboxGrantError(`"${path}" leaves the granted folder`);
  return [grant.folder, ...segments.map(encodeURIComponent)].join("/");
}

/** Every command the narrowed token may run: the granted ones, and the file commands with a
 * folder. */
export const grantedCommands = (grant: SandboxGrant): string[] => [
  ...grant.commands,
  ...(grant.folder ? FILE_COMMANDS : []),
];

/** The Biscuit block that narrows the page's token to `grant`: a `granted` fact per command (each
 * a parameter, never Datalog text) and one check. With nothing granted, nothing passes. */
export function narrowing(grant: SandboxGrant): { code: string; params: Record<string, string> } {
  const params: Record<string, string> = {};
  const facts = grantedCommands(grant).map((command, i) => {
    params[`c${i}`] = command;
    return `granted({c${i}});`;
  });
  return {
    code: [...facts, 'check if operation("run"), command($c), granted($c);'].join("\n"),
    params,
  };
}
