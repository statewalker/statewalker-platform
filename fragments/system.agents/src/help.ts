// What the help says of the model that answers. English here; the other languages
// are the sidecar's, under `help.*`.

import type { HelpContribution } from "@statewalker/system.workbench/api";
import {
  ClearProviderKey,
  MODEL_KEY_TYPE,
  SetProviderKey,
  ShowModelUsage,
  USAGE_TYPE,
} from "./api.js";

export const agentsHelp: HelpContribution = {
  groups: [{ id: "assistant", title: "Assistant", order: 22 }],
  topics: [
    {
      id: "model",
      group: "assistant",
      order: 20,
      title: "Choose a model and give its key",
      text: `The assistant, the wiki and the reports answer with one model. The owner of the workspace chooses it, for everyone.

1. Open **File › Settings…** and choose **Agents' model**.
2. Choose the **Provider**: the Claude API, or any service that speaks OpenAI's protocol, a model on your own machine too.
3. Give the **Endpoint** and the **Model** where the provider needs them. The Claude API works with both left empty.
4. Press the button beside **Key** and paste the key the provider gave you. It is kept in your vault, and nobody here can read it.

The provider counts what the model reads and writes in tokens, and asks money for them. **Monthly limit** stops the agents when a month's tokens reach it. **Settings › Model Usage** tells who used how many, and for what.`,
      keywords: [
        "api key",
        "model key",
        "llm",
        "ai",
        "claude",
        "openai",
        "provider",
        "endpoint",
        "token",
        "cost",
        "price",
        "limit",
      ],
      views: [USAGE_TYPE, MODEL_KEY_TYPE],
      commands: [ShowModelUsage.id, SetProviderKey.id, ClearProviderKey.id],
    },
  ],
};
