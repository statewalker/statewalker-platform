// The Valibot-only fragment's runtime half.

import { adapter, command, defineFragment, forward, via } from "@statewalker/core.kernel";
import { Add, ID, Total } from "./api.ts";

export default defineFragment({
  id: ID,
  title: "Valibot only",
  contributes: [
    adapter(Total, forward("add")),
    command(Add, via(Total, "add"), { args: ({ by }) => [by] }),
  ],
});
