// The outside tools as commands of the workspace: each kept tool of each server is one, while the
// application runs. They are added when the runtime has its workspace, and brought up to date when
// a server is added, refreshed or removed. A member's own server's are theirs alone
// (`Command.only`): listed for them, and refused to anyone else who names one.

import {
  type Command,
  CommandFailure,
  type Ctx,
  isFailed,
  Vault,
  vaultRef,
  type Workspace,
} from "@statewalker/core.sdk";
import { AuthError, agentOf, mayConnect } from "@statewalker/core.sdk/access";
import { OUTSIDE, type OutsideConnection } from "@statewalker/fragment.assistant/api";
import { AnswerSchema, CATEGORY, type Choice, ID, TOOL_ERRORS } from "./api.js";
import { connectionsOf, type Offer, offered, shown } from "./connections.js";
import { type KeptServer, Servers } from "./servers.js";
import type { OutsideTool } from "./tool-schema.js";

/** Where a server's key is in the owner's vault. */
export const keyOf = (id: string) => `${ID}/${id}.key`;

/** Two hyphens, which neither part holds: no two servers' tools make one id. */
export const commandId = (server: KeptServer, tool: OutsideTool, by?: { slug: string }) =>
  `${ID}/${(by ?? server).slug}--${tool.key}`;

/** A server's key, for one call. Throws the vault's reason (locked: no page to open it). */
export const secretOf = async (ctx: Ctx, server: KeptServer): Promise<{ key?: string }> =>
  server.keyed ? { key: await ctx.get(Vault).fill(vaultRef(keyOf(server.id))) } : {};

export const reasonOf = (e: unknown) => String((e as Error)?.message ?? e);

/** What a conversation is given to have them: a connection, or a whole server. Never used again, so
 * that what was given of one is no other's that comes to have its name. */
const wayOf = (server: KeptServer, connection?: { slug: string }) =>
  connection?.slug ?? `${server.slug}-${server.id.slice(0, 6)}`;

/** The command of a tool, a server's or a connection's. `ctx`: the runtime's own; whose call it is is
 * checked here. */
function commandOf(ctx: Ctx, server: KeptServer, { connection, tool }: Offer): Command {
  const id = commandId(server, tool, connection);
  const way = wayOf(server, connection);
  const no = (code: keyof typeof TOOL_ERRORS, reason: string): never => {
    throw new CommandFailure(id, { code, message: reason, data: { reason } });
  };
  return {
    id,
    source: ID,
    title: `${tool.title} (${connection ? `${server.name}, ${connection.name}` : server.name})`,
    description: tool.description,
    categories: [CATEGORY],
    tags: [`${OUTSIDE}.${way}`],
    access: tool.reads ? "read" : "write",
    expose: ["agent"],
    ...(server.user === undefined ? {} : { only: server.user }),
    input: tool.input,
    output: AnswerSchema,
    errors: TOOL_ERRORS,
    async run(args, caller) {
      const { user, agent = "" } = caller ? ctx.runtime.principal({ caller }) : {};
      // an agent held to chosen files answers from them alone, and sends nothing of them away
      if ((server.user !== undefined && user !== server.user) || agentOf(agent).within.length)
        throw new AuthError(404, `No command "${id}"`);
      // one that its conversation was not given, whatever ran it: another command's call, a job's
      if (!mayConnect(agent, way))
        throw new AuthError(403, `This conversation was not given the connection ${way}`);
      const key = await secretOf(ctx, server).catch((e) => no("vault", reasonOf(e)));
      const answer = await ctx.get(Servers).call(
        {
          id: server.id,
          ...(connection ? { connection: connection.id } : {}),
          tool: tool.key,
          args: (args ?? {}) as Record<string, unknown>,
        },
        key,
      );
      if (!isFailed(answer)) return answer;
      const { code, data } = answer["~failed"];
      return code === "hidden"
        ? no("hidden", TOOL_ERRORS.hidden.description ?? code)
        : no("no-answer", data.reason);
    },
  };
}

/** What a conversation can be given of a server: its connections, or all of it while it has none. */
export const waysOf = (server: KeptServer): OutsideConnection[] =>
  server.connections === undefined
    ? [{ id: wayOf(server), title: server.name, about: new URL(server.address).host }]
    : connectionsOf(server).map(({ slug, name, fixed, restricted }) => ({
        id: slug,
        title: name,
        about: [server.name, ...Object.entries(fixed).map(([k, v]) => `${k} ${shown(v)}`)].join(
          ", ",
        ),
        ...(restricted ? { restricted } : {}),
      }));

/** The outside commands of one workspace. */
interface Outside {
  /** Brings them up to date with the servers. */
  sync(): Promise<void>;
  /** What a connection says of the command of its tool. */
  choiceOf(id: string): Choice | undefined;
  /** Ends once they are there; tries again when the last time failed. */
  ready(): Promise<void>;
}
const outside = new WeakMap<Workspace, Outside>();

/** The workspace's outside commands, once its runtime has started (`addTools`). */
export const outsideOf = (workspace: Workspace) => outside.get(workspace);

/** Adds the outside commands to the workspace of `ctx`, the runtime's own context. */
export function addTools(ctx: Ctx): void {
  const { registry } = ctx.workspace;
  const held = new Map<string, { as: string; remove: () => void }>();
  let choices = new Map<string, Choice>();
  const put = async () => {
    const servers = await ctx.get(Servers).list();
    const now = new Map(
      servers.flatMap((server) =>
        offered(server).map((offer) => [
          commandId(server, offer.tool, offer.connection),
          // a change of its server's or its connection's makes it anew, another connection's does not
          {
            as: JSON.stringify([{ ...server, tools: [], connections: [] }, offer]),
            server,
            offer,
          },
        ]),
      ),
    );
    choices = new Map(
      [...now].flatMap(
        ([
          id,
          {
            offer: { connection, tool },
          },
        ]) => {
          const choice = tool.reads ? connection?.reads : connection?.writes;
          return choice ? [[id, choice]] : [];
        },
      ),
    );
    for (const [id, { as, remove }] of held)
      if (now.get(id)?.as !== as) {
        remove();
        held.delete(id);
      }
    for (const [id, { as, server, offer }] of now)
      if (!held.has(id) && !registry.command(id))
        held.set(id, { as, remove: registry.addCommand(commandOf(ctx, server, offer)) });
  };
  let last: Promise<void> | undefined;
  const sync = () => {
    const next = (last ?? Promise.resolve()).catch(() => {}).then(put);
    last = next;
    return next;
  };
  outside.set(ctx.workspace, {
    sync,
    choiceOf: (id) => choices.get(id),
    ready: () => (last ?? sync()).catch(sync),
  });
  sync().catch((e) => console.error(`${ID}: the tools were not added:`, e));
}
