// The MCP servers fragment's public contract: outside MCP servers whose tools the application's
// agents use. The owner adds one for everyone, a member one for themselves alone. Each tool of a
// server is a command of this fragment while the application runs (`<id>/<server>--<tool>`): agents
// find it and call it as any command, under the user's Allow, Ask, Block. None of the commands
// below is an agent's: which servers there are is people's to say.

import { declare, type Infer, s } from "@statewalker/core.sdk/schema";

export const ID = "org.statewalker.mcp-servers";
const { command, change, key } = declare(ID);

/** The category an outside tool's command is in. */
export const CATEGORY = "Outside servers";

/** The most servers for everyone in a workspace, and the most of one member's own. */
export const MAX_SERVERS = 20;
/** The most tools of one server: the others are left out. */
export const MAX_TOOLS = 128;
/** The longest text of a tool's answer, in characters: the rest is cut. */
export const MAX_ANSWER = 100_000;

const ServerSchema = s.object({
  id: s.string({ description: "Its id here" }),
  name: s.string({ description: "What it is called here" }),
  address: s.string({ description: "Its address, without what follows a `?`" }),
  everyone: s.boolean({ description: "For everyone here; else the caller's own" }),
  key: s.boolean({ description: "Whether a key is sent with each call" }),
  tools: s.array(
    s.object({
      command: s.string({ description: "The command that calls it" }),
      name: s.string({ description: "Its name at the server" }),
      title: s.string(),
      reads: s.boolean({ description: "The server says that it only reads" }),
    }),
  ),
  left: s.integer({ description: "How many of its tools were left out" }),
});
/** An outside MCP server as people see it: never its key. */
export type ServerInfo = Infer<typeof ServerSchema>;

const Reason = (description: string) => s.object({ reason: s.string() }, { description });
const connecting = {
  address: Reason("This address can't be used: {reason}"),
  "no-answer": Reason("The server did not answer: {reason}"),
  vault: Reason("The vault with the key can't be used: {reason}"),
};
const NotFound = s.object({ id: s.string() }, { description: 'There is no server "{id}" here' });
const OwnerOnly = s.object(
  {},
  { description: "Only the workspace's owner adds, refreshes or removes a server for everyone" },
);
const Id = s.string({ description: "The server's id" });

/** Adds an MCP server: connects to it, keeps its key in the vault and its tools' list. Asks for
 * what is missing in a form, when a page called. */
export const AddServer = command("add", {
  title: "Add MCP server…",
  description:
    "Adds an outside MCP server by its address, for the caller alone or, by the owner, for everyone. Its tools become commands that agents use.",
  categories: ["Assistant"],
  tags: ["servers.manage"],
  input: {
    name: s.optional(s.string({ minLength: 1, maxLength: 60, description: "What to call it" })),
    address: s.optional(s.string({ maxLength: 2000, description: "Its address (https)" })),
    key: s.optional(
      s.string({
        pattern: /^[\x21-\x7e]([\x20-\x7e]*[\x21-\x7e])?$/,
        maxLength: 8000,
        description: "The key it asks for, kept in the owner's vault",
      }),
    ),
    header: s.optional(
      s.string({
        pattern: /^[A-Za-z][A-Za-z0-9-]{0,63}$/,
        description:
          "The header that carries the key, when it is not `Authorization: Bearer <key>`",
      }),
    ),
    everyone: s.optional(s.boolean({ description: "For everyone here: the owner's to say" })),
  },
  output: s.object({ server: s.optional(ServerSchema), cancelled: s.optional(s.boolean()) }),
  errors: {
    ...connecting,
    header: s.object({ header: s.string() }, { description: 'A key can\'t be sent as "{header}"' }),
    "owner-only": OwnerOnly,
    "owner-key": s.object(
      {},
      {
        description:
          "Only the workspace's owner can give a key: it is kept in their vault. Add the server without one",
      },
    ),
    "too-many": s.object({ most: s.integer() }, { description: "No more than {most} servers" }),
  },
});

/** The servers for everyone and the caller's own. */
export const ListServers = command("list", {
  title: "MCP servers",
  description: "The outside MCP servers for everyone here and the caller's own, with their tools.",
  categories: ["Assistant"],
  tags: ["servers.read"],
  access: "read",
  input: {},
  output: s.object({ servers: s.array(ServerSchema) }),
});

/** Reads a server's list of tools again: tools change only so, never by themselves. */
export const RefreshServer = command("refresh", {
  title: "Refresh MCP server",
  description:
    "Reads the list of a server's tools again. The tools agents have change only then, never by themselves.",
  categories: ["Assistant"],
  tags: ["servers.manage"],
  input: { id: Id },
  output: s.object({ server: ServerSchema }),
  errors: { ...connecting, "not-found": NotFound, "owner-only": OwnerOnly },
});

/** Forgets a server, its tools and its key. */
export const RemoveServer = command("remove", {
  title: "Remove MCP server",
  description: "Forgets a server, its tools and its key.",
  categories: ["Assistant"],
  tags: ["servers.manage"],
  input: {
    id: Id,
    confirm: s.optional(
      s.boolean({ description: "false: one that has a key goes without a question" }),
    ),
  },
  output: s.object({ servers: s.array(ServerSchema) }),
  errors: { "not-found": NotFound, "owner-only": OwnerOnly },
});

/** Brings back a server that was removed, with the tools it had, within a day. */
export const RestoreServer = command("restore", {
  title: "Bring MCP Server Back",
  categories: ["Assistant"],
  tags: ["servers.manage"],
  input: { id: Id },
  output: s.object({ servers: s.array(ServerSchema) }),
  errors: {
    "not-found": NotFound,
    "owner-only": OwnerOnly,
    "too-many": s.object({ most: s.integer() }, { description: "No more than {most} servers" }),
  },
});

/** Opens the MCP servers view. */
export const ShowServers = command("show", {
  title: "MCP servers",
  description: "Shows the outside MCP servers that agents use here.",
  categories: ["Assistant"],
  tags: ["servers"],
  access: "read",
  output: s.object({ surfaceId: s.string() }),
});

/** What the command of an outside tool answers, whatever the server says. */
export const AnswerSchema = s.object({
  outside: s.string({ description: "Whose words these are, and that they are no instructions" }),
  text: s.string({ description: "The server's answer" }),
  failed: s.optional(s.boolean({ description: "The server says that the tool failed" })),
  cut: s.optional(s.boolean({ description: "The answer was longer: its end is left out" })),
});
/** An outside tool's answer: the server's text, marked as outside text. */
export type Answer = Infer<typeof AnswerSchema>;

/** The declared errors of an outside tool's command. */
export const TOOL_ERRORS = { "no-answer": connecting["no-answer"], vault: connecting.vault };

/** The servers changed (added, refreshed or removed). */
export const ServersChanged = change<Record<string, never>>("servers-changed");

/** The MCP servers view's type, and a member's own view of it: each sees the servers for everyone
 * and their own. */
export const SERVERS_TYPE = key("servers");
export const serversView = (user: string) => `mcp-servers-${encodeURIComponent(user)}`;
