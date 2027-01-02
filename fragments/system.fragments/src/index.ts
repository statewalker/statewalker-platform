// The runtime half (statewalker/statewalker-root#966): the commands on the runtime's own
// `Fragments`, over the repositories the server part reads (./repositories.ts, ./install.ts), and
// a Fragments view per member (./views.ts). The runtime itself holds every change to its owner's
// token, never an agent's; here an agent looks and proposes.

import {
  type Ctx,
  command,
  defineFragment,
  Fragments,
  fail,
  Settings,
  Views,
} from "@statewalker/core.sdk";
import { agentOf } from "@statewalker/core.sdk/access";
import { ProjectFiles } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { Workbench } from "@statewalker/system.workbench/api";
import { confirmed, offerUndo } from "@statewalker/system.workbench/undo";
import {
  AddRepository,
  BlockFragment,
  DismissProposal,
  FRAGMENTS_TYPE,
  FragmentsChanged,
  fragmentsView,
  ID,
  InstallFragments,
  ListFragments,
  ListProposals,
  ListRepositories,
  PlanInstall,
  ProposeFragment,
  PublishRelease,
  REPOSITORIES,
  RemoveFragment,
  RemoveRepository,
  RollBack,
  SearchFragments,
  ShowFragments,
} from "./api.js";
import { fragmentBuilds } from "./building.js";
import {
  callerOf,
  installApproved,
  planInstall,
  publish,
  reasonOf,
  rollBack,
  search,
} from "./install.js";
import { isRemote } from "./names.js";
import {
  addPlace,
  answerLent,
  placesOf,
  removePlace,
  repositoriesWork,
  workOf,
} from "./repositories.js";
import { fragmentsType } from "./views.js";

const whose = (ctx: Ctx) => (ctx.caller ? ctx.runtime.principal({ caller: ctx.caller }).user : "");
const tell = (ctx: Ctx) => void ctx.workspace.publish(FragmentsChanged, {});

/** Drops the proposals to change `ids`: they were. */
const done = async (ctx: Ctx, ids: string[]) => {
  await workOf(ctx.workspace).dismiss(ids);
  tell(ctx);
};

