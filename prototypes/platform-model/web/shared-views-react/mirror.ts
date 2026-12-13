// COPIED from statewalker-shared packages/shared-views-react/src/mirror.ts at 9dc9573 (NOTES.md §13).
// The client stub's surfaces, fed to web_core's v1_0 MessageProcessor so its NodeResolver can
// resolve them for rendering. The stub stays the source of truth: its components, its profile and
// its data model as shown (the server's, this client's pending writes and running actions over
// it) are mirrored into web_core, data as the smallest set of `updateDataModel` changes, so a
// value that did not change keeps its signal quiet.
//
// web_core's own two-way binding writes only to its local model: renderers never use it. They
// write through the stub (`client.write`), whose change comes back here. Actions web_core
// dispatches (a Button's event, its context resolved, `base` among it) go out through
// `client.run`. The client functions openFile and uploadFile (Buttons whose action calls them) run
// here too, through the host's `FileFunctions`: their transfers and the opened file's preview
// are this mirror's state, shown to this client only.

import {
  type ActionPayload,
  MessageProcessor,
  type RendererErrorMessage,
  STRICT_VALIDATION,
  type SurfaceModel,
} from "@a2ui/web_core";
import {
  A2UI_VERSION,
  type ClientStub,
  type JsonObject,
  PROFILE_KEY,
  type RunOutcome,
  type WriteOutcome,
  type WriteRefusal,
} from "../../src/views/shared-views/index.ts";
import {
  browserPickFiles,
  type FileFunctions,
  fileFunctions,
  pickProblem,
  toBlob,
  type UploadArgs,
} from "./files.ts";
import type { ComponentRegistry } from "./registry.ts";

/** `outcome`: a write or a run through the mirror settled (see `refusal` and `runOutcome`);
 * `transfer`: a file transfer started or settled, or a preview opened or closed. */
export type MirrorChange = "created" | "deleted" | "outcome" | "transfer";

/** A file transfer of this client on a surface: an open or an upload. */
export interface Transfer {
  id: number;
  kind: "open" | "upload";
  /** What it is about: a URI or file names. */
  name: string;
  status: "running" | "done" | "failed";
  error?: string;
}

/** An opened file, ready to preview. */
export interface Preview {
  name: string;
  type: string;
  blob: Blob;
}

export interface MirrorOptions {
  /** The host's file functions (without them, openFile and uploadFile say files are not
   * available). */
  files?: FileFunctions;
}

const NO_FILES = "files are not available here";

export class SurfaceMirror {
  readonly processor: MessageProcessor;
  /** What web_core refused while processing the mirrored surfaces (empty when all is valid). */
  readonly errors: RendererErrorMessage[] = [];
  /** Per surface: the data model last given to web_core. */
  private readonly given = new Map<string, JsonObject>();
  /** Per surface: the refusal that was the latest when a later write was accepted. */
  private readonly passed = new Map<string, WriteRefusal | undefined>();
  /** Per surface and event: the outcome of the last run through the mirror. */
  private readonly outcomes = new Map<string, RunOutcome>();
  private readonly listeners = new Set<(surfaceId: string, change: MirrorChange) => void>();
  private readonly offClient: () => void;
  private isDisposed = false;
  private readonly fileTransfers = new Map<string, Transfer[]>();
  private readonly previews = new Map<string, Preview>();
  private nextTransfer = 1;
  private readonly files?: FileFunctions;

  /** `registry`: the components to render with; its catalog is what web_core resolves with. */
  readonly client: ClientStub;
  readonly registry: ComponentRegistry;

  // PROTOTYPE change: fields instead of parameter properties (the prototype's erasableSyntaxOnly).
  constructor(client: ClientStub, registry: ComponentRegistry, options: MirrorOptions = {}) {
    this.client = client;
    this.registry = registry;
    this.files = options.files;
    const catalog = registry.catalog(
      fileFunctions({
        openFile: (surfaceId, args) => this.openFile(surfaceId, args.uri),
        uploadFile: (surfaceId, args) => this.uploadFile(surfaceId, args),
      }),
    );
    this.processor = new MessageProcessor([catalog], (action) => void this.run(action), {
      // Strict, but a component type the catalog lacks resolves as an `unknown-type` node (the
      // renderer shows a fallback for it) instead of refusing the whole update.
      validationConfig: { ...STRICT_VALIDATION, allowUnknownElements: true },
    });
    this.offClient = client.onChange((surfaceId, change) => {
      if (change === "created") this.create(surfaceId);
      else if (change === "components") this.components(surfaceId);
      else if (change === "deleted") this.remove(surfaceId);
      else this.data(surfaceId);
    });
    for (const surfaceId of client.surfaceIds()) this.create(surfaceId);
  }

