// The server part of the archive-split fixture, its own module (the `./server` entry).
import { defineServer } from "@statewalker/core.kernel";

export const server = defineServer({ greet: () => "hello from the server part" });
