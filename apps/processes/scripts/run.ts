// The processes application on its hosts (@statewalker/devkit.app.node/hosts):
//   `node scripts/run.ts node|workerd|cloudflare|cellb|bun|browser`  the FSM process explorer's
//            and debugger's tests on the host (scripts/processes.ts `processesSteps`), through its
//            edge and view hub; in the browser, then the page driven by clicks
//            (`processesPageChecks`)
//            and on the browser host first that each application opens on the views of its
//            layout: the runs and the library (statewalker-platform#340)
//   `node scripts/run.ts serve [node|cellb|browser] [port]`  its page for a person
//   `node scripts/run.ts screenshots`  its views on the browser host, at deviceScaleFactor 2, into
//            tests/screenshots/ (statewalker-platform#338)

import {
  HOSTS,
  type Host,
  pageScreenshots,
  runOnHost,
  serve,
} from "@statewalker/devkit.app.node/hosts";
import { processExamplesApp, processesApp } from "../application.ts";
import { app, root } from "./build.ts";
import { processesPageChecks, processesSteps, requestWhileWriting } from "./processes.ts";

// biome-ignore lint/suspicious/noExplicitAny: the page's window
type Json = any;

const [command = "serve", kind = "node", port = "8080"] = process.argv.slice(2);
if ((HOSTS as readonly string[]).includes(command)) {
  await runOnHost(app, command as Host, async (run) => {
    if (run.page) {
      console.log("\nEach application's page opens on the views of its layout (#340)");
      for (const [runtime, application] of [
        ["layout/processes", processesApp.id],
        ["layout/examples", processExamplesApp.id],
      ] as const) {
        await run.page.open(`runtime=${runtime}&app=${application}`);
        const tab = (title: string) =>
          run.page?.page.locator(".dv-tab").filter({ hasText: new RegExp(`^${title}$`) });
        for (const title of ["Runs", "Processes"]) await tab(title)?.first().waitFor();
        console.log(`   ${application}: the runs and the library`);
      }
    }
    console.log(
      "\nThe processes application: the FSM process explorer's tests (statewalker-root#792)",
    );
    await processesSteps({
      rt: (name, method, ...args) => run.api("runtime", name, method, ...args),
      connect: (runtime) => run.connect(runtime),
      restart: run.restart,
      ...(run.edge ? { edge: run.edge } : {}),
      show: (label, value) => console.log(`   ${label}: ${JSON.stringify(value)}`),
    });
    if (run.page) {
      await requestWhileWriting(run.page.browser, run.page.origin);
      await processesPageChecks(run.page.browser, run.page.origin, `${root}data/`);
    }
  });
  console.log("\nOK: every step passed");
} else if (command === "serve") await serve(app, kind, Number(port));
else if (command === "screenshots") {
  const call = (page: Json, runtime: string, id: string, args: object = {}) =>
    page.evaluate(
      ([runtime, id, args]: [string, string, object]) =>
        (window as Json).pm.call("runtime", runtime, "run", id, args),
      [runtime, id, args],
    );
  const processes = `runtime=alice/processes&app=${processesApp.id}`;
  await pageScreenshots(app, [
    // its layout: the runs and the library
    {
      name: "1-start",
      query: processes,
      act: (page) => page.getByText("Asks for an approval").first().waitFor(),
    },
    // in use: a review started from its form, its run's view with the request to answer
    {
      name: "2-in-use",
      query: processes,
      act: async (page) => {
        await page.getByRole("button", { name: "Start review" }).click();
        await page.getByLabel("Title (required)").fill("Q4 report");
        await page.getByRole("button", { name: "Start", exact: true }).click();
        await page.getByTestId("run-status").getByText("running").waitFor();
      },
    },
    // the debugger: a running review's panels, opened from its run's view
    {
      name: "3-debugger",
      query: processes,
      act: async (page) => {
        const started = await call(page, "alice/processes", "org.statewalker.fsm-process/start", {
          process: "review",
          params: { title: "Q4 report" },
        });
        await call(page, "alice/processes", "org.statewalker.fsm-process/open-debugger", {
          run: started.run,
        });
        await page
          .locator(".dv-tab")
          .filter({ hasText: /^Run control · review/ })
          .first()
          .click();
        await page.getByRole("button", { name: "Step into" }).waitFor();
      },
    },
    // at phone width: one view at a time
    { name: "4-phone", query: processes, viewport: { width: 390, height: 800 } },
    // a run's request as a view of its own (#788)
    {
      name: "5-request",
      query: processes,
      act: async (page) => {
        await call(page, "alice/processes", "org.statewalker.fsm-process/start", {
          process: "review",
          params: { title: "Q4 report" },
        });
        await page.getByTestId("request-run-status").waitFor();
      },
    },
    // the same at phone width: the notification's Open, in the bell, brings it to the front
    {
      name: "6-request-phone",
      query: processes,
      viewport: { width: 390, height: 800 },
      act: async (page) => {
        await call(page, "alice/processes", "org.statewalker.fsm-process/start", {
          process: "review",
          params: { title: "Q4 report" },
        });
        await page.getByRole("button", { name: /^Notifications/ }).click();
        await page.getByText("review r0001 asks: Approve this?").waitFor();
        await page.getByRole("menuitem", { name: "Open", exact: true }).click();
        await page.getByTestId("request-run-status").waitFor();
      },
    },
    // the Jobs list: a run with an open request waits on a person (statewalker/statewalker-root#922)
    {
      name: "7-jobs",
      query: processes,
      act: async (page) => {
        await call(page, "alice/processes", "org.statewalker.fsm-process/start", {
          process: "review",
          params: { title: "Q4 report" },
        });
        await call(page, "alice/processes", "system.jobs/show");
        await page.getByText("Needs an answer").first().waitFor();
      },
    },
    {
      name: "8-jobs-phone",
      query: processes,
      viewport: { width: 390, height: 800 },
      act: async (page) => {
        await call(page, "alice/processes", "org.statewalker.fsm-process/start", {
          process: "review",
          params: { title: "Q4 report" },
        });
        await call(page, "alice/processes", "system.jobs/show");
        await page.getByText("Needs an answer").first().waitFor();
      },
    },
  ]);
} else throw new Error(`Unknown command "${command}": ${HOSTS.join(", ")}, serve or screenshots`);
