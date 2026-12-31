import type { View } from "@statewalker/core.sdk";
import { declare } from "@statewalker/core.sdk/schema";
import type { ViewRef } from "@statewalker/core.sdk/views";
import { ID } from "./api.js";

/** What opens a database's file. */
export const SqlEditor = declare(ID).adapter<View<ViewRef>>("editor");
