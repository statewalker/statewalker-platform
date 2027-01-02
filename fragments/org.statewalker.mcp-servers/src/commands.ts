// The MCP servers' commands: a server added (its key in the owner's vault, its tools read once),
// listed, refreshed, removed.

import {
  type CommandToken,
  type Ctx,
  command,
  type Failed,
  fail,
  isFailed,
  Vault,
  Views,
} from "@statewalker/core.sdk";
import { AuthError } from "@statewalker/core.sdk/access";
import { type DialogInput, Workbench } from "@statewalker/system.workbench/api";
import { confirmed, offerUndo } from "@statewalker/system.workbench/undo";
import {
  AddServer,
  AS_POLICY,
  ListServers,
  RefreshServer,
  RemoveConnection,
  RemoveServer,
  RestoreConnection,
  RestoreServer,
  SaveConnection,
  SERVERS_TYPE,
  type ServerInfo,
  ShowServers,
  serversView,
} from "./api.js";
import { askedConnection } from "./connection-form.js";
import { connectionsOf, type Offer, offersOf, takes } from "./connections.js";
import { type KeptServer, Servers } from "./servers.js";
import { commandId, keyOf, outsideOf, reasonOf, secretOf } from "./tools.js";

/** Headers a key can't be in: the connection's and the protocol's own. */
const TAKEN_HEADER =
  /^(host|connection|content-.*|accept.*|transfer-encoding|te|trailer|upgrade|keep-alive|expect|proxy-.*|sec-.*|mcp-.*|last-event-id)$/i;

const toolInfo = (server: KeptServer, { connection, tool }: Offer) => ({
  command: commandId(server, tool, connection),
  name: tool.name,
  title: tool.title,
  reads: tool.reads,
});

/** A server as people see it. What follows a `?` in an address may be a secret. */
export function infoOf(server: KeptServer): ServerInfo {
  const { origin, pathname, search } = new URL(server.address);
  return {
    id: server.id,
    name: server.name,
    address: `${origin}${pathname}${search ? "?…" : ""}`,
    everyone: server.user === undefined,
    key: server.keyed,
    tools: server.tools.map((tool) => {
      const { command, ...info } = toolInfo(server, { tool });
      return server.connections ? info : { command, ...info };
    }),
    ...(server.connections
      ? {
          connections: connectionsOf(server).map((c) => ({
            id: c.id,
            name: c.name,
            tools: offersOf(server, c).map((offer) => toolInfo(server, offer)),
            fixed: c.fixed,
            hidden: c.hidden,
            ...(c.reads && c.reads !== "review" ? { reads: c.reads } : {}),
            ...(c.writes ? { writes: c.writes } : {}),
            ...(c.restricted ? { restricted: true } : {}),
          })),
        }
      : {}),
    left: server.left,
  };
}

const principal = (ctx: Ctx) => ctx.runtime.principal({ caller: ctx.caller });
const listOf = async (ctx: Ctx) => ({ servers: (await ctx.get(Servers).list()).map(infoOf) });

type AddInput = Parameters<ReturnType<typeof adding>>[0];
const adding = (ctx: Ctx) => ctx.command(AddServer);

/** Asks for the server in a form, again with what is wrong until it is added or dismissed. */
async function asked(ctx: Ctx, given: AddInput) {
  const { user, level } = principal(ctx);
  const owner = level === "admin";
  let values: AddInput = { ...given };
  let problem: string | undefined;
  for (;;) {
    const inputs: DialogInput[] = [
      {
        name: "address",
        label: await ctx.t("add.address", "Address"),
        value: values.address ?? "",
        placeholder: "https://",
        required: true,
      },
      {
        name: "name",
        label: await ctx.t("add.name", "Name"),
        value: values.name ?? "",
        help: await ctx.t("add.name.help", "What to call it here. The address's host when empty."),
      },
      // only the owner has a vault here
      ...(owner
        ? ([
            {
              name: "key",
              label: await ctx.t("add.key", "Key"),
              type: "password",
              help: values.key
                ? await ctx.t("add.key.kept", "Leave it empty to use the key you gave before.")
                : await ctx.t(
                    "add.key.help",
                    "When the server asks for one. It is kept in your vault.",
                  ),
            },
            {
              name: "header",
              label: await ctx.t("add.header", "Header of the key"),
              value: values.header ?? "",
              placeholder: "Authorization",
              help: await ctx.t(
                "add.header.help",
                "Only when the server asks for the key in a header of its own.",
              ),
            },
            {
              name: "everyone",
              label: await ctx.t("add.everyone", "For everyone here"),
              type: "checkbox",
              value: values.everyone === true,
              help: await ctx.t(
                "add.everyone.help",
                "The agents of every member use its tools, with this key.",
              ),
            },
          ] satisfies DialogInput[])
        : []),
    ];
    const answer = await ctx.get(Workbench).ask({
      answeredBy: user,
      title: await ctx.t("add.title", "Add an MCP server"),
      message: await ctx.t(
        "add.message",
        "Its tools become tools of your agents. They get what an agent sends them, and what they answer is outside text: add only servers you trust.",
      ),
      ...(problem ? { problem } : {}),
      inputs,
      choices: [
        { id: "ok", label: await ctx.t("add.do", "Add"), variant: "primary" },
        { id: "cancel", label: await ctx.t("dialog.cancel", "Cancel") },
      ],
    });
    if (answer.choice !== "ok") return { cancelled: true };
    const text = (name: "address" | "name" | "key" | "header") =>
      String(answer.values[name] ?? "").trim();
    const key: string | undefined = text("key") || values.key;
    values = {
      address: text("address"),
      ...(text("name") ? { name: text("name") } : {}),
      ...(key ? { key } : {}),
      ...(text("header") ? { header: text("header") } : {}),
      everyone: owner && answer.values.everyone === true,
    };
    if (!values.address) {
      problem = await ctx.t("add.no-address", "Give the server's address.");
      continue;
    }
    const done = await adding(ctx).settle(values);
    if ("value" in done) return done.value;
    problem = done.error.message;
  }
}

