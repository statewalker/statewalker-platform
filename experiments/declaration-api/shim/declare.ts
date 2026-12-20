// PROTOTYPE (statewalker/statewalker-root#961): the declaration half of the ADR
// fragment-declaration-api, as a thin layer that compiles to today's core.kernel contributions.
//
//   command(Token, run, { title, menu })   point 1: handler, title, menu items and keys together
//   adapter(Token, (f) => impl)            point 2: the only gateway to the server part
//   f.server / f.asRuntime().server        point 3: the caller by default, the runtime explicit
//   defineServer(methods, { workflows })   point 4: Workflows only in the server part
//   workflow(({ payload, step, server }))  point 4: the shorter function form
//   viewType({ title, icon, on })          point 5: (title and icon; `on` from #497)
//   defineFragment({ ..., contributes })   flattens the declarations into kernel contributions
//
// Commands and views get `ctx.get(Token)`: one of this fragment's adapters bound to the caller
// (the command's, the connection's that ran an action; none in a view's `load`, which serves
// every connection), or another fragment's adapter from the workspace. They never see the server.

import {
  type AdapterToken,
  type AnyFragment,
  type CommandScope,
  type Contribution,
  type Fragment,
  type FragmentLink,
  defineFragment as kernelDefineFragment,
  viewType as kernelViewType,
  type MenuItem,
  provide,
  type Remote,
  type ServerMethods,
  type SettingValues,
  type Token,
  Views,
  WorkflowEntrypoint,
  type WorkflowEnv,
  type WorkflowEvent,
  type WorkflowStep,
  type Workspace,
} from "@statewalker/core.kernel";
import type { ViewType } from "@statewalker/core.kernel/views";
import { L10n } from "@statewalker/system.l10n/api";
import {
  type ChangeToken,
  type Command,
  CommandFailure,
  DeclaredError,
  isChangeEvent,
  type JsonSchema,
  validate,
} from "./contract.ts";

// ---- the server part ---------------------------------------------------------------------------

const WORKFLOWS = Symbol.for("statewalker.shim.workflows");

/** A Workflow class, or the shorter function form (`workflow(fn)`). */
// biome-ignore lint/suspicious/noExplicitAny: a Workflow's own params are checked where it is written
export type WorkflowClass = new (ctx: unknown, env: any) => WorkflowEntrypoint<any, any>;

/** The server part: its methods (run in its Durable Object) and its Workflows, by name (ADR
 * point 4). The runtime half never starts one: an adapter method asks a server method to. */
export function defineServer<S extends ServerMethods>(
  methods: S,
  o: { workflows?: Readonly<Record<string, WorkflowClass>> } = {},
): S {
  if (o.workflows) Object.defineProperty(methods, WORKFLOWS, { value: o.workflows });
  return methods;
}

/** The shorter form of a Workflow (ADR point 4): a function of its payload, its steps and its
 * server part's methods, typed (`server.greet(name)`, not `env.server("greet", name)`). */
export function workflow<P, S extends ServerMethods, R>(
  run: (o: {
    payload: Readonly<P>;
    step: WorkflowStep;
    server: Remote<S>;
    job: WorkflowEnv["job"];
    event: WorkflowEvent<P>;
  }) => Promise<R>,
): WorkflowClass {
  return class extends WorkflowEntrypoint<P> {
    async run(event: WorkflowEvent<P>, step: WorkflowStep) {
      const env = this.env;
      const server = new Proxy({} as Remote<S>, {
        get:
          (_, method) =>
          (...args: unknown[]) =>
            env.server(String(method), ...args),
      });
      return run({ payload: event.payload, step, server, job: env.job, event });
    }
  };
}

// ---- what commands, adapters and views get --------------------------------------------------

/** What a command, a view's `load` and a view's action get: the runtime's scope, and adapters. */
export interface Ctx extends CommandScope {
  /** An adapter: this fragment's own, bound to this call's caller (ADR point 3), or another
   * fragment's, from the workspace. */
  get<T>(token: AdapterToken<T>): T;
  /** This fragment's texts in the interface language (system.l10n). */
  t(key: string, english: string, params?: Record<string, unknown>): Promise<string>;
}

