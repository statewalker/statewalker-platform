// What the help says of what the assistant may do. English here; the other languages
// are the sidecar's, under `help.*`.

import type { HelpContribution } from "@statewalker/system.workbench/api";

export const assistantHelp: HelpContribution = {
  topics: [
    {
      id: "approvals",
      group: "assistant",
      order: 30,
      title: "What the assistant may change",
      text: `The assistant works as you: it reaches what you reach, and nothing hidden from you. By default it reads freely, asks before it changes anything, and never does what only an owner may.

When it asks, a dialog says which command it wants to run and what would change:

- **Allow** runs it this once.
- **Allow in this conversation** runs it, and does not ask again about the same command in this chat.
- **Deny** leaves everything as it is. The assistant is told, and goes on without it.

Under **Review** it does not ask and goes on: what it wants to change, by a command or in a file, waits above the message field of the chat. You **accept** or **discard** it, one change at a time or all together, and nothing happens before. A file opens beside the one there is now, with what would change marked; if someone changed it meanwhile, you are asked before it is replaced.

The rules are in **File › Settings… › Agent policy**: Allow, Ask or Block for reading, for writing and for administration, Review too for the last two, and below them for each command alone. The choice for one command wins.

To take back what it did: where the application has git, **Undo** under an answer puts back the files it changed, and the **Checkpoints** of the project in the Git view hold its files as they were before each run, and **Restore** brings them back.`,
      keywords: [
        "approval",
        "approve",
        "allow",
        "deny",
        "block",
        "permission",
        "policy",
        "review",
        "accept",
        "discard",
        "agent",
        "undo",
        "take back",
        "safe",
      ],
    },
  ],
};
