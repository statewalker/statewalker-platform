// A test application whose fragment keeps big files and downloads them (core.sdk big-files.ts and
// big-files-download.ts), for the hosts' tests (statewalker/statewalker-root#1368): one command,
// "do", carries out the operation it names.

import {
  type Application,
  adapter,
  adapterToken,
  type BigFilePart,
  type BigFiles,
  command,
  commandToken,
  defineFragment,
  defineServer,
  Jobs,
  newCatalog,
  type Remote,
  type ServerContext,
} from "@statewalker/core.sdk";
import {
  Download,
  type DownloadParams,
  type PlanRange,
  writePlan,
} from "@statewalker/core.sdk/big-files";
import { s } from "@statewalker/core.sdk/schema";

// biome-ignore lint/suspicious/noExplicitAny: JSON in and out
type Json = any;

const store = (ctx: ServerContext): BigFiles => {
  if (!ctx.bigFiles) throw new Error("no store");
  return ctx.bigFiles;
};
const hex = (bytes: ArrayBuffer) =>
  [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");

const server = defineServer(
  {
    has: (ctx) => ctx.bigFiles !== undefined,
    download: async (ctx, params: DownloadParams) =>
      ctx.jobs?.start(Download, { title: "Download", params }),
    plan: (ctx, name: string, ranges: PlanRange[], front: string) =>
      writePlan(store(ctx), name, ranges, new TextEncoder().encode(front)),
    put: async (ctx, name: string, text: string, metadata?: Record<string, string>) =>
      (await store(ctx).put(name, new TextEncoder().encode(text), metadata)).size,
    text: async (ctx, name: string, offset?: number, length?: number) => {
      const range = offset === undefined ? undefined : { offset, length: length ?? 0 };
      const bytes = await store(ctx).read(name, range);
      return bytes ? new TextDecoder().decode(bytes) : null;
    },
    head: async (ctx, name: string) => {
      const info = await store(ctx).head(name);
      return info ? { size: info.size, metadata: info.metadata } : null;
    },
    names: async (ctx, prefix?: string) => (await store(ctx).list(prefix)).map((f) => f.name),
    delete: async (ctx, names: string | string[]) => {
      await store(ctx).delete(names);
      return null;
    },
    /** The SHA-256 of each `part` bytes of the file, read one after another. */
    hashes: async (ctx, name: string, part: number) => {
      const out: string[] = [];
      for (let offset = 0; ; offset += part) {
        const bytes = await store(ctx).read(name, { offset, length: part });
        if (!bytes?.length) return out;
        out.push(hex(await crypto.subtle.digest("SHA-256", bytes)));
      }
    },
    /** Writes parts of 5 MiB without `complete`, or completes them. */
    begin: (ctx, name: string) => store(ctx).begin(name),
    part: (ctx, name: string, upload: string, n: number, size: number) =>
      store(ctx).putPart(name, upload, n, new Uint8Array(size).fill(n)),
    complete: async (ctx, name: string, upload: string, parts: BigFilePart[]) =>
      (await store(ctx).complete(name, upload, parts)).size,
    abort: async (ctx, name: string, upload: string) => {
      await store(ctx).abort(name, upload);
      return null;
    },
  },
  { workflows: { download: Download } },
);

export const doing = (id: string) =>
  commandToken(`${id}/do`, {
    title: "Do",
    input: s.json<{ op: string; args: Json[] }>({ type: "object" }),
    output: s.json<Json>({}),
  });

const keeping = (id: string, declares: boolean) => {
  const Server = adapterToken<Remote<typeof server>>(`${id}/server`);
  return defineFragment({
    id,
    ...(declares ? { bindings: { bigFiles: true as const } } : {}),
    server,
    contributes: [
      adapter<Remote<typeof server>, typeof server>(Server, (f) => f.server),
      command(doing(id), async (ctx, { op, args }) => {
        if (op === "job") return ctx.get(Jobs).get(args[0]);
        if (op === "cancel") return ctx.get(Jobs).cancel(args[0]);
        const methods = ctx.get(Server) as unknown as Record<string, (...a: Json[]) => Json>;
        return (await methods[op]?.(...args)) ?? null;
      }),
    ],
  });
};

export const KEEPS = "org.example.keeps";
export const OTHER = "org.example.other-keeps";
export const SILENT = "org.example.silent";
export const bigFilesApp: Application = {
  id: "org.example.app.big-files",
  version: "1.0.0",
  fragments: [KEEPS, OTHER, SILENT],
};
export const catalog = newCatalog(
  [bigFilesApp],
  [keeping(KEEPS, true), keeping(OTHER, true), keeping(SILENT, false)],
);
