// The three fragments of the app-runtime scenario (statewalker-root
// subjects/platform/research/app-runtime-scenario), written against the per-fragment context:
// files (resource and project adapters over the app runtime's files), markdown (built on files'
// FileContent, for *.md only) and tasks (built on both, with a counter in its own fragment
// instance). Each publishes its adapter tokens as abstract classes named by id.

import { readText, writeText } from "@statewalker/webrun-files";
import type { Project, Resource, Workspace } from "@statewalker/workspace.core";
import type { FragmentContext, FragmentModule } from "../src/runtime.js";

export const FILES = "org.example.fragment-files";
export const MARKDOWN = "org.example.fragment-markdown";
export const TASKS = "org.example.fragment-tasks";
export const PREFS = "org.example.fragment-prefs";
export const CLOCK = "org.example.fragment-clock";

/** files' resource adapter: a file's text. */
export abstract class FileContent {
  static readonly adapterId = `${FILES}/FileContent`;
  abstract read(): Promise<string>;
  abstract write(text: string): Promise<void>;
}

/** files' project adapter: the project's files. */
export abstract class Folder {
  static readonly adapterId = `${FILES}/Folder`;
  /** Paths of the project's files, under the workspace. */
  abstract list(): Promise<string[]>;
}

/** A contribution the stored snapshot still names, which files' current code no longer makes. */
export abstract class Stale {
  static readonly adapterId = `${FILES}/Stale`;
  abstract ping(): Promise<string>;
}

/** markdown's resource adapter, for `*.md` only. */
export abstract class Markdown {
  static readonly adapterId = `${MARKDOWN}/Markdown`;
  abstract outline(): Promise<string[]>;
  abstract tasks(): Promise<{ text: string; done: boolean }[]>;
}

/** tasks' project adapter: the open tasks of the project's markdown files. */
export abstract class ProjectTasks {
  static readonly adapterId = `${TASKS}/ProjectTasks`;
  abstract open(): Promise<{ text: string; path: string }[]>;
}

/** tasks' workspace adapter: open tasks across projects, and how many were completed. */
export abstract class WorkspaceTasks {
  static readonly adapterId = `${TASKS}/WorkspaceTasks`;
  abstract open(): Promise<{ text: string; path: string }[]>;
  abstract completedCount(): Promise<number>;
}

/** A workspace adapter tasks registers without declaring it in its snapshot. */
export abstract class TasksDebug {
  static readonly adapterId = `${TASKS}/Debug`;
  abstract ping(): Promise<string>;
}

/** How many times each fragment's `init` ran, and its cleanup. */
export const calls = { init: new Map<string, number>(), cleanup: new Map<string, number>() };

export function resetCalls(): void {
  calls.init.clear();
  calls.cleanup.clear();
}

function counted(id: string, init: FragmentModule["init"]): FragmentModule {
  return {
    init: async (ctx) => {
      calls.init.set(id, (calls.init.get(id) ?? 0) + 1);
      const cleanup = await init(ctx);
      return () => {
        calls.cleanup.set(id, (calls.cleanup.get(id) ?? 0) + 1);
        return typeof cleanup === "function" ? cleanup() : undefined;
      };
    },
  };
}

async function resourceOf(workspace: Workspace, path: string): Promise<Resource> {
  const resource = await workspace.getResource(path, true);
  if (!resource) throw new Error(`No resource ${path}`);
  return resource;
}

export const filesModule = counted(FILES, (ctx: FragmentContext) => {
  const { workspace } = ctx;
  ctx.adapters.register("resource", FileContent, (res: Resource) => ({
    read: () => readText(workspace.files, res.path),
    write: async (text: string) => {
      await writeText(workspace.files, res.path, text);
      ctx.events.emit("resource-changed", { path: res.path });
    },
  }));
  ctx.adapters.register("project", Folder, (project: Project) => ({
    list: async () => {
      const paths: string[] = [];
      for await (const info of workspace.files.list(project.path, { recursive: true })) {
        if (info.kind === "file" && !info.path.includes("/.project/")) paths.push(info.path);
      }
      return paths.sort();
    },
  }));
  ctx.commands.register("files/read", async (input) => {
    const { path } = input as { path: string };
    return (await resourceOf(workspace, path)).requireAdapter(FileContent).read();
  });
  ctx.commands.register("files/write", async (input) => {
    const { path, text } = input as { path: string; text: string };
    await (await resourceOf(workspace, path)).requireAdapter(FileContent).write(text);
  });
});