/** What an adapter's factory gets (ADR point 2): the server part as the caller, the runtime only
 * when asked. */
export interface AdapterLink<S, St extends SettingValues> {
  id: string;
  workspace: Workspace;
  /** The caller this adapter acts for: undefined when it acts as the runtime. */
  caller?: string;
  /** The server part, as the caller (ADR point 3). */
  server: Remote<S>;
  /** The server part's instance keyed `key`, as the caller. */
  instance(key: string): { server: Remote<S> };
  /** The same, acting as the runtime: an explicit choice. */
  asRuntime(): { server: Remote<S>; instance(key: string): { server: Remote<S> } };
  setting<K extends keyof St & string>(key: K): Promise<St[K]>;
  /** Announces a typed change: the open views that declare it reload. */
  publish<T>(token: ChangeToken<T>, payload: T): Promise<void>;
}

/** What `contributes` gets: no server (commands and views reach it through adapters). */
export interface DeclarationLink<St extends SettingValues> {
  id: string;
  setting<K extends keyof St & string>(handle: Workspace, key: K): Promise<St[K]>;
}

// ---- the declarations -------------------------------------------------------------------------

/** A menu item of a command: its title is the command's unless given. */
export type MenuOptions = Omit<MenuItem, "command" | "title"> & { title?: string };

interface CommandDeclaration {
  kind: "shim:command";
  token: Command<never, unknown, Record<string, unknown>>;
  title?: string;
  menu: MenuOptions[];
  run: (ctx: Ctx, args: unknown) => Promise<unknown>;
}

interface AdapterDeclaration {
  kind: "shim:adapter";
  token: AdapterToken<unknown>;
  // biome-ignore lint/suspicious/noExplicitAny: the factory's link is typed where it is written
  create: (f: AdapterLink<any, any>) => unknown;
}

interface ViewDeclaration {
  kind: "shim:view";
  view: ShimViewType;
}

export type Declaration = CommandDeclaration | AdapterDeclaration | ViewDeclaration | Contribution;

/** A command, its title and its menu items in one declaration (ADR point 1). */
export function command<A, R, E extends Record<string, unknown>>(
  token: Command<A, R, E>,
  run: (ctx: Ctx, args: A) => Promise<R>,
  o: { title?: string; menu?: MenuOptions | readonly MenuOptions[] } = {},
): CommandDeclaration {
  return {
    kind: "shim:command",
    token: token as never,
    ...(o.title ? { title: o.title } : {}),
    menu: o.menu ? ([] as MenuOptions[]).concat(o.menu as MenuOptions[]) : [],
    run: run as (ctx: Ctx, args: unknown) => Promise<unknown>,
  };
}

/** An adapter, declared once (ADR point 2): `create` gets the server part, as the caller. */
export function adapter<T, S = ServerMethods, St extends SettingValues = SettingValues>(
  token: AdapterToken<T>,
  create: (f: AdapterLink<S, St>) => T,
): AdapterDeclaration {
  return { kind: "shim:adapter", token: token as AdapterToken<unknown>, create };
}

/** A view type with its tab's title and icon (ADR point 5) and the changes that reload it. */
export type ShimViewType = Omit<ViewType, "load" | "actions"> & {
  /** Its tab's title, in English: translated as `views.<its type's local name>`. */
  title: string;
  icon?: string;
  /** The typed changes that reload its open objects (#497's `on`). */
  on?: readonly ChangeToken<unknown>[];
  load(object: Parameters<ViewType["load"]>[0], ctx: Ctx): Promise<void>;
  actions?: Readonly<
    Record<
      string,
      (
        context: Omit<Parameters<NonNullable<ViewType["actions"]>[string]>[0], "scope"> & {
          ctx: Ctx;
        },
      ) => Promise<void>
    >
  >;
};

export const viewType = (view: ShimViewType): ViewDeclaration => ({ kind: "shim:view", view });

// ---- the fragment -----------------------------------------------------------------------------

/** What the page needs of each view type for its tab (ADR point 5). Today's page reads it from a
 * client half; with the kernel change it would come from the runtime (findings, "point 5"). */
export const surfaces = new Map<string, { title: string; icon?: string }>();

