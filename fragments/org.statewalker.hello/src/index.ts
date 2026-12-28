// The hello fragment's runtime half, in the fragment declaration API: one adapter, the only gateway
// to the server part, forwarding to it as each call's caller; one declaration per command (its
// handler, its title and its menu item); one view, its tab's title and icon with it (so no client
// half: the hub sends them with its surface), reloaded by the typed change the server part
// announces; a setting. Its contributions are data (an array), read without running anything. It
// never imports the server part (src/server.ts, the `./server` entry): the host pairs the two
// halves. Its texts in English here, other languages in sidecars (`org.statewalker.hello.l10n`, as
// the notes fragment has).

import {
  adapter,
  command,
  defineFragment,
  forward,
  setting,
  settingsGroup,
  Views,
  via,
  viewType,
} from "@statewalker/core.sdk";
import { act, bind, column, field, row, slot, text } from "@statewalker/core.sdk/a2ui";
import { OpenJob } from "@statewalker/system.jobs/api";
import { L10n } from "@statewalker/system.l10n/api";
import {
  CountGreetings,
  Greet,
  Greeter,
  GreetingJob,
  GreetingsChanged,
  GreetLater,
  Hello,
  ID,
  ShowHello,
} from "./api.js";

/** How long the view's Greet later waits, in seconds. */
const LATER = 10;

export default defineFragment({
  id: ID,
  title: "Hello",
  settings: { greeting: "Hello" },
  requires: [L10n, Views],
  contributes: [
    // the greetings, as the caller: a greeting later is the caller's job
    adapter(Greeter, forward("greetings", "greet", "greetLater", "greetingJob")),

    command(Greet, async (ctx, { name }) => {
      const who = name.trim();
      const count = await ctx.get(Greeter).greet(who);
      return { message: `${await ctx.setting("greeting")}, ${who}!`, count };
    }),
    // pure forwards: no handler; still run here, through the adapter, as the caller
    command(CountGreetings, via(Greeter, "greetings")),
    command(GreetLater, async (ctx, { name, seconds }) => {
      const who = name.trim();
      const greeting = await ctx.setting<string>("greeting");
      const title = await ctx.t("job.title", "Greet {name}", { name: who });
      // a job of the caller's: theirs to follow and cancel (system.jobs)
      return { job: await ctx.get(Greeter).greetLater(title, { name: who, seconds, greeting }) };
    }),
    command(GreetingJob, via(Greeter, "greetingJob"), { args: ({ job }) => [job] }),
    command(ShowHello, async (ctx) => ({ surfaceId: await ctx.get(Views).open(Hello) }), {
      menu: { menu: "view", group: "development", order: 4, icon: "info" },
    }),

    // the Hello view: one object per runtime, every connection sees it. A name typed in its field
    // (a field subscribers write) and Greet run the `greet` command; it shows the greeting and the
    // count, and reloads when the greetings change, whoever greets
    viewType({
      type: Hello.type,
      title: "Hello",
      icon: "info",
      on: [GreetingsChanged],
      // the job of a greeting later, shown under the form by the jobs' own view
      slots: { job: {} },
      fields: ["name"],
      data: ["labels", "message", "count"],
      async load(object, ctx) {
        const { count } = await ctx.get(Greeter).greetings();
        object.data.labels = {
          name: await ctx.t("view.name", "Your name"),
          greet: await ctx.t("view.greet", "Greet"),
          later: await ctx.t("view.later", "Greet later"),
        };
        object.data.count = await ctx.t("view.count", "Greetings so far: {count}", { count });
        object.data.message ??= "";
        object.fields.name ??= "";
      },
      components: () => [
        column("root", ["title", "form", "message", "count", "job"]),
        text("title", bind("/title"), "h4"),
        row("form", ["name", "greet", "later"], { align: "end" }),
        field("name", bind("/labels/name"), bind("/name")),
        ...act("greet", bind("/labels/greet"), "greet", {}, "primary"),
        ...act("later", bind("/labels/later"), "greetLater"),
        text("message", bind("/message")),
        text("count", bind("/count"), "caption"),
        slot("job", "job"),
      ],
      actions: {
        /** Greets the name in the field; a refused name shows why. */
        async greet({ object, ctx }) {
          const name = String(object.fields.name).trim();
          if (!name) {
            object.data.message = await ctx.t("view.ask", "Type your name.");
            return;
          }
          const r = await ctx.command(Greet).settle({ name });
          object.data.message = "value" in r ? r.value.message : r.error.message;
        },
        /** Greets the name in the field in 10 seconds, as a job of the member's: the command of
         * system.jobs that opens a job shows it here, in the view's slot, to that member alone. A
         * refused name shows why. */
        async greetLater({ object, ctx }) {
          const name = String(object.fields.name).trim();
          if (!name) {
            object.data.message = await ctx.t("view.ask", "Type your name.");
            return;
          }
          try {
            const { job } = await ctx.runtime.run(GreetLater, { name, seconds: LATER });
            object.data.message = await ctx.t(
              "view.later.started",
              "Greeting {name} in {seconds} seconds",
              { name, seconds: LATER },
            );
            // the greeting is on its way, whether or not its job can be shown
            await ctx.runtime
              .run(OpenJob, { job }, { target: { slot: "job", in: object.id } })
              .catch(() => undefined);
          } catch (e) {
            object.data.message = (e as Error).message;
          }
        },
      },
    }),

    settingsGroup({ id: `${ID}/hello`, title: "Hello", icon: "info", order: 30 }),
    setting({
      key: "greeting",
      group: `${ID}/hello`,
      title: "Greeting",
      description: "The word a greeting starts with",
      type: "string",
    }),
  ],
});
