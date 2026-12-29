// An application's shipped files (core.sdk shipped.ts) inside workerd: read at once from the folder a
// test wrote, which is in workerd's own temporary folder and is seen by no other object, then served
// from memory.

import { readdirSync, readFileSync } from "node:fs";
import type { ShippedFetcher } from "@statewalker/core.sdk";

function filesIn(folder: string, at = "", files = new Map<string, Uint8Array<ArrayBuffer>>()) {
  for (const entry of readdirSync(`${folder}${at}`, { withFileTypes: true })) {
    const path = `${at}/${entry.name}`;
    if (entry.isDirectory()) filesIn(folder, path, files);
    else files.set(path, new Uint8Array(readFileSync(`${folder}${path}`)));
  }
  return files;
}

export function shippedIn(folder: string): ShippedFetcher {
  const files = filesIn(folder);
  return {
    async fetch(input, init) {
      const bytes = files.get(new URL(input).pathname);
      if (!bytes) return new Response(null, { status: 404 });
      const range = /^bytes=(\d+)-(\d+)$/.exec(new Headers(init?.headers).get("range") ?? "");
      return range
        ? new Response(bytes.slice(Number(range[1]), Number(range[2]) + 1), { status: 206 })
        : new Response(bytes);
    },
  };
}
