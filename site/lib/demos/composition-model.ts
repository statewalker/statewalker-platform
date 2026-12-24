// Composition, the model: the template application in an app runtime on CellB in this tab, with
// two more fragments in its catalog that it does not start with (tally and todos). `install` and
// `remove` are the app runtime's own methods: the runtime re-assembles its registry from the
// fragments it now has, and the view hub drops the views of fragments that left. `state` reads
// back what the runtime says it runs, the commands it answers, and the views each fragment opens.
import { newCatalog, withServer } from "@statewalker/core.sdk";
import helloRuntime from "@statewalker/fragment.hello";
import { ShowHello } from "@statewalker/fragment.hello/api";
import helloPackage from "@statewalker/fragment.hello/package.json" with { type: "json" };
import { server as helloServer } from "@statewalker/fragment.hello/server";
import tallyRuntime from "@statewalker/fragment.tally";
import { ShowTally } from "@statewalker/fragment.tally/api";
import tallyPackage from "@statewalker/fragment.tally/package.json" with { type: "json" };
import { server as tallyServer } from "@statewalker/fragment.tally/server";
import todosRuntime from "@statewalker/fragment.todos";
import { ShowTodos } from "@statewalker/fragment.todos/api";
import todosPackage from "@statewalker/fragment.todos/package.json" with { type: "json" };
import { server as todosServer } from "@statewalker/fragment.todos/server";
import helpRuntime from "@statewalker/system.help";
import helpTexts from "@statewalker/system.help/l10n";
import helpPackage from "@statewalker/system.help/package.json" with { type: "json" };
import { server as helpServer } from "@statewalker/system.help/server";
import jobs from "@statewalker/system.jobs";
import jobsTexts from "@statewalker/system.jobs/l10n";
import l10n from "@statewalker/system.l10n";
import l10nTexts from "@statewalker/system.l10n/l10n";
import members from "@statewalker/system.members";
import membersTexts from "@statewalker/system.members/l10n";
import workbench from "@statewalker/system.workbench";
import workbenchTexts from "@statewalker/system.workbench/l10n";
import { templateApp } from "../../../apps/template/application.ts";
import { startTabHost } from "../tab-host.ts";

// each fragment's halves are built apart: its runtime half, its server part, its
// version
const hello = withServer(helloRuntime, helloServer, { version: helloPackage.version });
const help = withServer(helpRuntime, helpServer, { version: helpPackage.version });
const tally = withServer(tallyRuntime, tallyServer, { version: tallyPackage.version });
const todos = withServer(todosRuntime, todosServer, { version: todosPackage.version });

/** The fragments the reader may add: in the catalog, not in the application. */
export const OPTIONAL = [
  { id: tally.id, title: "Tally", what: "a count with +1 and Reset" },
  { id: todos.id, title: "Todos", what: "a to-do list, also for agents" },
];

/** The command that opens each fragment's view. */
const SHOW: Record<string, string> = {
  [hello.id]: ShowHello.id,
  [tally.id]: ShowTally.id,
  [todos.id]: ShowTodos.id,
};

export interface CompositionState {
  /** The fragments the runtime runs, as it says (`describe`). */
  installed: string[];
  /** The commands it answers, with the fragment each comes from. */
  commands: { id: string; source: string; title?: string }[];
  /** The view each installed fragment opens. */
  views: { fragment: string; surfaceId: string }[];
}

export async function startComposition() {
  const catalog = newCatalog(
    [templateApp],
    [
      ...[l10n, workbench, help, jobs, members, hello, tally, todos],
      ...[l10nTexts, workbenchTexts, helpTexts, jobsTexts, membersTexts],
    ],
  );
  const host = await startTabHost({ catalog });
  const runtime = "alice/template";
  await host.api("runtime", runtime, "create", {
    id: runtime,
    owner: "alice",
    application: templateApp.id,
  });
  const call = (method: string, ...args: unknown[]) =>
    host.api("runtime", runtime, method, ...args);

  const state = async (): Promise<CompositionState> => {
    const { fragments } = (await call("describe")) as { fragments: string[] };
    const commands = (await call("commands")) as CompositionState["commands"];
    const views: CompositionState["views"] = [];
    for (const fragment of fragments) {
      const show = SHOW[fragment];
      if (!show) continue;
      const { surfaceId } = (await call("run", show, {})) as { surfaceId: string };
      views.push({ fragment, surfaceId });
    }
    return { installed: fragments, commands, views };
  };

  return {
    host,
    runtime,
    state,
    /** Adds a fragment of the catalog to the running application. */
    async install(id: string) {
      await call("install", id);
      return state();
    },
    /** Takes a fragment out of the running application. */
    async remove(id: string) {
      await call("remove", id);
      return state();
    },
  };
}

export type Composition = Awaited<ReturnType<typeof startComposition>>;