export const markdownModule = counted(MARKDOWN, (ctx: FragmentContext) => {
  ctx.adapters.register("resource", Markdown, (res: Resource) => {
    if (!res.path.endsWith(".md")) return null; // as its snapshot's condition says
    const content = res.requireAdapter(FileContent); // another fragment's adapter, in process
    const lines = async () => (await content.read()).split("\n");
    return {
      outline: async () =>
        (await lines()).filter((l) => l.startsWith("#")).map((l) => l.replace(/^#+\s*/, "")),
      tasks: async () =>
        (await lines())
          .map((l) => l.match(/^- \[( |x)\] (.*)$/))
          .filter((m): m is RegExpMatchArray => m !== null)
          .map(([, done, text]) => ({ text: text as string, done: done === "x" })),
    };
  });
  ctx.commands.register("markdown/outline", async (input) => {
    const { path } = input as { path: string };
    return (await resourceOf(ctx.workspace, path)).requireAdapter(Markdown).outline();
  });
});

export const tasksModule = counted(TASKS, (ctx: FragmentContext) => {
  const { workspace } = ctx;
  const openIn = async (project: Project) => {
    const open: { text: string; path: string }[] = [];
    for (const path of await project.requireAdapter(Folder).list()) {
      const md = (await resourceOf(workspace, path)).getAdapter(Markdown); // null for non-markdown
      if (!md) continue;
      for (const t of await md.tasks()) if (!t.done) open.push({ text: t.text, path });
    }
    return open;
  };
  ctx.adapters.register("project", ProjectTasks, (project: Project) => ({
    open: () => openIn(project),
  }));
  ctx.adapters.register("workspace", WorkspaceTasks, (ws: Workspace) => ({
    open: async () => {
      const open: { text: string; path: string }[] = [];
      for (const project of await ws.getProjects()) {
        open.push(...(await project.requireAdapter(ProjectTasks).open()));
      }
      return open;
    },
    completedCount: () => ctx.call<number>("completed"),
  }));
  ctx.adapters.register("workspace", TasksDebug, () => ({ ping: async () => "pong" }));
  ctx.commands.register("tasks/complete", async (input) => {
    const { path, text } = input as { path: string; text: string };
    const before = (await ctx.commands.call("files/read", { path })) as string; // via commands
    await ctx.commands.call("files/write", {
      path,
      text: before.replace(`- [ ] ${text}`, `- [x] ${text}`),
    });
    await ctx.call("increment");
    const project = await workspace.getProject(path.split("/").filter(Boolean)[0] as string);
    return (await project?.requireAdapter(ProjectTasks).open())?.length;
  });
  ctx.commands.register("tasks/debug", async () => "debug");
});

/** The tasks fragment instance: its own storage holds the completed counter. */
export class TasksInstance {
  constructor(private readonly storage: Map<string, unknown>) {}
  increment(): number {
    const next = ((this.storage.get("completed") as number | undefined) ?? 0) + 1;
    this.storage.set("completed", next);
    return next;
  }
  completed(): number {
    return (this.storage.get("completed") as number | undefined) ?? 0;
  }
}

/** A fragment with settings at every scope, read back through its `prefs/get` command. */
export const prefsModule = counted(PREFS, (ctx: FragmentContext) => {
  ctx.commands.register("prefs/get", (input) => {
    const { key, project } = input as { key: string; project?: string };
    return ctx.settings.get(key, project === undefined ? {} : { project });
  });
  ctx.commands.register("prefs/l10n", () => ({ ...ctx.l10n }));
  ctx.commands.register("prefs/extensions", (input) =>
    ctx.extensions((input as { point: string }).point),
  );
});

/** An eager fragment: it must run at wake. */
export const clockModule = counted(CLOCK, (ctx: FragmentContext) => {
  ctx.commands.register("clock/now", () => "tick");
});