/** The view types that reload on each change, by change id: one table for the catalog. */
const watching = new Map<string, Set<string>>();

/** Reloads the open views whose type declares `change`. */
async function reloadOn(workspace: Workspace, change: string): Promise<void> {
  const types = watching.get(change);
  if (!types?.size || !workspace.registry.has(Views.id)) return;
  const views = workspace.require(Views);
  for (const id of await views.list()) {
    const v = await views.get(id);
    if (v && types.has(v.type)) void views.reload(id).catch(() => {});
  }
}

export interface ShimFragment<S extends ServerMethods, St extends SettingValues>
  extends Omit<Fragment<S, St>, "contributes" | "bindings"> {
  contributes?: (f: DeclarationLink<St>) => (Declaration | readonly Declaration[])[];
}

const paramsOf = (params: Record<string, unknown> = {}) =>
  Object.fromEntries(
    Object.entries(params).map(([k, v]) => [k, typeof v === "string" ? v : JSON.stringify(v)]),
  );

/** A fragment in the declaration API, as today's kernel takes it. */
export function defineFragment<S extends ServerMethods, St extends SettingValues = SettingValues>(
  o: ShimFragment<S, St>,
): Fragment<S, St> {
  const workflows = (o.server as { [WORKFLOWS]?: Record<string, WorkflowClass> } | undefined)?.[
    WORKFLOWS
  ];
  const { contributes, ...rest } = o;
  return kernelDefineFragment<S, St>({
    ...rest,
    ...(workflows
      ? {
          bindings: {
            workflows: Object.entries(workflows).map(([name, c]) => ({ name, class: c as never })),
          },
        }
      : {}),
    // a server part's typed changes reach the views that declare them (ADR point 12, #497)
    start: (scope, kf) => {
      const stop = kf.on((e) => {
        if (isChangeEvent(e)) void reloadOn(scope.workspace, e.change);
      });
      const own = o.start?.(scope, kf);
      return () => {
        stop();
        own?.();
      };
    },
    contributes: (kf) => compile(o, kf, contributes?.({ id: o.id, setting: kf.setting }) ?? []),
  });
}

function compile<S extends ServerMethods, St extends SettingValues>(
  o: ShimFragment<S, St>,
  kf: FragmentLink<S, St>,
  declared: (Declaration | readonly Declaration[])[],
): Contribution[] {
  const items = declared.flat() as Declaration[];
  const factories = new Map<string, AdapterDeclaration["create"]>();
  for (const d of items) if (d.kind === "shim:adapter") factories.set(d.token.id, d.create);

  const texts = async (workspace: Workspace) =>
    workspace.registry.has(L10n.id)
      ? await workspace.require(L10n).translator(o.id)
      : (_key: string, english: string, params?: Record<string, string>) =>
          english.replace(/\{(\w+)\}/g, (m, k) => params?.[k] ?? m);

  const link = (workspace: Workspace, caller: string | undefined): AdapterLink<S, St> => {
    const runtime = {
      server: kf.server,
      instance: (key: string) => ({ server: kf.instance(key).server }),
    };
    return {
      id: o.id,
      workspace,
      ...(caller ? { caller } : {}),
      server: kf.for(caller).server,
      instance: (key) => ({ server: kf.instance(key).for(caller).server }),
      asRuntime: () => runtime,
      setting: (key) => kf.setting(workspace, key),
      publish: (token) => reloadOn(workspace, token.id),
    };
  };

  /** The context of a call for `caller` (none: the runtime's). */
  const ctxOf = (scope: CommandScope): Ctx => {
    const bound = new Map<string, unknown>();
    return {
      ...scope,
      get<T>(token: AdapterToken<T>): T {
        const create = factories.get(token.id);
        if (!create) return scope.workspace.require(token);
        if (!bound.has(token.id)) bound.set(token.id, create(link(scope.workspace, scope.caller)));
        return bound.get(token.id) as T;
      },
      async t(key, english, params) {
        return (await texts(scope.workspace))(key, english, paramsOf(params));
      },
    };
  };

  const out: Contribution[] = [];
  for (const d of items) {
    if (d.kind === "shim:adapter")
      // another fragment's `workspace.require(Token)`: the runtime's (findings, "point 3")
      out.push(
        provide(d.token, {
          level: "workspace",
          create: (workspace) => d.create(link(workspace, undefined)),
        }),
      );
    else if (d.kind === "shim:command") {
      const { token, title, run } = d;
      out.push({
        kind: "command",
        id: token.id,
        ...(title ? { title } : {}),
        ...(token.access ? { access: token.access } : {}),
        ...(token.expose ? { expose: token.expose } : {}),
        ...(token.input ? { input: token.input } : {}),
        ...(token.http ? { http: token.http } : {}),
        run: (scope, args) => runCommand(token, run, ctxOf(scope), args),
      });
      for (const m of d.menu)
        out.push({ kind: "menu", command: token.id, title: m.title ?? title ?? token.id, ...m });
    } else if (d.kind === "shim:view") {
      const { title, icon, on, load, actions, ...view } = d.view;
      surfaces.set(view.type, { title, ...(icon ? { icon } : {}) });
      for (const c of on ?? []) {
        const types = watching.get(c.id) ?? new Set<string>();
        types.add(view.type);
        watching.set(c.id, types);
      }
      const local = view.type.slice(view.type.indexOf("/") + 1);
      out.push(
        kernelViewType({
          ...view,
          data: [...new Set(["title", ...(view.data ?? [])])],
          async load(object, scope) {
            const ctx = ctxOf(scope);
            object.data.title = await ctx.t(`views.${local}`, title);
            await load(object, ctx);
          },
          ...(actions
            ? {
                actions: Object.fromEntries(
                  Object.entries(actions).map(([name, act]) => [
                    name,
                    ({ scope, ...rest }) => act({ ...rest, ctx: ctxOf(scope) }),
                  ]),
                ),
              }
            : {}),
        }),
      );
    } else out.push(d);
  }
  return out;
}

