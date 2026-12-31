// What the help says of Matrix. English here; the other languages are the sidecar's, under
// `help.*`.

import type { HelpContribution } from "@statewalker/system.workbench/api";
import { MATRIX_TYPE, ShowMatrix } from "./api.js";

export const matrixHelp: HelpContribution = {
  groups: [{ id: "machines", title: "Work with other machines", order: 40 }],
  topics: [
    {
      id: "matrix",
      group: "machines",
      order: 30,
      title: "Chat with people on Matrix",
      text: `**Matrix** is an open network for chats between people. Each person has an account on a server, and the servers pass the messages on to each other.

View › Matrix shows the web page of a Matrix client inside this application. Settings › Matrix takes two addresses:

- **Client**: the page to show, such as \`https://chat.example.com\`. Whoever runs your Matrix server can tell you which one to use. The page must allow other sites to show it.
- **Homeserver**: the server of your account, such as \`https://matrix.example.com\`. Leave it empty when the client page knows its own.

You sign in on that page. This application never sees your password.

The Chat view is something else: there you talk to an AI model.`,
      keywords: ["chat", "message", "homeserver", "element", "team", "talk"],
      views: [MATRIX_TYPE],
      commands: [ShowMatrix.id],
    },
  ],
};
