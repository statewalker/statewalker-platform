// The application's shipped files (core.sdk shipped.ts) from a folder, as the in-process host gives
// them: a part of a file is read without the rest of it.

import { open } from "node:fs/promises";
import { join } from "node:path";
import type { ShippedFetcher } from "@statewalker/core.sdk";

export const shippedIn = (folder: string): ShippedFetcher => ({
  async fetch(input, init) {
    const path = join(folder, new URL(input).pathname);
    const file = await open(path).catch((e: NodeJS.ErrnoException) => {
      if (e.code === "ENOENT" || e.code === "ENOTDIR") return undefined;
      throw e;
    });
    if (!file) return new Response(null, { status: 404 });
    try {
      const range = /^bytes=(\d+)-(\d+)$/.exec(new Headers(init?.headers).get("range") ?? "");
      if (!range) return new Response(new Uint8Array(await file.readFile()));
      const [from, to] = [Number(range[1]), Number(range[2])];
      const bytes = new Uint8Array(to - from + 1);
      const { bytesRead } = await file.read(bytes, 0, bytes.length, from);
      return new Response(bytes.subarray(0, bytesRead), { status: 206 });
    } finally {
      await file.close();
    }
  },
});
