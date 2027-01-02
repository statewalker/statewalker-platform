// The comparison's view: a member's own, one per pair of versions. Its data names the two sides,
// never their text: the page asks for it as its member (`ReadSide`), and again when `rev` changes,
// which a change to the file makes, and what its source tells of it (a commit moves `HEAD`).

import { type Ctx, changeWhen, command, nameOf, Views, viewType } from "@statewalker/core.sdk";
import { FileInfoChanged } from "@statewalker/system.files/api";
import { Workbench } from "@statewalker/system.workbench/api";
import { COMPARISON, COMPARISON_TYPE, Compare, ReadSide, type Side } from "./api.js";
import { LABELS } from "./labels.js";
import { readSide } from "./sides.js";

interface Params {
  user?: string;
  /** The file compared: a change to it reads the view again. */
  uri: string;
  before: Side;
  after: Side;
}

/** A view's id of its own for each member and pair. */
const viewId = ({ user = "", before, after }: Params) =>
  `compare-${[user, ...[before, after].flatMap((s) => [s.uri, s.source ?? "", s.version ?? ""])]
    .map(encodeURIComponent)
    .join("~")}`;

export const userOf = (ctx: Ctx) =>
  ctx.caller ? ctx.runtime.principal({ caller: ctx.caller }).user : undefined;

export const views = () => [
  viewType({
    type: COMPARISON_TYPE,
    title: "Compare",
    icon: "columns-2",
    place: { zone: "main" },
    data: ["title", "before", "after", "rev", "labels"],
    async load(object, ctx) {
      const { before, after } = object.params as unknown as Params;
      // the versions too: two comparisons of one file are told apart
      const now = await ctx.t("compare.now", LABELS["compare.now"]);
      const pair = [before, after].map((side) => side.label ?? now).join(" ↔ ");
      object.data.title = `${object.data.title ?? "Compare"}: ${nameOf(after.uri)} (${pair})`;
      object.data.before = before;
      object.data.after = after;
      object.data.rev = Number(object.data.rev ?? 0) + 1;
      object.data.labels = Object.fromEntries(
        await Promise.all(
          Object.entries(LABELS).map(async ([key, english]) => [
            key,
            // `{count}` is the page's to fill
            await ctx.t(key, english, { count: "{count}" }),
          ]),
        ),
      );
    },
    watches: (object, uri) => {
      const { before, after } = object.params as unknown as Params;
      return uri === before.uri || uri === after.uri;
    },
    on: [
      changeWhen(FileInfoChanged, ({ uris }, params) => {
        const { before, after } = params as unknown as Params;
        return uris.some((uri) =>
          [before, after].some((s) => s.version && (s.uri === uri || s.uri.startsWith(`${uri}/`))),
        );
      }),
    ],
    components: () => [{ id: "root", component: COMPARISON }],
  }),
  command(ReadSide, (scope, { side }) => readSide(scope, side)),
  command(Compare, async (scope, { before, after, page }) => {
    // both must be the caller's to read before a view is opened for them
    await Promise.all([readSide(scope, before), readSide(scope, after)]);
    const user = userOf(scope);
    const params: Params = { ...(user ? { user } : {}), uri: after.uri, before, after };
    const id = viewId(params);
    const surfaceId = await scope
      .get(Views)
      .open({ id, type: COMPARISON_TYPE, params: params as never });
    scope.get(Workbench).focusOutput({ surfaceId }, { user, page });
    return { surfaceId };
  }),
];
