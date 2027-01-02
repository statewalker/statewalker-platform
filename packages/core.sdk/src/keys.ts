// Ids and keys (statewalker-root ADR subjects/platform/adr/2026-12-14-fragment-and-key-naming.md).
// A fragment or application id is reverse-domain: lowercase parts of `[a-z0-9-]`, each starting
// with a letter, separated by dots (`system.files`, `org.statewalker.markdown`). Every key a
// fragment declares is `<fragment id>/<local key>`, the local key `[a-z0-9-]` parts with `.` for
// grouping, one `/` only (`system.files/new-file`, `system.files/editors.default`).

const PART = "[a-z][a-z0-9-]*";
const ID = new RegExp(`^${PART}(?:\\.${PART})*$`);
const LOCAL = /^[a-z0-9][a-z0-9-]*(?:\.[a-z0-9][a-z0-9-]*)*$/;

/** Whether `id` is a well-formed fragment or application id. */
export const isId = (id: string): boolean => ID.test(id);

/** The owner and the local part of a key, or undefined when it is not `<id>/<local key>`. */
export function splitKey(key: string): { owner: string; local: string } | undefined {
  const at = key.indexOf("/");
  if (at < 0) return undefined;
  const owner = key.slice(0, at);
  const local = key.slice(at + 1);
  return isId(owner) && LOCAL.test(local) ? { owner, local } : undefined;
}

/** Whether `key` is `<owner>/<local key>`, well formed. */
export const ownsKey = (owner: string, key: string): boolean => splitKey(key)?.owner === owner;

/** A command's name as an MCP or model tool (ADR point 9): `.` -> `_`, `/` -> `__`
 * ("system.files/new-file" -> "system_files__new-file"). Keys never contain `_`, so the mapping is
 * reversible, and `[A-Za-z0-9_-]` is valid for MCP, Anthropic and OpenAI. */
export const toolName = (command: string): string =>
  command.replaceAll("/", "__").replaceAll(".", "_");

/** The tool that runs a command by its id, where an agent is not given each as a tool of its own. No
 * command has that tool name. */
export const RUN_TOOL = "run_command";

/** The command a tool name stands for: `toolName`'s inverse. */
export const commandOfTool = (tool: string): string =>
  tool.replaceAll("__", "/").replaceAll("_", ".");

/** The longest tool name every provider takes (OpenAI's limit; MCP and Anthropic take 128). */
export const MAX_TOOL_NAME = 64;

/** Who may run a command as a tool: these exposures make it one. */
export const TOOL_EXPOSURES: readonly string[] = ["agent", "mcp"];

/** The methods a command's declared route may answer (`CommandToken.http`). */
export const HTTP_METHODS: readonly string[] = ["GET", "POST", "PUT", "PATCH", "DELETE"];

const SEGMENT = /^(?:[a-z0-9][a-z0-9.-]*|:[a-z][a-zA-Z0-9]*)$/;

/** Whether `path` is a route's path: `/`-separated segments, each `[a-z0-9.-]` (not starting
 * with a dot) or a parameter `:name` ("notes/:name/raw"); no leading or trailing `/`. */
export const isHttpPath = (path: string): boolean =>
  path.split("/").every((segment) => SEGMENT.test(segment));

/** A route's path with its parameters unnamed: two routes with the same shape are one. */
export const httpShape = (path: string): string =>
  path
    .split("/")
    .map((s) => (s.startsWith(":") ? ":" : s))
    .join("/");

/** The parameters of request path `path` (its segments URI-encoded) if it matches route path
 * `pattern`; undefined otherwise. */
export function matchHttpPath(pattern: string, path: string): Record<string, string> | undefined {
  const want = pattern.split("/");
  const got = path.split("/");
  if (want.length !== got.length) return undefined;
  const params: Record<string, string> = {};
  for (const [i, w] of want.entries()) {
    const g = got[i] ?? "";
    if (w.startsWith(":")) {
      if (!g) return undefined;
      try {
        params[w.slice(1)] = decodeURIComponent(g);
      } catch {
        return undefined; // a malformed parameter matches nothing
      }
    } else if (w !== g) return undefined;
  }
  return params;
}
