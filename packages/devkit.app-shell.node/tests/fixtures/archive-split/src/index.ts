// The runtime half of the archive-split fixture: no server code and no version (ADR
// fragment-declaration-api, amendment of 2026-12-21); its server part is the `./server` entry.
import { defineFragment } from "@statewalker/core.kernel";

export default defineFragment({ id: "org.example.split", title: "Split", contributes: [] });
