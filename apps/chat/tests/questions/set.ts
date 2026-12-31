// The chat application with the fixed files (files/) in it, indexed: what the
// questions (questions.ts) are asked of.

import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { apiPath } from "@statewalker/core.host";
import { servePageFiles } from "@statewalker/core.host/page";
import { createVault, vaultAgent } from "@statewalker/core.shell.browser/vault";
import { runOnHost } from "@statewalker/devkit.app.node/hosts";
import { Status, Unread } from "@statewalker/fragment.search/api";
import { SetProviderKey } from "@statewalker/system.agents/api";
import { WriteFile } from "@statewalker/system.files/api";
import { SetSetting } from "@statewalker/system.workbench/api";
import { chatApp } from "../../application.ts";
import { app } from "../../scripts/build.ts";
import type { Question } from "./questions.ts";

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
export type Json = any;
export type Run = (command: { id: string }, args?: object) => Promise<Json>;

const FILES = fileURLToPath(new URL("files/", import.meta.url));
/** Where the application keeps the model of search by meaning (`pnpm model`). */
export const SHIPPED = fileURLToPath(new URL("../../shipped/", import.meta.url));
const RT = "alice/questions";
const PASSWORD = "correct horse";

/** Writes the files, and waits until every index has them. */
export async function filled(run: Run, meaning: boolean): Promise<void> {
  const names = (await readdir(FILES, { recursive: true, withFileTypes: true }))
    .filter((e) => e.isFile())
    .map((e) => join(e.parentPath, e.name).slice(FILES.length))
    .sort();
  for (const name of names)
    await run(WriteFile, {
      uri: `resource://notes/${name}`,
      base64: (await readFile(FILES + name)).toString("base64"),
    });
  for (let wait = 0; ; wait++) {
    const { indexes } = await run(Status);
    const [index] = indexes;
    const whole = index.documents === names.length && !index.working;
    if (whole && (!meaning || index.meaning === names.length)) return;
    if (wait > 150)
      throw new Error(`Not indexed: ${JSON.stringify([indexes, (await run(Unread)).indexes])}`);
    await new Promise((r) => setTimeout(r, 200));
  }
}

/** Sets the owner's model to one at an OpenAI-compatible `endpoint`. */
export async function useModel(run: Run, endpoint: string, model: string, key: string) {
  await run(SetProviderKey, { key });
  for (const [name, value] of Object.entries({ provider: "openai", endpoint, model }))
    await run(SetSetting, { key: `system.agents/${name}`, value, scope: "user" });
}

/** Runs `work` on the application with the files, on CellB on Node (plain Node reads no PDF and runs
 * no agent). `meaning`: whether the application ships the model of search by meaning. */
export async function withFiles<T>(
  work: (run: Run) => Promise<T>,
  meaning = existsSync(`${SHIPPED}org.statewalker.search/model`),
): Promise<T> {
  let result: T | undefined;
  await runOnHost(app, "cellb", async (host) => {
    const { edge } = host;
    if (!edge) throw new Error("no edge");
    await host.api("runtime", RT, "create", { id: RT, owner: "alice", application: chatApp.id });
    const run: Run = async (command, args = {}) => {
      const res = await edge.fetch(
        new Request(`http://local${apiPath("runtime", "run", RT)}`, {
          method: "POST",
          headers: { authorization: `Bearer ${await edge.login("alice")}` },
          body: JSON.stringify({ name: RT, args: [command.id, args] }),
        }),
      );
      const json = (await res.json()) as Json;
      if (res.status !== 200) throw new Error(`${command.id}: ${json.error?.message}`);
      return json.value;
    };
    const { header } = await createVault(PASSWORD);
    await host.api("profile", "alice", "vaultCreate", header);
    servePageFiles(
      (await host.connect(RT, "storage")) as never,
      async () => {
        throw new Error("no storages here");
      },
      vaultAgent(async () => PASSWORD),
    );
    await filled(run, meaning);
    result = await work(run);
  });
  return result as T;
}

const plain = (text: string) =>
  text
    .normalize("NFKC")
    .replace(/\\([|_*`<>[\]])/g, "$1")
    .replace(/\s*\|\s*/g, " | ")
    .replace(/\s+/g, " ");

/** The share of what a question needs that is among the texts read. */
export function found({ needs }: Question, read: string): number {
  const text = plain(read);
  return needs.filter(({ words }) => text.includes(plain(words))).length / needs.length;
}
/** The share of the files that hold it whose paths are among what was read: they can be opened. */
export const named = ({ needs }: Question, read: string): number =>
  needs.filter(({ path }) => read.includes(path)).length / needs.length;
/** Whether an answer holds what it should. */
export const answered = ({ says }: Question, answer: string) =>
  says.every((said) => said.test(answer.normalize("NFKC")));

/** About how many tokens a text is. */
export const tokens = (text: string) => Math.round(text.length / 4);
