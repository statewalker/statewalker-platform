// The fragment's own gateway to its server part, as the runtime. Internal to the fragment.

import { declare } from "@statewalker/core.sdk";
import { ID } from "./api.js";
import type { RecognizerApi } from "./server.js";

export const Recognizer = declare(ID).adapter<RecognizerApi>("recognizer");