export default defineFragment({
  id: ID,
  title: "Fragments",
  requires: [L10n, ProjectFiles, Views, Workbench, Fragments, Settings],
  settings: { [REPOSITORIES]: [] as string[] },
  answer: answerLent,
  contributes: [
    repositoriesWork(),
    fragmentBuilds(),

    command(ListFragments, async (ctx) => {
      const api = ctx.get(Fragments);
      const fragments = await api.list(callerOf(ctx));
      const failed = api.failed(callerOf(ctx));
      return {
        platform: api.platform,
        installs: api.installs,
        fragments: fragments
          .filter((f) => f.present)
          .map(({ id, title, version, installed }) => ({
            id,
            title,
            ...(version ? { version } : {}),
            own: !installed,
            ...(installed?.origin ? { repository: installed.origin.repository } : {}),
            ...(installed?.origin?.development ? { development: true } : {}),
            ...(installed?.previous ? { previous: installed.previous.version } : {}),
          })),
        blocked: api.blocked(callerOf(ctx)),
        ...(failed ? { failed } : {}),
      };
    }),
    command(ListRepositories, async (ctx) => ({ repositories: await placesOf(ctx) })),
    command(AddRepository, async (ctx, { uri: given, scope, first = false }) => {
      ctx.get(Fragments).checkOwner(callerOf(ctx));
      const uri = given.replace(/\/+$/, "");
      if (isRemote(uri)) {
        const { username, password } = new URL(uri);
        if (username || password)
          return fail(AddRepository, "refused", {
            reason: "An address with a password in it would show it to everyone here",
          });
      }
      const whom = scope ?? (isRemote(uri) ? "user" : "workspace");
      const repositories = await addPlace(ctx, uri, whom, first);
      tell(ctx);
      return { repositories };
    }),
    command(RemoveRepository, async (ctx, { uri, confirm = true }) => {
      ctx.get(Fragments).checkOwner(callerOf(ctx));
      const before = await placesOf(ctx);
      const had = before.find((p) => p.uri === uri);
      if (
        had &&
        confirm &&
        !(await confirmed(ctx, {
          title: await ctx.t("repository.remove.title", "Remove the repository {uri}?", { uri }),
          message: await ctx.t(
            "repository.remove.message",
            "What was installed from it stays, and gets no new versions from there.",
          ),
          undo: true,
          yes: await ctx.t("repository.remove.yes", "Remove Repository"),
        }))
      )
        return { repositories: before };
      const repositories = await removePlace(ctx, uri);
      tell(ctx);
      if (had)
        await offerUndo(
          ctx,
          await ctx.t("repository.removed", "Repository removed: {uri}", { uri }),
          AddRepository,
          {
            uri,
            scope: had.scope,
            first: before.find((p) => p.scope === had.scope)?.uri === uri,
          },
        );
      return { repositories };
    }),

    command(SearchFragments, (ctx, { query, prereleases }) => search(ctx, query, prereleases)),
    command(PlanInstall, async (ctx, { wanted, prereleases }) => {
      const plan = await planInstall(ctx, wanted, prereleases);
      return "unresolved" in plan ? fail(PlanInstall, "unresolved", plan.unresolved) : plan;
    }),
    command(InstallFragments, async (ctx, { wanted, approved, prereleases }) => {
      const installed = await installApproved(ctx, wanted, approved, prereleases);
      await done(ctx, [...installed, ...wanted.map((w) => w.id)]);
      return { installed };
    }),
    command(RemoveFragment, async (ctx, { id, deleteData = false, confirm = true }) => {
      if (confirm) {
        const [, ...along] = await ctx.get(Fragments).leaving(id, callerOf(ctx));
        const answeredBy = whose(ctx);
        const answer = await ctx.get(Workbench).ask({
          ...(answeredBy ? { answeredBy } : {}),
          title: await ctx.t("remove.title", "Remove {id}?", { id }),
          message: [
            along.length &&
              (await ctx.t("remove.along", "What came with it leaves too: {ids}.", {
                ids: along.join(", "),
              })),
            deleteData
              ? await ctx.t("remove.data", "Its data is deleted too, and cannot be brought back.")
              : await ctx.t("remove.message", "Its data stays, for when you install it again."),
          ]
            .filter(Boolean)
            .join(" "),
          choices: [
            { id: "remove", label: await ctx.t("view.remove", "Remove"), variant: "destructive" },
            { id: "cancel", label: await ctx.t("view.cancel", "Cancel") },
          ],
        });
        if (answer.choice !== "remove") return { removed: false };
      }
      try {
        await ctx.get(Fragments).remove(id, { ...callerOf(ctx), deleteData });
      } catch (e) {
        return fail(RemoveFragment, "refused", { reason: reasonOf(e) });
      }
      await done(ctx, [id]);
      return { removed: true };
    }),
    command(RollBack, async (ctx, { id }) => {
      const version = await rollBack(ctx, id);
      tell(ctx);
      return { version };
    }),
    command(BlockFragment, async (ctx, { id, blocked = true }) => {
      try {
        await ctx.get(Fragments).block(id, blocked, callerOf(ctx));
      } catch (e) {
        return fail(BlockFragment, "refused", { reason: reasonOf(e) });
      }
      await done(ctx, blocked ? [id] : []);
      return { blocked: ctx.get(Fragments).blocked(callerOf(ctx)) };
    }),

    command(ProposeFragment, async (ctx, { id, change = "install", range, build, reason }) => {
      const who = ctx.caller ? ctx.runtime.principal({ caller: ctx.caller }) : undefined;
      const proposals = await workOf(ctx.workspace).propose({
        id,
        change,
        ...(range ? { range } : {}),
        ...(build ? { build } : {}),
        reason: reason.trim(),
        by: who ? [who.user, who.agent && agentOf(who.agent).name].filter(Boolean).join(" · ") : "",
        at: Date.now(),
      });
      tell(ctx);
      return { proposals };
    }),
    command(ListProposals, async (ctx) => ({ proposals: await workOf(ctx.workspace).proposals() })),
    command(DismissProposal, async (ctx, { id }) => {
      const proposals = await workOf(ctx.workspace).dismiss([id]);
      tell(ctx);
      return { proposals };
    }),

    command(PublishRelease, async (ctx, { from, to, id, version }) => {
      const refuse = (reason: string) => fail(PublishRelease, "refused", { reason });
      try {
        const published = await publish(ctx, from, to, { id, version });
        tell(ctx);
        return published;
      } catch (e) {
        return refuse(reasonOf(e));
      }
    }),

    command(
      ShowFragments,
      async (ctx) => {
        const user = whose(ctx);
        return {
          surfaceId: await ctx
            .get(Views)
            .open({ id: fragmentsView(user), type: FRAGMENTS_TYPE, params: user ? { user } : {} }),
        };
      },
      { menu: { menu: "settings", icon: "package" } },
    ),
    fragmentsType,
  ],
});