/** Runs a command as the ADR says the runtime does (points 9 and 10): its input checked fully, a
 * declared error turned into `{ code, message, data }` (`message` from `error.<code>`), its result
 * checked against `output`, anything else `internal`, its details only in the log. */
async function runCommand(
  token: Command<never, unknown, Record<string, unknown>>,
  run: CommandDeclaration["run"],
  ctx: Ctx,
  args: unknown,
): Promise<unknown> {
  const problems = token.input ? validate(token.input, args ?? {}) : [];
  if (problems.length)
    throw new CommandFailure({
      code: "invalid-input",
      // each problem said by its property's `description` when it has one ("Who to greet (1 to
      // 100 characters)"), else by the validator ("String is too long (101 > 100)")
      message: await ctx.t("error.invalid-input", "Invalid arguments: {problems}", {
        problems: problems
          .map((p) => {
            const name = p.at.split("/")[1] ?? "";
            const property = (token.input?.properties as Record<string, JsonSchema> | undefined)?.[
              name
            ];
            return `${name || "arguments"}: ${String(property?.description ?? p.message)}`;
          })
          .join("; "),
      }),
      data: { problems },
    });
  let result: unknown;
  try {
    result = await run(ctx, args);
  } catch (e) {
    if (e instanceof CommandFailure) throw e;
    const schema =
      e instanceof DeclaredError && e.command === token.id ? token.errors?.[e.code] : undefined;
    if (e instanceof DeclaredError && schema && !validate(schema, e.data).length)
      throw new CommandFailure({
        code: e.code,
        message: await ctx.t(
          `error.${e.code}`,
          String((schema as JsonSchema).description ?? e.code),
          e.data as Record<string, unknown>,
        ),
        data: e.data,
      });
    // an error the command does not declare (or wrong data for one): the caller learns nothing
    // of it; the runtime's log has it (ADR point 10)
    console.error(`[${token.id}] internal error:`, e);
    throw new CommandFailure({
      code: "internal",
      message: await ctx.t("error.internal", "Something went wrong"),
    });
  }
  if (token.output) {
    const wrong = validate(token.output, result);
    if (wrong.length) {
      console.error(`[${token.id}] its result does not fit its output:`, wrong);
      throw new CommandFailure({
        code: "internal",
        message: await ctx.t("error.internal", "Something went wrong"),
      });
    }
  }
  return result;
}

export type { AnyFragment, Token };