  get disposed(): boolean {
    return this.isDisposed;
  }

  surfaceIds(): string[] {
    return [...this.processor.getSurfaces().keys()];
  }

  surface(surfaceId: string): SurfaceModel | undefined {
    return this.processor.getSurface(surfaceId);
  }

  /** Writes through the client stub (what renderers' edits do); an accepted write hides the
   * surface's earlier refusal. */
  write(surfaceId: string, path: string, value: unknown): Promise<WriteOutcome> {
    const before = this.lastRefusal(surfaceId);
    return this.client.write(surfaceId, path, value).then((outcome) => {
      if (outcome.accepted && !outcome.coalesced) {
        this.passed.set(surfaceId, before);
        this.emit(surfaceId, "outcome");
      }
      return outcome;
    });
  }

  /** The last of this client's refused writes on a surface, unless a write sent after it was
   * accepted. */
  refusal(surfaceId: string): WriteRefusal | undefined {
    const last = this.lastRefusal(surfaceId);
    return this.passed.has(surfaceId) && this.passed.get(surfaceId) === last ? undefined : last;
  }

  /** The outcome of the last run of an event on a surface from here (undefined: none, or still
   * running). */
  runOutcome(surfaceId: string, event: string): RunOutcome | undefined {
    return this.outcomes.get(JSON.stringify([surfaceId, event]));
  }

  /** This client's file transfers on a surface, oldest first (settled ones are kept until the
   * next transfer starts there). */
  transfers(surfaceId: string): readonly Transfer[] {
    return this.fileTransfers.get(surfaceId) ?? [];
  }

  /** The file opened on a surface, to preview (undefined: none, or closed). */
  preview(surfaceId: string): Preview | undefined {
    return this.previews.get(surfaceId);
  }

  closePreview(surfaceId: string): void {
    if (this.previews.delete(surfaceId)) this.emit(surfaceId, "transfer");
  }

  /** Opens a file through the host, then previews it (what the openFile function does). */
  async openFile(surfaceId: string, uri: string): Promise<void> {
    const t = this.startTransfer(surfaceId, "open", uri);
    try {
      if (!this.files) throw new Error(NO_FILES);
      const opened = await this.files.openFile({ surfaceId, uri });
      const blob = await toBlob(opened);
      if (this.isDisposed) return;
      this.previews.set(surfaceId, { name: opened.name, type: opened.type, blob });
      this.settle(surfaceId, t);
    } catch (error) {
      this.settle(surfaceId, t, error);
    }
  }

  /** Lets the person pick files, checks them against the call's limits, stages each through the
   * host and writes what they staged to the draft at `field` (what the uploadFile function does).
   * A cancelled pick does nothing. */
  async uploadFile(surfaceId: string, args: UploadArgs): Promise<void> {
    if (!this.files) {
      this.settle(
        surfaceId,
        this.startTransfer(surfaceId, "upload", args.field),
        new Error(NO_FILES),
      );
      return;
    }
    const pick = this.files.pickFiles ?? browserPickFiles;
    const multiple = args.maxFiles === undefined || args.maxFiles > 1;
    const picked = await pick({ ...(args.accept ? { accept: args.accept } : {}), multiple });
    if (!picked.length || this.isDisposed) return;
    const t = this.startTransfer(surfaceId, "upload", picked.map((f) => f.name).join(", "));
    try {
      const problem = pickProblem(picked, args);
      if (problem) throw new Error(problem);
      const staged: JsonObject[] = [];
      for (const f of picked) {
        const request = { surfaceId, field: args.field, name: f.name, type: f.type, size: f.size };
        staged.push(await this.files.uploadFile(request, f));
      }
      const outcome = await this.write(surfaceId, args.field, staged);
      if (!outcome.accepted) throw new Error(`${outcome.refusal}: ${outcome.detail ?? ""}`);
      this.settle(surfaceId, t);
    } catch (error) {
      this.settle(surfaceId, t, error);
    }
  }

  /** Called when a surface is created or deleted here, or an outcome settles; returns the
   * unsubscriber. */
  onChange(listener: (surfaceId: string, change: MirrorChange) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Stops following the client stub and tears down web_core's surfaces. */
  dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;
    this.offClient();
    this.listeners.clear();
    this.processor.dispose();
  }

