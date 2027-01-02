// The Worker that takes the sound out of one recording, and is then ended (workers.ts loads it from
// src/generated/sound.js, which scripts/build-workers.mjs makes of this file). It asks for the ranges
// of the file it needs, and has no binding and no network.

import { WorkerEntrypoint } from "cloudflare:workers";
import { type FileWorker, working } from "@statewalker/fragment.ocr/ranges-worker";
import { open } from "./containers/index.js";
import { Unreadable } from "./containers/track.js";
import type { PieceHead, SoundAsk, SoundHead } from "./limits.js";
import { pieces } from "./sound.js";

export default class extends WorkerEntrypoint implements FileWorker {
  work(...[ask, size, get, told]: Parameters<FileWorker["work"]>): Promise<void> {
    return working(size, get, told, async (file, send) => {
      try {
        const container = await open(file);
        const { seconds } = container;
        for await (const { samples, ...piece } of pieces(container, (ask as SoundAsk).from)) {
          const head: PieceHead = { ...piece, ...(seconds ? { seconds } : {}) };
          await send(head, new Uint8Array(samples.slice().buffer));
        }
      } catch (e) {
        if (!(e instanceof Unreadable)) throw e;
        const head: SoundHead = { trouble: e.reason, detail: e.detail.slice(0, 300) };
        await send(head);
      }
    });
  }
}
