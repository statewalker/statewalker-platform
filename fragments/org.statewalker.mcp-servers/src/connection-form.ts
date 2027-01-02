// The form of a connection, in two dialogs: what it is held to and what its answers leave out, then
// the tools that can be held to it. Asked again with what is wrong, until it is saved or dismissed.

import type { ArgsOf, Ctx, ResultOf } from "@statewalker/core.sdk";
import { type DialogInput, Workbench } from "@statewalker/system.workbench/api";
import { AS_POLICY, CHOICES, type Choice, SaveConnection } from "./api.js";
import { type KeptConnection, shown, takes, typedValue } from "./connections.js";
import type { KeptServer } from "./servers.js";

type Given = ArgsOf<typeof SaveConnection>;

/** `owner: acme` and `repo = shop`, a line each; the line that is neither. */
function pairsOf(text: string): { pairs: [string, string][] } | { wrong: string } {
  const pairs: [string, string][] = [];
  for (const said of text.split("\n").map((l) => l.trim())) {
    if (!said) continue;
    const [, name, value] = /^([^\s:=]+)\s*[:=]\s*(.+)$/.exec(said) ?? [];
    if (name === undefined || value === undefined) return { wrong: said };
    pairs.push([name, value]);
  }
  return { pairs };
}

const choiceOf = (said: Given["writes"]) => (said === undefined || said === AS_POLICY ? "" : said);