/** Puts a server's key in the owner's vault. */
async function keep(ctx: Ctx, id: string, key: string) {
  try {
    await ctx.get(Vault).put(keyOf(id), key, { caller: ctx.caller });
  } catch (e) {
    if (e instanceof AuthError) return fail(AddServer, "owner-key", {});
    return fail(AddServer, "vault", { reason: reasonOf(e) });
  }
}

/** Takes a removed server's key out of the vault. One that can't be taken now (no page to open
 * the vault) is left there, under a name nothing reads again. */
const forget = (ctx: Ctx, id: string) =>
  ctx
    .get(Vault)
    .remove(keyOf(id), { caller: ctx.caller })
    .catch((e) =>
      console.error(`the key of a removed MCP server stays in the vault: ${reasonOf(e)}`),
    );

/** The tools of a server that changed are the agents' at once. */
const changed = (ctx: Ctx) => outsideOf(ctx.workspace)?.sync();

/** `answer`, or the command's declared error it is. */
function done<T, E extends object>(
  token: CommandToken<never, unknown, E> | CommandToken<unknown, unknown, E>,
  answer: T,
): Exclude<T, Failed> {
  if (isFailed(answer)) {
    const { code, data } = answer["~failed"];
    return fail(token, code as keyof E & string, data as E[keyof E & string]);
  }
  return answer as Exclude<T, Failed>;
}

