// The Standard Schema test fragment's runtime half: each command forwards to its server part.

import { adapter, command, defineFragment, forward, via } from "@statewalker/core.kernel";
import { Force, ID, Load, Note, Save, Store } from "./api.ts";

export default defineFragment({
  id: ID,
  title: "Standard Schema",
  contributes: [
    adapter(Store, forward("save", "load", "note", "force")),
    command(Save, via(Store, "save"), { args: ({ name, count }) => [name, count] }),
    command(Load, via(Store, "load")),
    command(Note, via(Store, "note"), { args: ({ text }) => [text] }),
    command(Force, via(Store, "force"), { args: ({ count }) => [count] }),
  ],
});
