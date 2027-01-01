// What a query answered, wherever a call of it shows its answer (a chat, a page's `view` block): the
// query, the files it asked and the rows. The rows are those the call got.

import { resultView } from "@statewalker/core.sdk";
import { QuerySql, SQL_RESULT } from "./api.js";
import { nameIn } from "./engine/kinds.js";
import { labelsOf } from "./texts.js";

export const queryResult = resultView(QuerySql, {
  icon: "database",
  data: ["labels"],
  async load(object, ctx, { args }) {
    object.data.title = args.files.map(nameIn).join(", ");
    object.data.labels = await labelsOf(ctx, [
      "query.title",
      "answer.title",
      "answer.none",
      "answer.count",
      "answer.more",
    ]);
  },
  components: () => [{ id: "root", component: SQL_RESULT }],
});
