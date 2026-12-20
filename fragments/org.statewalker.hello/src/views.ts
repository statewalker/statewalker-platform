// The Hello view: one object per runtime, every connection sees it. A name typed in its field
// (a field subscribers write) and Greet run the `greet` command; it shows the greeting and the
// count, which the server half keeps. Greet later starts the greeting as a job of the member's
// (statewalker/statewalker-root#880), which the Jobs views show.

import { viewType } from "@statewalker/core.kernel";
import { act, bind, column, field, row, text } from "@statewalker/core.kernel/a2ui";
import { Greet, Greeter, GreetingsChanged, GreetLater, HELLO_TYPE } from "./api.js";
import { textsOf } from "./commands.js";

/** How long the view's Greet later waits, in seconds. */
const LATER = 10;

export const views = () => [
  viewType({
    type: HELLO_TYPE,
    fields: ["name"],
    data: ["title", "labels", "message", "count"],
    // the greetings changed, wherever from (a command, an agent, a Workflow): read them again.
    // Declared, not subscribed: nothing to undo when the view closes or the runtime sleeps.
    on: [GreetingsChanged.when()],
    async load(object, { workspace }) {
      const t = await textsOf(workspace);
      const { count } = await workspace.require(Greeter).greetings();
      object.data.title = t("view.title", "Hello");
      object.data.labels = {
        name: t("view.name", "Your name"),
        greet: t("view.greet", "Greet"),
        later: t("view.later", "Greet later"),
      };
      object.data.count = t("view.count", "Greetings so far: {count}", { count: String(count) });
      object.data.message ??= "";
      object.fields.name ??= "";
    },
    components: () => [
      column("root", ["title", "form", "message", "count"]),
      text("title", bind("/title"), "h4"),
      row("form", ["name", "greet", "later"]),
      field("name", bind("/labels/name"), bind("/name")),
      ...act("greet", bind("/labels/greet"), "greet", {}, "primary"),
      ...act("later", bind("/labels/later"), "greetLater"),
      text("message", bind("/message")),
      text("count", bind("/count"), "caption"),
    ],
    actions: {
      /** Greets the name in the field; a refused name shows why. */
      async greet({ object, scope }) {
        try {
          const { message } = await scope.runtime.run(Greet, { name: String(object.fields.name) });
          object.data.message = message;
        } catch (e) {
          object.data.message = String((e as Error).message ?? e);
        }
      },
      /** Greets the name in the field in 10 seconds, as a job of the member's (system.jobs shows
       * it); a refused name shows why. */
      async greetLater({ object, scope }) {
        const t = await textsOf(scope.workspace);
        const name = String(object.fields.name).trim();
        try {
          await scope.runtime.run(GreetLater, { name, seconds: LATER });
          object.data.message = t(
            "view.later.started",
            "Greeting {name} in {seconds} seconds: see Jobs",
            {
              name,
              seconds: String(LATER),
            },
          );
        } catch (e) {
          object.data.message = String((e as Error).message ?? e);
        }
      },
    },
  }),
];