export const commands = () => [
  command(AddServer, async (ctx, given) => {
    const { user, level } = principal(ctx);
    const { address, key, header } = given;
    if (!address?.trim()) return asked(ctx, given);
    const owner = level === "admin";
    const everyone = given.everyone ?? owner;
    if (everyone && !owner) return fail(AddServer, "owner-only", {});
    // said before the key goes anywhere
    if (key !== undefined && !owner) return fail(AddServer, "owner-key", {});
    if (header !== undefined && TAKEN_HEADER.test(header))
      return fail(AddServer, "header", { header });
    const sent = {
      ...(key === undefined ? {} : { key }),
      ...(key === undefined || header === undefined ? {} : { header }),
    };
    const name = given.name?.trim() || hostOf(address);
    const found = done(AddServer, await ctx.get(Servers).look({ name, address, ...sent }));
    const id = crypto.randomUUID().replaceAll("-", "");
    if (key !== undefined) await keep(ctx, id, key);
    const answer = await ctx.get(Servers).add({
      id,
      name,
      ...found,
      ...(everyone ? {} : { user }),
      keyed: key !== undefined,
      ...(sent.header === undefined ? {} : { header: sent.header }),
    });
    if (isFailed(answer) && key !== undefined) await forget(ctx, id);
    const server = done(AddServer, answer);
    await changed(ctx);
    return { server: infoOf(server) };
  }),
  command(ListServers, listOf),
  command(RefreshServer, async (ctx, { id }) => {
    const known = (await ctx.get(Servers).list()).find((x) => x.id === id);
    if (!known) return fail(RefreshServer, "not-found", { id });
    // the server part checks whose it is too; here before the key leaves the vault
    if (known.user === undefined && principal(ctx).level !== "admin")
      return fail(RefreshServer, "owner-only", {});
    const key = await secretOf(ctx, known).catch((e) =>
      fail(RefreshServer, "vault", { reason: reasonOf(e) }),
    );
    const server = done(RefreshServer, await ctx.get(Servers).refresh(id, key));
    await changed(ctx);
    return { server: infoOf(server) };
  }),
  command(RemoveServer, async (ctx, { id, confirm = true }) => {
    const servers = ctx.get(Servers);
    const known = (await servers.list()).find((x) => x.id === id);
    // whose it is, the server part checks before it goes: here before a question that helps nobody
    const mine = known && (known.user !== undefined || principal(ctx).level === "admin");
    if (
      confirm &&
      mine &&
      !(await confirmed(ctx, {
        title: await ctx.t("remove.title", "Remove the server {name}?", { name: known.name }),
        ...(known.keyed
          ? {
              message: await ctx.t(
                "remove.message",
                "Its key leaves the vault and nobody is shown it again: this cannot be undone.",
              ),
            }
          : { undo: true }),
        yes: await ctx.t("remove.yes", "Remove Server"),
      }))
    )
      return listOf(ctx);
    const server = done(RemoveServer, await servers.remove(id));
    await changed(ctx);
    if (server.keyed) await forget(ctx, id);
    else
      await offerUndo(
        ctx,
        await ctx.t("removed", "MCP server removed: {name}", { name: server.name }),
        RestoreServer,
        { id },
      );
    return listOf(ctx);
  }),
  command(RestoreServer, async (ctx, { id }) => {
    done(RestoreServer, await ctx.get(Servers).restore(id));
    await changed(ctx);
    return listOf(ctx);
  }),
  command(SaveConnection, async (ctx, given) => {
    const { server: id, tools } = given;
    const server = (await ctx.get(Servers).list()).find((x) => x.id === id);
    if (!server) return fail(SaveConnection, "not-found", { id });
    const owner = principal(ctx).level === "admin";
    if (server.user === undefined && !owner) return fail(SaveConnection, "owner-only", {});
    const known = connectionsOf(server).find((c) => c.id === given.id);
    if (given.id !== undefined && !known)
      return fail(SaveConnection, "no-connection", { id: given.id });
    if (!tools) return askedConnection(ctx, server, given, known);
    const says = (choice: string | undefined) => choice !== undefined && choice !== AS_POLICY;
    if ((says(given.reads) || says(given.writes)) && !owner)
      return fail(SaveConnection, "owner-choice", {});
    const chosen = server.tools.filter((t) => tools.includes(t.name));
    if (!chosen.length) return fail(SaveConnection, "no-tools", {});
    // what is not said of one that is there stays: nothing it is held to goes unnoticed
    const fixed = given.fixed ?? known?.fixed ?? {};
    const hidden = given.hidden ?? known?.hidden ?? [];
    const { reads = known?.reads, writes = known?.writes } = given;
    const names = Object.keys(fixed);
    const loose = chosen.filter((t) => !takes(t, names));
    if (loose.length)
      return fail(SaveConnection, "not-held", {
        tools: loose.map((t) => t.title).join(", "),
        names: names.join(", "),
      });
    // left unsaid, it stays as it was
    const restricted = given.restricted ?? known?.restricted;
    const connection = {
      id: known?.id ?? crypto.randomUUID().replaceAll("-", ""),
      name: given.name?.trim() || known?.name || server.name,
      tools: chosen.map((t) => t.name),
      fixed,
      hidden: [...new Set(hidden.map((h) => h.trim()).filter((h) => h))],
      ...(reads && reads !== AS_POLICY ? { reads } : {}),
      ...(writes && writes !== AS_POLICY ? { writes } : {}),
      ...(restricted ? { restricted } : {}),
    };
    const answer = await ctx.get(Servers).connect(id, connection, !!known);
    const saved = done(SaveConnection, answer);
    await changed(ctx);
    return { server: infoOf(saved) };
  }),
  command(RemoveConnection, async (ctx, { server: id, id: connection, confirm = true }) => {
    const servers = ctx.get(Servers);
    const known = (await servers.list()).find((x) => x.id === id);
    const gone = known && connectionsOf(known).find((c) => c.id === connection);
    const mine = known && (known.user !== undefined || principal(ctx).level === "admin");
    if (
      confirm &&
      mine &&
      gone &&
      !(await confirmed(ctx, {
        title: await ctx.t("disconnect.title", "Remove the connection {name}?", {
          name: gone.name,
        }),
        message: await ctx.t("disconnect.message", "Agents no longer have its tools."),
        undo: true,
        yes: await ctx.t("disconnect.yes", "Remove Connection"),
      }))
    )
      return { server: infoOf(known) };
    const server = done(RemoveConnection, await servers.disconnect(id, connection));
    await changed(ctx);
    await offerUndo(
      ctx,
      await ctx.t("disconnected", "Connection removed: {name}", { name: gone?.name ?? "" }),
      RestoreConnection,
      { server: id, id: connection },
    );
    return { server: infoOf(server) };
  }),
  command(RestoreConnection, async (ctx, { server: id, id: connection }) => {
    const server = done(RestoreConnection, await ctx.get(Servers).reconnect(id, connection));
    await changed(ctx);
    return { server: infoOf(server) };
  }),
  command(
    ShowServers,
    async (ctx) => {
      const { user } = principal(ctx);
      const surfaceId = await ctx
        .get(Views)
        .open({ id: serversView(user), type: SERVERS_TYPE, params: { user } });
      return { surfaceId };
    },
    { menu: { menu: "settings", icon: "plug" } },
  ),
];

const hostOf = (address: string) => {
  try {
    return new URL(address.trim()).hostname.slice(0, 60);
  } catch {
    return address.trim().slice(0, 60);
  }
};