export async function askedConnection(
  ctx: Ctx,
  server: KeptServer,
  given: Given,
  known: KeptConnection | undefined,
): Promise<ResultOf<typeof SaveConnection>> {
  const { user, level } = ctx.runtime.principal({ caller: ctx.caller });
  const from = { ...known, ...given };
  const values = {
    name: from.name ?? "",
    fixed: Object.entries(from.fixed ?? {})
      .map(([name, value]) => `${name}: ${shown(value)}`)
      .join("\n"),
    hidden: (from.hidden ?? []).join(", "),
    reads: choiceOf(from.reads),
    writes: choiceOf(from.writes),
  };
  let restricted = from.restricted ?? false;
  let tools = known?.tools;
  const ask = ctx.get(Workbench).ask;
  const names: Record<Choice, string> = {
    allow: await ctx.t("choice.allow", "Allow"),
    review: await ctx.t("choice.review", "Review"),
    ask: await ctx.t("choice.ask", "Ask"),
    block: await ctx.t("choice.block", "Block"),
  };
  const options = async (of: readonly Choice[]) => [
    { value: "", label: await ctx.t("choice.policy", "As the agent policy says") },
    ...of.map((value) => ({ value, label: names[value] })),
  ];
  const cancel = { id: "cancel", label: await ctx.t("dialog.cancel", "Cancel") };
  const title = known
    ? await ctx.t("connect.change", "Change the connection {name}", { name: known.name })
    : await ctx.t("connect.title", "Connect agents to a part of {name}", { name: server.name });
  let problem: string | undefined;
  for (;;) {
    const inputs: DialogInput[] = [
      {
        name: "name",
        label: await ctx.t("add.name", "Name"),
        value: values.name,
        required: true,
        help: await ctx.t("connect.name.help", "What you will know it by, such as Issues of shop."),
      },
      {
        name: "fixed",
        label: await ctx.t("connect.fixed", "Only for"),
        type: "multiline",
        value: values.fixed,
        placeholder: "owner: acme\nrepo: shop",
        help: await ctx.t(
          "connect.fixed.help",
          "Arguments of its tools that are always sent so, one on a line. Agents can't choose them. These tools take: {names}",
          { names: argumentsOf(server).join(", ") },
        ),
      },
      {
        name: "hidden",
        label: await ctx.t("connect.hidden", "Hidden fields"),
        value: values.hidden,
        placeholder: "email, author.phone",
        help: await ctx.t(
          "connect.hidden.help",
          "Left out of every answer. An answer that is plain text, not data, is then not shown at all.",
        ),
      },
      {
        name: "restricted",
        label: await ctx.t("connect.restricted", "Restricted"),
        type: "checkbox",
        value: restricted,
        help: await ctx.t(
          "connect.restricted.help",
          "Once the assistant has read from it, everything it would send outside in that conversation asks you first.",
        ),
      },
      // what the policy is, the owner says
      ...(level === "admin"
        ? ([
            {
              name: "reads",
              label: await ctx.t("connect.reads", "Reading"),
              type: "select",
              value: values.reads,
              options: await options(CHOICES.filter((c) => c !== "review")),
            },
            {
              name: "writes",
              label: await ctx.t("connect.writes", "Changes"),
              type: "select",
              value: values.writes,
              options: await options(CHOICES),
            },
          ] satisfies DialogInput[])
        : []),
    ];
    const answer = await ask({
      answeredBy: user,
      title,
      message: await ctx.t(
        "connect.message",
        "Agents get the tools you choose next, and no longer the other tools of this server.",
      ),
      ...(problem ? { problem } : {}),
      inputs,
      choices: [
        { id: "ok", label: await ctx.t("connect.next", "Choose Tools…"), variant: "primary" },
        cancel,
      ],
    });
    if (answer.choice !== "ok") return { cancelled: true };
    for (const name of ["name", "fixed", "hidden", "reads", "writes"] as const)
      if (answer.values[name] !== undefined) values[name] = String(answer.values[name]).trim();
    if (answer.values.restricted !== undefined) restricted = answer.values.restricted === true;
    const read = pairsOf(values.fixed);
    if ("wrong" in read) {
      problem = await ctx.t("connect.wrong", "Write it as name: value. This is not: {line}", {
        line: read.wrong,
      });
      continue;
    }
    const fixed = Object.fromEntries(
      read.pairs.map(([name, value]) => [name, typedValue(server.tools, name, value)]),
    );
    const fit = server.tools.filter((t) => takes(t, Object.keys(fixed)));
    if (!fit.length) {
      problem = await ctx.t("connect.none", "No tool of this server takes all of these: {names}", {
        names: Object.keys(fixed).join(", "),
      });
      continue;
    }
    const picked = await ask({
      answeredBy: user,
      title,
      message: await ctx.t(
        "connect.tools",
        "Choose its tools. Those that can't be held to what you wrote are not here.",
      ),
      inputs: await Promise.all(
        fit.map(
          async (t, i): Promise<DialogInput> => ({
            name: `tool-${i}`,
            label: t.reads
              ? t.title
              : await ctx.t("connect.changes", "{tool} (makes changes)", { tool: t.title }),
            type: "checkbox",
            value: tools ? tools.includes(t.name) : t.reads,
          }),
        ),
      ),
      choices: [
        { id: "ok", label: await ctx.t("connect.do", "Connect"), variant: "primary" },
        { id: "back", label: await ctx.t("connect.back", "Back") },
        cancel,
      ],
    });
    if (picked.choice === "cancel") return { cancelled: true };
    tools = fit.filter((_, i) => picked.values[`tool-${i}`] === true).map((t) => t.name);
    problem = undefined;
    if (picked.choice !== "ok") continue;
    const chosen = <C extends Choice>(of: readonly C[], value: string) =>
      of.find((c) => c === value);
    const reads = chosen(["allow", "ask", "block"], values.reads);
    const writes = chosen(CHOICES, values.writes);
    const done = await save(ctx, {
      server: server.id,
      ...(known ? { id: known.id } : {}),
      ...(values.name ? { name: values.name } : {}),
      tools,
      fixed,
      hidden: values.hidden
        .split(",")
        .map((h) => h.trim())
        .filter((h) => h),
      reads: reads ?? AS_POLICY,
      writes: writes ?? AS_POLICY,
      restricted,
    });
    if ("value" in done) return done.value;
    problem = done.error.message;
  }
}

/** The names of arguments its tools take, those of most tools first. */
function argumentsOf(server: KeptServer): string[] {
  const count = new Map<string, number>();
  for (const { input } of server.tools)
    for (const name of Object.keys((input as { properties?: object }).properties ?? {}))
      count.set(name, (count.get(name) ?? 0) + 1);
  return [...count]
    .sort((a, b) => b[1] - a[1])
    .map(([name]) => name)
    .slice(0, 12);
}

const save = (ctx: Ctx, args: Given) => ctx.command(SaveConnection).settle(args);
