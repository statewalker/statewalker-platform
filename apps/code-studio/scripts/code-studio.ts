// The code studio's scenario on a host (statewalker/statewalker-root#860's acceptance): a web-app
// project opens, is edited, builds, previews, commits and pushes, and an agent edits it after a
// checkpoint. Run through the runtime's commands as alice (through the edge on Node, through the
// page in the browser); the page's own part (the editor, the preview's frame) is in
// scripts/run.ts. `remote` is a bare repository's smart HTTP URL (scripts/git-server.ts).

import { Subscriber } from "@statewalker/core.app-runtime/testing";
import type { HostRun } from "@statewalker/devkit.app-shell.node/hosts";
import { Send } from "@statewalker/fragment.assistant/api";
import { Build, ListProblems } from "@statewalker/fragment.build/api";
import {
  AddRemote,
  Commit,
  GetStatus,
  Init,
  ListCheckpoints,
  Log,
  Push,
} from "@statewalker/fragment.git/api";
import { ShowPreview } from "@statewalker/fragment.preview/api";
import { Diagnostics, Symbols } from "@statewalker/fragment.typescript/api";
import { OpenResource, ProjectOf, ReadFile, WriteFile } from "@statewalker/system.files/api";
import { SetSetting } from "@statewalker/system.workbench/api";

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
type Json = any;

export const RT = "alice/code-studio";
export const PROJECT = "resource://notes/web";
export const MAIN = `${PROJECT}/src/main.ts`;
export const GREET = `${PROJECT}/src/greet.ts`;

/** The web app: a page, its module and a module it imports, built as client modules. */
export const FILES: Record<string, string> = {
  ".project/manifest.json": JSON.stringify({ name: "web", output: "build" }, null, 2),
  "index.html":
    '<!doctype html>\n<title>Web</title>\n<h1 id="greeting">…</h1>\n<script type="module" src="./src/main.js"></script>\n',
  "src/greet.ts":
    "/** A greeting for someone. */\nexport function greet(name: string): string {\n  return `Hello, \u0024{name}!`;\n}\n",
  "src/main.ts":
    'import { greet } from "./greet.ts";\n\nconst h1 = document.getElementById("greeting");\nif (h1) h1.textContent = greet("Alice");\n',
};

const step = (text: string) => console.log(`\n${text}`);
const ok = (text: string) => console.log(`   ${text}`);

function expect(cond: unknown, what: string): asserts cond {
  if (!cond) throw new Error(`Expected: ${what}`);
}

