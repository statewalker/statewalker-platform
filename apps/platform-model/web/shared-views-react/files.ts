// COPIED from statewalker-shared packages/shared-views-react/src/files.ts at 9dc9573 (NOTES.md §13).
// The profile's client functions `openFile` and `uploadFile`: a Button whose action is
// `{ functionCall: { call: "openFile" | "uploadFile", args } }` runs them in the renderer. The bytes
// never travel in A2UI frames: the host moves them (over its own transfer streams) through the
// `FileFunctions` it gives the mirror. This module holds their catalog entries and the checks a
// pick passes before anything is uploaded.

import { Catalog, type DataContext, type FunctionImplementation } from "@a2ui/web_core";
import type { JsonObject } from "../../src/views/shared-views/index.ts";

/** A file the host opened: its name, MIME type and bytes. */
export interface OpenedFile {
  name: string;
  type: string;
  size?: number;
  content: Blob | AsyncIterable<Uint8Array>;
}

/** What an upload of one file asks the host. */
export interface UploadRequest {
  surfaceId: string;
  /** The data path the uploadFile call names: the draft the staged files are written to. */
  field: string;
  name: string;
  type: string;
  size: number;
}

/** The host's side of the file functions. */
export interface FileFunctions {
  /** Opens a file a surface names by its URI. */
  openFile(request: { surfaceId: string; uri: string }): Promise<OpenedFile>;
  /** Stages one picked file; resolves what the draft holds for it (`{ upload, name, size, type }`
   * for the FSM engine). */
  uploadFile(request: UploadRequest, content: Blob): Promise<JsonObject>;
  /** Lets the person pick files (default: the browser's file chooser). */
  pickFiles?(options: { accept?: string[]; multiple: boolean }): Promise<File[]>;
}

/** The arguments of an uploadFile call. */
export interface UploadArgs {
  field: string;
  maxFiles?: number;
  maxSize?: number;
  accept?: string[];
}

/** What runs the functions for a surface (the mirror). */
export interface FileRunner {
  openFile(surfaceId: string, args: { uri: string }): Promise<void>;
  uploadFile(surfaceId: string, args: UploadArgs): Promise<void>;
}

/** The catalog document entries of the two functions (A2UI 1.0 function definitions). */
const FUNCTIONS_DOCUMENT = {
  catalogId: "https://statewalker.dev/a2ui/views/v1/files.json",
  protocolVersion: "1.0",
  functions: {
    openFile: {
      type: "object",
      description: "Opens a file the surface names by its URI: the renderer previews it.",
      returnType: "void",
      properties: {
        "@call": { const: "openFile" },
        args: {
          type: "object",
          properties: {
            uri: { type: "string", description: "The file's URI." },
            range: {
              type: "object",
              properties: { start: { type: "integer" }, length: { type: "integer" } },
            },
          },
          required: ["uri"],
        },
      },
      required: ["@call", "args"],
    },
    uploadFile: {
      type: "object",
      description:
        "Lets the person pick files, stages each with the host, and writes the staged files to the draft at `field`.",
      returnType: "void",
      properties: {
        "@call": { const: "uploadFile" },
        args: {
          type: "object",
          properties: {
            field: { type: "string", description: "The data path of the draft." },
            maxFiles: { type: "integer" },
            maxSize: { type: "number", description: "Bytes per file." },
            accept: { type: "array", items: { type: "string" } },
          },
          required: ["field"],
        },
      },
      required: ["@call", "args"],
    },
  },
};

/** The two functions' implementations, run by `runner`; a call outside a surface does nothing. */
export function fileFunctions(runner: FileRunner): FunctionImplementation[] {
  const apis = Catalog.fromJson(FUNCTIONS_DOCUMENT).functions;
  const surfaceOf = (context: DataContext) => context.surface?.id;
  const impl = (
    name: "openFile" | "uploadFile",
    run: (surfaceId: string, args: Record<string, unknown>) => Promise<void>,
  ): FunctionImplementation => {
    const api = apis.get(name);
    if (!api) throw new Error(`no catalog entry for ${name}`);
    return {
      ...api,
      requiresUserActivation: true,
      execute(args, context) {
        const surfaceId = surfaceOf(context);
        if (surfaceId !== undefined) void run(surfaceId, args);
        return undefined;
      },
    };
  };
  return [
    impl("openFile", (surfaceId, args) => runner.openFile(surfaceId, { uri: String(args.uri) })),
    impl("uploadFile", (surfaceId, args) =>
      runner.uploadFile(surfaceId, {
        field: String(args.field),
        ...(typeof args.maxFiles === "number" ? { maxFiles: args.maxFiles } : {}),
        ...(typeof args.maxSize === "number" ? { maxSize: args.maxSize } : {}),
        ...(Array.isArray(args.accept) ? { accept: args.accept.map(String) } : {}),
      }),
    ),
  ];
}

export const formatSize = (size: number) =>
  size < 1024
    ? `${size} B`
    : size < 1048576
      ? `${(size / 1024).toFixed(1)} KiB`
      : `${(size / 1048576).toFixed(1)} MiB`;

/** Whether a file fits an `accept` list: a MIME type, `type/*`, or an extension `.ext`. */
export function accepts(accept: string[] | undefined, file: { name: string; type: string }) {
  if (!accept?.length) return true;
  const name = file.name.toLowerCase();
  const type = file.type.toLowerCase();
  return accept.some((raw) => {
    const a = raw.trim().toLowerCase();
    if (a.startsWith(".")) return name.endsWith(a);
    if (a.endsWith("/*")) return type.startsWith(a.slice(0, -1));
    return type === a;
  });
}

/** Why a pick may not be uploaded under the call's limits (undefined: it may). */
export function pickProblem(files: File[], args: UploadArgs): string | undefined {
  if (args.maxFiles !== undefined && files.length > args.maxFiles) {
    return `at most ${args.maxFiles} file${args.maxFiles === 1 ? "" : "s"}`;
  }
  for (const f of files) {
    if (args.maxSize !== undefined && f.size > args.maxSize) {
      return `${f.name} is larger than ${formatSize(args.maxSize)}`;
    }
    if (!accepts(args.accept, f)) return `${f.name} is not accepted (${args.accept?.join(", ")})`;
  }
  return undefined;
}

/** The browser's file chooser: a hidden file input, clicked while the click that called the
 * function still counts as the person's. Resolves the picked files, or none when cancelled. */
export function browserPickFiles(options: {
  accept?: string[];
  multiple: boolean;
}): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.multiple = options.multiple;
    if (options.accept?.length) input.accept = options.accept.join(",");
    input.addEventListener("change", () => resolve([...(input.files ?? [])]), { once: true });
    input.addEventListener("cancel", () => resolve([]), { once: true });
    input.click();
  });
}

/** An opened file's bytes as a Blob of its type. */
export async function toBlob(file: OpenedFile): Promise<Blob> {
  if (file.content instanceof Blob) {
    return file.content.type === file.type
      ? file.content
      : new Blob([file.content], { type: file.type });
  }
  const parts: Uint8Array[] = [];
  for await (const chunk of file.content) parts.push(chunk);
  return new Blob(parts as BlobPart[], { type: file.type });
}