  /** Runs a web_core action through the client stub: its context (with the version the button
   * was pressed on as `base`) goes as is. */
  private run(action: ActionPayload): Promise<RunOutcome> {
    const { surfaceId, name } = action;
    const key = JSON.stringify([surfaceId, name]);
    this.outcomes.delete(key);
    const run = this.client.run(surfaceId, {
      name,
      context: (action.context ?? {}) as JsonObject,
      sourceComponentId: action.sourceComponentId,
    });
    void run.then((outcome) => {
      if (this.client.lastRun(surfaceId, name) !== run) return;
      this.outcomes.set(key, outcome);
      this.emit(surfaceId, "outcome");
    });
    return run;
  }

  private startTransfer(surfaceId: string, kind: Transfer["kind"], name: string): Transfer {
    const t: Transfer = { id: this.nextTransfer++, kind, name, status: "running" };
    const running = this.transfers(surfaceId).filter((x) => x.status === "running");
    this.fileTransfers.set(surfaceId, [...running, t]);
    this.emit(surfaceId, "transfer");
    return t;
  }

  private settle(surfaceId: string, t: Transfer, error?: unknown): void {
    const list = this.transfers(surfaceId);
    const settled: Transfer =
      error === undefined
        ? { ...t, status: "done" }
        : { ...t, status: "failed", error: error instanceof Error ? error.message : String(error) };
    if (!list.some((x) => x.id === t.id)) return;
    this.fileTransfers.set(
      surfaceId,
      list.map((x) => (x.id === t.id ? settled : x)),
    );
    this.emit(surfaceId, "transfer");
  }

  private lastRefusal(surfaceId: string): WriteRefusal | undefined {
    return this.client.refusals.filter((r) => r.surfaceId === surfaceId).at(-1);
  }

  private process(message: Record<string, unknown>): void {
    this.errors.push(
      ...this.processor.processMessagesWithErrors([{ version: A2UI_VERSION, ...message }]),
    );
  }

  private create(surfaceId: string): void {
    const s = this.client.surface(surfaceId);
    if (!s) return;
    if (this.surface(surfaceId)) this.process({ deleteSurface: { surfaceId } });
    this.given.delete(surfaceId);
    this.process({
      createSurface: {
        surfaceId,
        catalogId: s.catalogId,
        ...(s.profile ? { metadata: { extensions: { [PROFILE_KEY]: s.profile } } } : {}),
      },
    });
    if (!this.surface(surfaceId)) return;
    this.components(surfaceId);
    this.data(surfaceId);
    this.emit(surfaceId, "created");
  }

  private components(surfaceId: string): void {
    const s = this.client.surface(surfaceId);
    if (!s || !this.surface(surfaceId) || !s.components.length) return;
    this.process({ updateComponents: { surfaceId, components: structuredClone(s.components) } });
  }

  private data(surfaceId: string): void {
    if (!this.surface(surfaceId)) return;
    const next = this.client.model(surfaceId);
    const changes: [string, unknown][] = [];
    diff(this.given.get(surfaceId) ?? {}, next, "", changes);
    this.given.set(surfaceId, structuredClone(next));
    for (const [path, value] of changes) {
      this.process({
        updateDataModel: {
          surfaceId,
          path,
          ...(value === undefined ? {} : { value: structuredClone(value) }),
        },
      });
    }
  }

  private remove(surfaceId: string): void {
    this.given.delete(surfaceId);
    if (!this.surface(surfaceId)) return;
    this.process({ deleteSurface: { surfaceId } });
    this.emit(surfaceId, "deleted");
  }

  private emit(surfaceId: string, change: MirrorChange): void {
    for (const listener of [...this.listeners]) listener(surfaceId, change);
  }
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === "object" && !Array.isArray(v);

const escapeKey = (key: string) => key.replace(/~/g, "~0").replace(/\//g, "~1");

/** The changes from `prev` to `next` as `[path, value]` (`undefined`: delete the key), going
 * down objects; anything else that differs is replaced whole. */
function diff(prev: unknown, next: unknown, path: string, out: [string, unknown][]): void {
  if (isRecord(prev) && isRecord(next)) {
    for (const key of Object.keys(prev)) {
      if (!Object.hasOwn(next, key)) out.push([`${path}/${escapeKey(key)}`, undefined]);
    }
    for (const key of Object.keys(next)) {
      diff(
        Object.hasOwn(prev, key) ? prev[key] : undefined,
        next[key],
        `${path}/${escapeKey(key)}`,
        out,
      );
    }
    return;
  }
  if (JSON.stringify(prev) !== JSON.stringify(next)) out.push([path || "/", next]);
}
