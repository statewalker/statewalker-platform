// The Sites view, one per member (`params.user`): a row for each site they may read, with its most
// urgent state and one button for it, and New Site. All else is in the explorer's menu on the
// site's files. A viewer's page only reads: the runtime refuses every action of a view there, so
// their rows have no buttons.

import { Access, type Ctx, viewType } from "@statewalker/core.sdk";
import { act, bind, column, list, row, text } from "@statewalker/core.sdk/a2ui";
import { OpenResource } from "@statewalker/system.files/api";
import { CancelJob } from "@statewalker/system.jobs/api";
import { Workbench } from "@statewalker/system.workbench/api";
import { NewSite, SITES_TYPE, SitesChanged, WriteSite } from "./api.js";
import { whose } from "./commands.js";
import { CONTENTS } from "./contents.js";
import { overview, type SiteLine } from "./overview.js";
import { sayIn } from "./sites.js";
import type { Say } from "./texts.js";

/** What a member may do here now; undefined once they are no longer one. */
function memberOf(ctx: Ctx, user: string) {
  if (!user) return { level: "admin" as const, may: () => "admin" as const };
  try {
    const { level } = ctx.runtime.member(user);
    return { level, may: ctx.get(Access).ofMember?.(user) ?? (() => level) };
  } catch {
    return undefined;
  }
}

const detailOf = (say: Say, site: SiteLine) =>
  say(site.state === "writing" && !site.page ? "view.starting" : `view.${site.state}`, {
    page: site.page,
    at: site.at,
    pages: site.pages,
    count: site.state === "failed" ? site.failed : site.waiting,
  });

/** The one button of a site's row: the member's next step. */
function buttonOf(say: Say, site: SiteLine): { label: string; go: string; at: string }[] {
  if (["writing", "measuring"].includes(site.state))
    return site.job ? [{ label: say("view.stop"), go: "stop", at: site.job }] : [];
  if (site.writable && (site.failed || site.waiting))
    return [{ label: say(site.failed ? "view.again" : "view.write"), go: "write", at: site.uri }];
  return site.report ? [{ label: say("notice.report"), go: "open", at: site.report }] : [];
}

export const sitesType = viewType({
  type: SITES_TYPE,
  title: "Sites",
  icon: "library",
  place: { zone: "side" },
  on: [SitesChanged],
  data: ["labels", "make", "sites", "none", "status"],
  async load({ data, params }, ctx) {
    const user = String(params?.user ?? "");
    const say = await sayIn(ctx.workspace);
    const member = memberOf(ctx, user);
    const acts = !!member && member.level !== "read";
    const sites = member
      ? await overview(ctx.workspace, {
          may: member.may,
          stops: (starter) => member.level === "admin" || starter === user,
        })
      : [];
    data.labels = { new: say("view.new") };
    data.make = acts ? [{}] : [];
    data.sites = sites.map((site) => ({
      open: acts ? [{ title: site.title, uri: `${site.uri}/${CONTENTS}` }] : [],
      name: acts ? [] : [{ title: site.title }],
      detail: detailOf(say, site),
      next: acts ? buttonOf(say, site) : [],
    }));
    data.none = sites.length ? "" : say(acts ? "view.none" : "view.none.read");
    data.status ??= "";
  },
  components: () => [
    column("root", ["make", "none", "sites", "status"]),
    list("make", "new", "/make"),
    ...act("new", bind("/labels/new"), "new"),
    text("none", bind("/none"), "caption"),
    list("sites", "site", "/sites"),
    column("site", ["head", "detail"]),
    row("head", ["open", "name", "next"], { justify: "spaceBetween" }),
    list("open", "title", "open"),
    ...act("title", bind("title"), "open", { at: bind("uri") }, "borderless"),
    list("name", "plain", "name"),
    text("plain", bind("title")),
    list("next", "go", "next"),
    ...act("go", bind("label"), "go", { go: bind("go"), at: bind("at") }),
    text("detail", bind("detail"), "caption"),
    text("status", bind("/status"), "caption"),
  ],
  actions: {
    /** Asks for the new site's name and files in the workbench's dialog, WITHOUT waiting for the
     * answers: a view does nothing else while an action of it runs. */
    async new({ ctx }) {
      const user = whose(ctx);
      void ctx
        .command(NewSite)
        .settle({})
        .then((r) => {
          if (!("value" in r))
            ctx.get(Workbench).notify("error", r.error.message, user ? { user } : {});
        });
    },
    async open({ object, input, ctx }) {
      const r = await ctx.command(OpenResource).settle({ uri: String(input.at) });
      object.data.status = "value" in r ? "" : r.error.message;
    },
    async go({ object, input, ctx }) {
      const at = String(input.at);
      const r =
        input.go === "stop"
          ? await ctx.command(CancelJob).settle({ job: at })
          : input.go === "write"
            ? await ctx.command(WriteSite).settle({ uri: at })
            : await ctx.command(OpenResource).settle({ uri: at });
      object.data.status = "value" in r ? "" : r.error.message;
    },
  },
});
