// The hello commands: for the view's button, the menu, agents (MCP) and the JSON API alike.

import { command, menu, Views, type Workspace } from "@statewalker/core.kernel";
import { L10n } from "@statewalker/system.l10n/api";
import {
  CountGreetings,
  Greet,
  GreetingJob,
  GreetLater,
  HELLO_TYPE,
  HELLO_VIEW,
  ID,
  MAX_NAME,
  MAX_WAIT,
  ShowHello,
} from "./api.js";
import type { Link } from "./server.js";

export const textsOf = (workspace: Workspace) => workspace.require(L10n).translator(ID);

export const commands = (f: Link) => [
  command(
    Greet,
    async (scope, { name }) => {
      const t = await textsOf(scope.workspace);
      const who = String(name ?? "").trim();
      if (!who || who.length > MAX_NAME)
        throw new Error(
          t("error.name", "A name of 1 to {max} characters", { max: String(MAX_NAME) }),
        );
      const count = await f.server.greet(who);
      const greeting = String((await f.setting(scope.workspace, "greeting")) ?? "Hello");
      // the view, if open, shows the new count
      const views = scope.workspace.require(Views);
      if ((await views.list()).includes(HELLO_VIEW)) void views.reload(HELLO_VIEW).catch(() => {});
      return { message: `${greeting}, ${who}!`, count };
    },
    "Greet",
  ),
  command(CountGreetings, async () => f.server.greetings(), "Greetings"),
  // a greeting later, as a job: its Workflow (workflow.ts) greets once after the wait
  command(
    GreetLater,
    async (scope, { name, seconds }) => {
      const t = await textsOf(scope.workspace);
      const who = String(name ?? "").trim();
      if (!who || who.length > MAX_NAME)
        throw new Error(
          t("error.name", "A name of 1 to {max} characters", { max: String(MAX_NAME) }),
        );
      const wait = Number(seconds);
      if (!Number.isInteger(wait) || wait < 1 || wait > MAX_WAIT)
        throw new Error(t("error.wait", "A wait of 1 to {max} seconds", { max: String(MAX_WAIT) }));
      const greeting = String((await f.setting(scope.workspace, "greeting")) ?? "Hello");
      // a job of the caller's: theirs to follow and cancel (system.jobs)
      const title = t("job.title", "Greet {name}", { name: who });
      return {
        job: await f
          .for(scope.caller)
          .server.greetLater(title, { name: who, seconds: wait, greeting }),
      };
    },
    "Greet later",
  ),
  command(
    GreetingJob,
    async (_scope, { job }) => f.server.greetingJob(String(job)),
    "Greeting job",
  ),
  command(
    ShowHello,
    async (scope) => ({
      surfaceId: await scope.workspace.require(Views).open({ id: HELLO_VIEW, type: HELLO_TYPE }),
    }),
    "Hello",
  ),
];

export const menus = () => [
  menu(ShowHello, { menu: "view", title: "Hello", group: "5", icon: "info" }),
];
