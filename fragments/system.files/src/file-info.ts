// What other fragments know about files (statewalker/statewalker-root#1073): `FilesInfo` asks
// every source of progress, statuses, fields, marks and previews about the files its caller sees, and
// merges their answers; `FileActionsFor` asks every source of actions. A source that fails or
// takes too long is logged and left out, so one fragment never keeps the others' answers away.

import {
  Access,
  type AdapterToken,
  type CommandScope,
  type Ctx,
  command,
} from "@statewalker/core.sdk";
import {
  type AskedBy,
  BaselineOf,
  type FileAction,
  type FileActionSource,
  FileActions,
  FileActionsFor,
  FileBaseline,
  FileFields,
  type FileInfoEntry,
  type FileInfoSource,
  FileMarks,
  FilePreview,
  FileProgress,
  FileStatus,
  FilesInfo,
  ID,
  SEVERITIES,
} from "./api.js";

/** How long a source may take (ms). */
export const SOURCE_TIMEOUT = 5000;

/** `ask`'s answer from every provider of `token`, in the order they were registered. */
async function askAll<T, R>(
  { workspace }: CommandScope,
  token: AdapterToken<T>,
  ask: (source: T) => Promise<R>,
): Promise<R[]> {
  const answers = await Promise.all(
    workspace.registry.match(workspace, token.id).map(async (provider) => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const late = new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error(`no answer in ${SOURCE_TIMEOUT} ms`)),
            SOURCE_TIMEOUT,
          );
        });
        return [await Promise.race([ask(provider.create(workspace) as T), late])];
      } catch (e) {
        console.error(`${ID}: ${provider.source} did not answer (${token.id}):`, e);
        return [];
      } finally {
        clearTimeout(timer);
      }
    }),
  );
  return answers.flat();
}

const askedBy = ({ caller }: Ctx): AskedBy => (caller ? { caller } : {});

/** The URIs of the workspace among `uris` that the caller sees, each once. */
function seen(ctx: Ctx, uris: readonly string[]): string[] {
  const { workspace, caller } = ctx;
  const access = caller ? workspace.require(Access).of({ caller }) : undefined;
  return [...new Set(uris)].filter((uri) => {
    try {
      workspace.resource(uri);
    } catch {
      return false;
    }
    return access?.(uri) !== "hidden";
  });
}

export const fileInfo = () => [
  command(FilesInfo, async (ctx, { uris: asked, detailed = false }) => {
    const uris = seen(ctx, asked);
    if (!uris.length) return { files: [] };
    const read = <T>(token: AdapterToken<FileInfoSource<T>>) =>
      askAll(
        ctx,
        token,
        async (source) =>
          new Map(Object.entries(await source.read(uris, { ...askedBy(ctx), detailed }))),
      );
    const [progress, statuses, fields, marks, previews] = await Promise.all([
      read(FileProgress),
      read(FileStatus),
      read(FileFields),
      read(FileMarks),
      detailed ? read(FilePreview) : [],
    ]);
    const files = uris.flatMap((uri): FileInfoEntry[] => {
      const under = progress.flatMap((of) => of.get(uri) ?? [])[0];
      const preview = previews.flatMap((of) => of.get(uri) ?? [])[0];
      const marked = marks.flatMap((of) => of.get(uri) ?? []);
      const entry: FileInfoEntry = {
        uri,
        ...(under ? { progress: under } : {}),
        statuses: statuses
          .flatMap((of) => of.get(uri) ?? [])
          .sort((a, b) => SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity)),
        fields: fields.flatMap((of) => of.get(uri) ?? []),
        ...(marked.length ? { marks: marked } : {}),
        ...(preview ? { preview } : {}),
      };
      const known =
        under || preview || entry.statuses.length || entry.fields.length || marked.length;
      return known ? [entry] : [];
    });
    return { files };
  }),

  command(FileActionsFor, async (ctx, { uris: asked }) => {
    const uris = seen(ctx, asked);
    if (!uris.length) return { actions: [] };
    const offered = await askAll<FileActionSource, readonly FileAction[]>(
      ctx,
      FileActions,
      (source) => source.offer(uris, askedBy(ctx)),
    );
    return { actions: offered.flat() };
  }),

  command(BaselineOf, async (ctx, { uri: asked }) => {
    const [uri] = seen(ctx, [asked]);
    if (!uri) return {};
    const found = await askAll<FileInfoSource<string>, string | undefined>(
      ctx,
      FileBaseline,
      async (source) => (await source.read([uri], askedBy(ctx)))[uri],
    );
    const text = found.find((t) => t !== undefined);
    return text === undefined ? {} : { text };
  }),
];
