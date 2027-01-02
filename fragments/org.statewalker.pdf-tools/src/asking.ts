// What commands that make files of others share with the person who started them: the files they
// chose, a dialog that asks again, and the notices while they wait. A library entry
// (`@statewalker/fragment.pdf-tools/tools`).

import {
  type ArgsOf,
  type CommandToken,
  type Ctx,
  fail,
  type ResultOf,
  shownPath,
} from "@statewalker/core.sdk";
import { FileSelection, OpenResource } from "@statewalker/system.files/api";
import { type DialogInput, type DialogSpec, Workbench } from "@statewalker/system.workbench/api";
import { type Chosen, known, Refusing } from "./lend.js";

// biome-ignore lint/suspicious/noExplicitAny: a token of any contract
type AnyToken = CommandToken<any, any, any>;

/** `its`, what it runs into answered as `token`'s declared errors. */
export const answering =
  <K extends AnyToken>(token: K, its: (ctx: Ctx, input: ArgsOf<K>) => Promise<ResultOf<K>>) =>
  async (ctx: Ctx, input: ArgsOf<K>): Promise<ResultOf<K>> => {
    try {
      return await its(ctx, input);
    } catch (e) {
      const why = known(e);
      if (why && token.errors && why.code in token.errors)
        return fail(token as never, why.code as never, why.data as never);
      throw e;
    }
  };

export const cancelled = { cancelled: true };

/** The files of a kind that the person chose in the explorer. */
export async function selectedOf(ctx: Ctx, kind: RegExp, none = "no-selection"): Promise<string[]> {
  const uris = (await ctx.workspace.getFor(FileSelection, ctx.caller)?.selection()) ?? [];
  const its = uris.filter((uri) => kind.test(uri));
  if (!its.length) throw new Refusing(none);
  return its;
}

/** The calls a person answered a dialog of: they wait for what comes of it, whether the page named
 * itself (a menu of the page's own) or not (a viewer's, which runs the command alone). */
const answered = new WeakSet<Ctx>();

const userOf = (ctx: Ctx) =>
  ctx.caller ? ctx.runtime.principal({ caller: ctx.caller }).user : undefined;

/** Asks until `take` is content with the answer: what it throws is said over the form. Undefined when
 * the person gave up. */
export async function asking<T>(
  ctx: Ctx,
  token: AnyToken,
  spec: { title: string; message: string; ok: string; inputs: DialogInput[] },
  take: (values: Record<string, string>) => Promise<T>,
): Promise<T | undefined> {
  const user = userOf(ctx);
  let { inputs } = spec;
  let problem: string | undefined;
  for (;;) {
    const dialog: DialogSpec = {
      ...(user ? { answeredBy: user } : {}),
      title: spec.title,
      message: spec.message,
      ...(problem ? { problem } : {}),
      inputs,
      choices: [
        { id: "ok", label: spec.ok, variant: "primary" },
        { id: "cancel", label: await ctx.t("cancel", "Cancel") },
      ],
    };
    const { choice, values } = await ctx
      .get(Workbench)
      .ask(dialog)
      .catch((e) => {
        if (e instanceof Error && e.message.startsWith("unavailable"))
          throw new Refusing("unavailable", { title: spec.title });
        throw e;
      });
    if (choice !== "ok") return undefined;
    answered.add(ctx);
    const secret = new Set(inputs.flatMap((i) => (i.type === "password" ? [i.name] : [])));
    const given = Object.fromEntries(
      Object.entries(values).map(([k, v]) => [k, secret.has(k) ? String(v) : String(v).trim()]),
    );
    try {
      return await take(given);
    } catch (e) {
      const why = known(e);
      if (!why) throw e;
      const said = (token.errors as Record<string, { description?: string }> | undefined)?.[
        why.code
      ]?.description;
      problem = await ctx.t(`error.${why.code}`, said ?? why.code, why.data);
      // a password is typed again: it is never sent back to a page
      inputs = inputs.map((input) =>
        secret.has(input.name) ? input : { ...input, value: values[input.name] ?? "" },
      );
    }
  }
}

/** What a person is told of what was made; `warning`: it is not all that they asked for. */
export interface Done {
  text: string;
  open: string;
  level?: "warning";
}

/** Runs `work`, the person who waits told of it and of what came out. */
export async function telling<T>(
  ctx: Ctx,
  working: { key: string; text: string },
  work: () => Promise<T>,
  done: (made: T) => Promise<Done>,
): Promise<T> {
  if (!ctx.page && !answered.has(ctx)) return work();
  const bench = ctx.get(Workbench);
  const user = userOf(ctx);
  const key = `${working.key}/${crypto.randomUUID()}`;
  const to = user ? { user } : {};
  bench.notify("info", working.text, { key, ...to });
  let made: T;
  try {
    made = await work();
  } finally {
    bench.withdraw(key, user);
  }
  const { text, open, level = "success" } = await done(made);
  bench.notify(level, text, {
    ...to,
    actions: [
      { label: await ctx.t("open", "Open"), command: OpenResource.id, args: { uri: open } },
    ],
  });
  return made;
}

/** The names of several files in a list, each told from the others. */
export function labelsOf(files: readonly Chosen[]): string[] {
  const often = new Map<string, number>();
  for (const { name } of files) often.set(name, (often.get(name) ?? 0) + 1);
  return files.map(({ name, uri }) => ((often.get(name) ?? 0) > 1 ? shownPath(uri) : name));
}

/** The files a person left in the list, one a line, in its order. */
export const listed = (lines: string | undefined, labels: string[], files: readonly Chosen[]) =>
  (lines ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const pdf = files[labels.indexOf(line)];
      if (!pdf) throw new Refusing("not-found", { uri: line });
      return pdf;
    });
