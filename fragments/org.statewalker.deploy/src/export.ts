// A deployment as a folder that runs with no platform (statewalker/statewalker-root#1167): the Worker
// of its scripts, its pages as static files, wrangler's configuration, and what to do with it.
//
//   wrangler.json  serve.mjs (CellB)  README.md  .dev.vars.example
//   src/           the Worker's modules
//   assets/        the pages; in _statewalker/, which the Worker keeps to itself, the project's files
//                  and the data that came along

import { type Ctx, type Mount, Projects } from "@statewalker/core.sdk";
import { outputFolder } from "@statewalker/fragment.build/api";
import { Releases, type StandaloneScripts } from "@statewalker/fragment.scripts/api";
import { ProjectFiles } from "@statewalker/system.files/api";
import type { FilesApi } from "@statewalker/webrun-files";

const COMPATIBILITY = "2026-11-01";
const MANIFEST = ".project/manifest.json";

export interface Exported {
  files: number;
  secrets: string[];
  without: string[];
}

/** Whether something is in the folder. */
export async function isTaken(files: FilesApi, folder: string): Promise<boolean> {
  if (!(await files.exists(`/${folder}`))) return false;
  for await (const _ of files.list(`/${folder}`)) return true;
  return false;
}

/** Writes the deployment at `mount` into the folder `at` of `to`. */
export async function exportTo(
  { workspace }: Pick<Ctx, "workspace">,
  mount: Mount,
  to: FilesApi,
  at: string,
  data: boolean,
): Promise<Exported> {
  const { files: from } = mount.require(ProjectFiles);
  const project = await workspace.requireFor(Projects, undefined).of(mount.root);
  const output = outputFolder(project ?? {});
  const all: { path: string; size: number }[] = [];
  for await (const entry of from.list("/", { recursive: true })) {
    const { path, kind } = entry;
    const size = entry.kind === "file" ? entry.size : undefined;
    const its = path.replace(/^\/+/, "");
    if (kind === "file" && its !== MANIFEST) all.push({ path: its, size: size ?? 0 });
  }
  const scripts = workspace.registry.has(Releases.id)
    ? await workspace
        .requireFor(Releases, undefined)
        .standalone(mount.root, { files: all, output, data })
    : undefined;

  let written = 0;
  const write = (
    path: string,
    content: string | Iterable<Uint8Array> | AsyncIterable<Uint8Array>,
  ) => {
    written++;
    const parts = typeof content === "string" ? [new TextEncoder().encode(content)] : content;
    return to.write(`/${[at, path].filter(Boolean).join("/")}`, parts);
  };
  for (const { path } of all) {
    const page = path.startsWith(`${output}/`);
    if (!page && !scripts) continue;
    const its = page ? path.slice(output.length + 1) : `${scripts?.files}/${path}`;
    await write(`assets/${its}`, from.read(`/${path}`));
  }
  for (const [name, text] of Object.entries(scripts?.modules ?? {}))
    await write(`src/${name}`, text);
  if (scripts)
    for await (const { path, bytes } of scripts.data) await write(`assets/${path}`, [bytes]);
  const secrets = scripts?.secrets ?? [];
  if (secrets.length)
    await write(
      ".dev.vars.example",
      `# Copy it to .dev.vars and fill it in, for wrangler dev.\n${secrets.map((s) => `${s}=\n`).join("")}`,
    );
  await write("wrangler.json", `${JSON.stringify(configOf(mount.title, scripts), null, 2)}\n`);
  await write("serve.mjs", SERVE);
  await write("README.md", readme(mount.title, scripts, data));
  const { commands = [], folders = [], ai } = scripts?.without ?? {};
  return { files: written, secrets, without: [...commands, ...folders, ...(ai ? ["ai"] : [])] };
}

/** CellB over the folder, as a program. */
const SERVE = `import { createServer } from "node:http";
import { Readable } from "node:stream";
import { loadProject } from "@statewalker/cellb/node";

const app = await loadProject(".", { data: ".data" });
createServer(async (req, res) => {
  const { method, headers } = req;
  let request;
  try {
    // the path of a request never names its host
    if (!req.url.startsWith("/")) throw new Error("Not a path");
    const body = method === "GET" || method === "HEAD" ? undefined : Readable.toWeb(req);
    request = new Request("http://" + headers.host + req.url, { method, headers, body, duplex: "half" });
  } catch {
    return res.writeHead(400).end();
  }
  // whatever one request does, the server stays
  try {
    const answer = await app.fetch(request);
    res.writeHead(answer.status, [...answer.headers].flat());
    res.end(Buffer.from(await answer.arrayBuffer()));
  } catch (error) {
    console.error(error);
    if (res.headersSent) res.destroy();
    else res.writeHead(500).end();
  }
}).listen(process.env.PORT ?? 8787);
`;

function configOf(name: string, scripts: StandaloneScripts | undefined) {
  const { assets, ...config } = (scripts?.config ?? {}) as { assets?: object };
  return {
    name,
    ...(scripts && {
      main: `src/${scripts.main}`,
      no_bundle: true,
      rules: [{ type: "ESModule", globs: ["**/*.js"] }],
    }),
    compatibility_date: COMPATIBILITY,
    ...config,
    assets: { directory: "./assets", ...assets },
  };
}

function readme(name: string, scripts: StandaloneScripts | undefined, data: boolean): string {
  const { commands = [], folders = [], ai } = scripts?.without ?? {};
  const names = (list: string[]) => list.map((n) => `\`${n}\``).join(", ");
  const secrets = scripts?.secrets ?? [];
  const parts = [
    `# ${name}`,
    "A release deployed in StateWalker, as an application of its own: its pages are static files, and its scripts run in a Worker with one Durable Object, which keeps their data and schedules.",
    "## Start it",
    "```sh\nnpx wrangler dev\n```",
    "Or with [CellB](https://github.com/statewalker/cellb.dev), on Node (`npm install @statewalker/cellb`):",
    "```sh\nnode --env-file-if-exists=.dev.vars serve.mjs\n```",
    "## Put it online",
    "```sh\nnpx wrangler deploy\n```",
    "**Everyone who has its address then opens its pages and calls its scripts.** It has no sign-in: put it behind one (Cloudflare Access, for example) if it is not for everyone.",
    ...(secrets.length
      ? [
          `Its scripts need these secrets, which are not in this folder: ${names(secrets)}. On this machine, copy \`.dev.vars.example\` to \`.dev.vars\` and fill it in; online, \`npx wrangler secret put <name>\` for each.`,
        ]
      : []),
    ...(scripts
      ? [
          "## What to know",
          [
            `- Data: ${data ? "what the scripts kept came along (`assets/_statewalker/data`, which no request reaches) and is put in place at the first start. Changes made here do not go back." : "it starts with none."}`,
            "- Schedules that were on are on here too. Online they start with the first request, or within the hour.",
            "- What a script logs, and why one failed, is in the Worker's log: `npx wrangler tail`.",
            ...(commands.length
              ? [
                  `- These commands are the platform's, and a call of one fails here: ${names(commands)}.`,
                ]
              : []),
            ...(folders.length
              ? [
                  `- These data sources are folders of the platform, and fail here: ${names(folders)}.`,
                ]
              : []),
            ...(ai
              ? [
                  "- The language model is the platform's: `ai` fails here. Call a provider with `fetch` and a secret of your own.",
                ]
              : []),
            "- Its variables are in `wrangler.json`, under `vars`.",
          ].join("\n"),
        ]
      : []),
  ];
  return `${parts.join("\n\n")}\n`;
}
