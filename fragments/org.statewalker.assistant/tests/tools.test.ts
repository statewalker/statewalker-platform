// The tools a turn starts with (src/tools.ts), what the helper that chooses commands is asked and how
// its answer is read (src/choose.ts), and a call of `run_command` shown as the command it runs.
// The whole way, with a model that finds a command and runs it: apps/code-studio/tests/agents.test.ts.

import type { Command, Registry } from "@statewalker/core.sdk";
import { FindCommands } from "@statewalker/fragment.search/api";
import { expect, test } from "vitest";
import { AskUser, argsOf, ChooseCommands, GetContext } from "../src/api.js";
import { chooseStep, chosenOf, MAX_CHOSEN } from "../src/choose.js";
import { toolName, withCommands } from "../src/session.js";
import { FEW, RUN, toolsInstructions, turnTools } from "../src/tools.js";

const command = (id: string, labels: Partial<Command> = {}): Command =>
  ({ id, title: id, access: "read", expose: ["agent"], ...labels }) as Command;
const many = Array.from({ length: FEW }, (_, i) =>
  command(`org.example.notes/c${i}`, { categories: [i % 2 ? "Notes" : "Files"] }),
);
const own = [FindCommands, ChooseCommands, AskUser, GetContext].map((c) => command(c.id));
const all = [...own, ...many];

/** A runtime whose registry has `commands`. */
const scope = (commands: readonly Command[]) => ({
  workspace: {
    registry: {
      has: (id: string) => commands.some((c) => c.id === id),
      commands: () => commands,
      command: (id: string) => commands.find((c) => c.id === id),
    } as unknown as Registry,
  } as Parameters<typeof turnTools>[0]["workspace"],
});
const ids = (commands: readonly Command[]) => commands.map((c) => c.id);

test("with many commands and a search, a turn is given those to find the others with, and those agent plugins ask for", () => {
  const { given, others } = turnTools(scope(all), all, "find", ["org.example.notes/c13"]);
  expect(ids(given)).toEqual([...ids(own), "org.example.notes/c13"]);
  expect(others).toHaveLength(FEW - 1);
});

test("with few commands, without a search, or when the setting says so, it is given them all, and nothing to find them with", () => {
  const useful = ids(all).slice(2);
  for (const [commands, choice] of [
    [all, "all"],
    [all.slice(1), "find"], // no FindCommands
  ] as const) {
    const { given, others } = turnTools(scope(commands), commands, choice, []);
    expect(ids(given)).toEqual(useful);
    expect(others).toEqual([]);
  }
  const few = all.slice(0, 10);
  expect(ids(turnTools(scope(few), few, "find", []).given)).toEqual(ids(few).slice(2));
});

test("the instructions name the categories of the commands to find, and how to find them", () => {
  const text = toolsInstructions(many, toolName);
  expect(text).toContain("Files (10); Notes (10)");
  for (const name of [toolName(FindCommands.id), toolName(ChooseCommands.id), RUN])
    expect(text).toContain(name);
  expect(toolsInstructions([], toolName)).toBeUndefined();
  // with what each is about, as a tag to ask for
  const git = ["git.write.branches", "git.read", "deploy.share"].map((tag, i) =>
    command(`org.example.git/c${i}`, {
      categories: ["Development"],
      tags: ["agents.ask-first", tag],
    }),
  );
  expect(toolsInstructions(git, toolName)).toContain("Development (3: deploy, git)");
});

test("the helper reads the task and what each command does", () => {
  const step = chooseStep("Tidy my notes", [
    command("a.b/move", { title: "Move", description: "Moves a file.", categories: ["Files"] }),
  ]);
  expect(step.messages.at(-1)?.text).toBe(
    "Commands:\na.b/move: Move. Moves a file. [Files; read]\n\nTask:\nTidy my notes",
  );
});

test("of its answer, only the ids it was given count, each once, in its order", () => {
  const commands = [command("a.b/list"), command("a.b/move"), command("a.b/find-all")];
  const answer = [
    "Here you go:",
    "1. `a.b/find-all`: find the notes",
    "- a.b/move — put them in one folder",
    "a.b/erase: invented",
    "a.b/move: again",
    "a.b/list",
  ].join("\n");
  expect(chosenOf(answer, commands).map(({ command: c, why }) => [c.id, why])).toEqual([
    ["a.b/find-all", "find the notes"],
    ["a.b/move", "put them in one folder"],
    ["a.b/list", undefined],
  ]);
  expect(chosenOf("NONE", commands)).toEqual([]);
  expect(chosenOf(ids(many).join("\n"), many)).toHaveLength(MAX_CHOSEN);
});

test("a call of run_command is shown as a call of the command it runs", async () => {
  const named = await withCommands(scope(all));
  const args = { uri: "resource://notes/a.md" };
  const text = (call: object) => `${RUN} ${JSON.stringify(call)}`;
  const event = (call: object) => ({
    role: "tool" as const,
    text: text(call),
    at: 1,
    tool: { id: "c1", name: RUN },
  });
  const [shown] = named([event({ command: "org.example.notes/c1", args })]);
  expect(shown?.tool).toMatchObject({ id: "c1", command: "org.example.notes/c1" });
  expect(shown && argsOf(shown)).toEqual(args);
  // one that names no command stays as it was called
  const unknown = event({ command: "org.example.notes/none" });
  expect(named([unknown])).toEqual([unknown]);
});
