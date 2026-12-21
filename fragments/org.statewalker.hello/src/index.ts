// The hello fragment's runtime half (the template's, statewalker/statewalker-root#763), in the
// fragment declaration API (ADR fragment-declaration-api, statewalker/statewalker-root#1004): one
// adapter, the only gateway to the server part, forwarding to it as each call's caller; one
// declaration per command (its handler, its title and its menu item); one view, its tab's title
// and icon with it, reloaded by the typed change the server part announces; a setting. Its
// contributions are data (an array), read without running anything. It never imports the server
// part (src/server.ts, the `./server` entry): the host pairs the two halves. Its texts in English here, other
// languages in sidecars (`org.statewalker.hello.l10n`, as the notes fragment has).

import {
  adapter,
  command,
  defineFragment,
  fail,
  forward,
  setting,
  settingsGroup,
  Views,
  viewType,
} from "@statewalker/core.kernel";
import { act, bind, column, field, row, text } from "@statewalker/core.kernel/a2ui";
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
  // its view's tab in the platform's page (src/client.ts, statewalker-platform#342)
  client: { source: "client.ts", components: [] },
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
    command(CountGreetings, async (ctx) => ctx.get(Greeter).greetings()),
    command(GreetLater, async (ctx, { name, seconds }) => {
      const who = name.trim();
      const greeting = await ctx.setting<string>("greeting");
      const title = await ctx.t("job.title", "Greet {name}", { name: who });
      // a job of the caller's: theirs to follow and cancel (system.jobs)
      return { job: await ctx.get(Greeter).greetLater(title, { name: who, seconds, greeting }) };
    }),
    command(
      GreetingJob,
      async (ctx, { job }) =>
        (await ctx.get(Greeter).greetingJob(job)) ?? fail(GreetingJob, "not-found", { job }),
    ),
    command(ShowHello, async (ctx) => ({ surfaceId: await ctx.get(Views).open(Hello) }), {
      menu: { menu: "view", group: "5", icon: "info" },
    }),

    // the Hello view: one object per runtime, every connection sees it. A name typed in its field
    // (a field subscribers write) and Greet run the `greet` command; it shows the greeting and the
    // count, and reloads when the greetings change, whoever greets
    viewType({
      type: Hello.type,
      title: "Hello",
      icon: "info",
      on: [GreetingsChanged],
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
        async greet({ object, ctx }) {
          const name = String(object.fields.name);
          object.data.message = await ctx.runtime.run(Greet, { name }).then(
            (r) => r.message,
            (e: Error) => e.message,
          );
        },
        /** Greets the name in the field in 10 seconds, as a job of the member's (system.jobs
         * shows it); a refused name shows why. */
        async greetLater({ object, ctx }) {
          const name = String(object.fields.name).trim();
          object.data.message = await ctx.runtime.run(GreetLater, { name, seconds: LATER }).then(
            () =>
              ctx.t("view.later.started", "Greeting {name} in {seconds} seconds: see Jobs", {
                name,
                seconds: LATER,
              }),
            (e: Error) => e.message,
          );
        },
      },
    }),

    settingsGroup({ id: `${ID}/hello`, title: "Hello", order: 30 }),
    setting({
      key: "greeting",
      group: `${ID}/hello`,
      title: "Greeting",
      description: "The word a greeting starts with",
      type: "string",
    }),
  ],
});