export async function codeStudioScenario(run: HostRun, remote: string, bare: () => string) {
  const call = (command: { id: string }, args: object = {}) =>
    run.api("runtime", RT, "run", command.id, args) as Promise<Json>;
  const tab = new Subscriber("scenario", await run.connect(RT));

  step("A web-app project opens: a folder with .project/manifest.json, a page and its modules");
  for (const [path, text] of Object.entries(FILES))
    await call(WriteFile, { uri: `${PROJECT}/${path}`, text });
  const { project } = await call(ProjectOf, { uri: MAIN });
  expect(project?.name === "web", `the project "web", got ${JSON.stringify(project)}`);
  expect(project.natures.includes("org.statewalker.build-modules"), "the web page's nature");
  ok(`project "web", natures ${project.natures.join(", ")}`);
  const opened = await call(OpenResource, { uri: MAIN });
  await tab.until(() =>
    tab.components(opened.surfaceId).some((c: Json) => c.component === "TypeScriptEditor"),
  );
  ok("src/main.ts in the TypeScript editor");
  const { symbols } = await call(Symbols, { uri: GREET });
  expect(symbols[0]?.name === "greet", "greet among src/greet.ts's symbols");
  ok("its symbols from the language service: greet");

  step("It is edited: a type error shows while typing, and the fix is saved");
  const broken = FILES["src/main.ts"]?.replace('greet("Alice")', "greet(42)") ?? "";
  const typing = await call(Diagnostics, { uri: MAIN, text: broken });
  expect(typing.diagnostics[0]?.code === 2345, "TS2345 on the unsaved text");
  ok(`the unsaved text: ${typing.diagnostics[0].message.split("\n")[0]}`);
  const edited = FILES["src/main.ts"]?.replace('greet("Alice")', 'greet("Alice and Bob")') ?? "";
  await call(WriteFile, { uri: MAIN, text: edited });
  const saved = await call(Diagnostics, { uri: MAIN });
  expect(saved.diagnostics.length === 0, "no problem once saved");
  ok("saved: no problems");

  step("It builds: client modules into its output folder");
  const built = await call(Build, { project: "web" });
  const modules = built.builds.find((b: Json) => b.builder === "org.statewalker.build-modules");
  expect(modules?.state === "ok" || modules?.state === "done", `built, got ${modules?.state}`);
  const js = await call(ReadFile, { uri: `${PROJECT}/build/src/main.js` });
  expect(/greet\("Alice and Bob"\)/.test(js.text), "build/src/main.js holds the edit");
  expect(/from "\.\/greet\.js"/.test(js.text), "its import points at greet.js");
  expect((await call(ReadFile, { uri: `${PROJECT}/build/index.html` })).text, "index.html copied");
  expect((await call(ListProblems, { project: "web" })).problems.length === 0, "no problems");
  ok(`${modules.builder}: ${modules.state}, build/src/main.js and build/index.html`);

  step("It previews: the output folder on a session origin of its own");
  const preview = await call(ShowPreview, { project: "web" });
  await tab.until(() => tab.model(preview.surfaceId)?.built === true);
  ok(`the preview of "web": built from ${tab.model(preview.surfaceId).output}`);

  step("It commits and pushes: its own .git, to a remote over smart HTTP");
  await call(Init, { project: PROJECT });
  const commit = await call(Commit, { project: PROJECT, message: "A web app" });
  await call(AddRemote, { project: PROJECT, name: "origin", url: remote });
  const pushed = await call(Push, { project: PROJECT, remote: "origin" });
  expect(
    pushed.updates.every((u: Json) => u.status === "ok"),
    JSON.stringify(pushed.updates),
  );
  expect(bare().includes(commit.id.slice(0, 7)), "the remote holds the commit");
  ok(`committed ${commit.id.slice(0, 7)}, pushed: the remote's log has it`);

  step("An agent edits it after a checkpoint");
  await call(SetSetting, {
    key: "org.statewalker.assistant/policy-write",
    value: "allow",
    scope: "user",
  });
  // a checkpoint is of a whole mount (its storage), whatever projects it holds
  const MOUNT = "resource://notes";
  const before = (await call(ListCheckpoints, { project: MOUNT })).checkpoints.length;
  const agentText = FILES["src/greet.ts"]?.replace("Hello", "Hi") ?? "";
  const { events } = await call(Send, {
    text: `call system.files/write ${JSON.stringify({ uri: GREET, text: agentText })}`,
  });
  expect(
    !JSON.stringify(events).includes('"error"'),
    `the agent's write: ${JSON.stringify(events)}`,
  );
  expect((await call(ReadFile, { uri: GREET })).text === agentText, "the agent's edit is there");
  const { checkpoints } = await call(ListCheckpoints, { project: MOUNT });
  expect(checkpoints.length === before + 1, `a new checkpoint, got ${checkpoints.length}`);
  expect(/Before an agent run/.test(checkpoints[0].message), checkpoints[0].message);
  ok(`checkpoint "${checkpoints[0].message}", then the agent's write`);
  const status = await call(GetStatus, { project: PROJECT });
  expect(
    status.entries.some((e: Json) => e.path === "src/greet.ts"),
    "git sees the agent's change",
  );
  // the build follows the change stream: the agent's edit reaches the output
  await waitFor(async () => {
    const out = await call(ReadFile, { uri: `${PROJECT}/build/src/greet.js` });
    return /Hi, /.test(out.text ?? "");
  }, "the agent's edit rebuilt");
  ok("git sees src/greet.ts changed; the build has the agent's edit");
  const log = await call(Log, { project: PROJECT });
  expect(log.commits.length === 1, "the agent did not commit");
  return { preview: preview.surfaceId };
}

async function waitFor(check: () => Promise<boolean>, what: string, ms = 20_000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await check().catch(() => false)) return;
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out: ${what}`);
}
