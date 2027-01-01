// The Fragments view, one per member (`params.user`): what this workspace runs, what the
// repositories have, and the consent to an install, which shows every release it brings and what
// each may do. An owner's has the actions; everyone else's shows the lists.

import { type CommandToken, type Ctx, viewType } from "@statewalker/core.sdk";
import { act, bind, column, field, list, row, text } from "@statewalker/core.sdk/a2ui";
import { ListFiles } from "@statewalker/system.files/api";
import { Workbench } from "@statewalker/system.workbench/api";
import {
  AddRepository,
  DismissProposal,
  FRAGMENTS_TYPE,
  FragmentStart,
  FragmentsChanged,
  InstallFragments,
  ListFragments,
  ListProposals,
  ListRepositories,
  PlanInstall,
  type PlannedRelease,
  RemoveFragment,
  RemoveRepository,
  RollBack,
  SearchFragments,
} from "./api.js";
import { giving } from "./giving.js";

/** Whether the member of the view changes what is here; the runtime decides again. */
function owns(ctx: Ctx, user: string): boolean {
  if (!user) return true; // the runtime's own view
  try {
    return ctx.runtime.member(user).level === "admin";
  } catch {
    return false;
  }
}

const labelsOf = async (ctx: Ctx) => ({
  search: await ctx.t("view.search", "Search the repositories"),
  find: await ctx.t("view.find", "Search"),
  review: await ctx.t("view.review", "Review"),
  dismiss: await ctx.t("view.dismiss", "Dismiss"),
  install: await ctx.t("view.install", "Install"),
  cancel: await ctx.t("view.cancel", "Cancel"),
  remove: await ctx.t("view.remove", "Remove"),
  rollback: await ctx.t("view.rollback", "Go back"),
  add: await ctx.t("view.add", "Add"),
  repository: await ctx.t("view.repository", "Address or folder of a repository"),
  repositories: await ctx.t("view.repositories", "Repositories"),
  folder: await ctx.t("view.folder", "Choose a folder…"),
  start: await ctx.t("view.new", "New…"),
});

const joined = (...parts: (string | undefined | false)[]) => parts.filter(Boolean).join(" · ");
const megabytes = (bytes: number) => `${Math.max(0.01, bytes / 1e6).toFixed(2)} MB`;

/** What the owner reads of one release before it is installed. */
async function lineOf(ctx: Ctx, r: PlannedRelease) {
  const { bindings, page, network, adminCommands, agentCommands, fragments } = r.permissions;
  const some = (names: string[] | undefined) => !!names?.length;
  const names = (all: string[] | undefined) => ({ names: (all ?? []).join(", ") });
  return {
    title: joined(
      r.title,
      r.from ? `${r.from} → ${r.version}` : r.version,
      r.requiredBy.length > 0 &&
        (await ctx.t("plan.needed", "needed by {names}", { names: r.requiredBy.join(", ") })),
    ),
    detail: joined(r.id, r.repository, r.commit.slice(0, 12), megabytes(r.size)),
    description: r.description,
    enforced: await ctx.t("plan.enforced", "The host gives it: {names}", {
      names: bindings.length ? bindings.join(", ") : await ctx.t("plan.nothing", "nothing special"),
    }),
    page: page
      ? await ctx.t(
          "plan.page",
          "Where the application allows it, its own views run in your page as you: that code reaches all your workspaces, not only this one.",
        )
      : "",
    claims: network
      ? joined(
          await ctx.t("plan.claims", "Its publisher says"),
          some(network)
            ? await ctx.t("plan.network", "it talks to {names}", names(network))
            : await ctx.t("plan.offline", "it uses no network"),
          some(fragments) && (await ctx.t("plan.fragments", "it uses {names}", names(fragments))),
          some(adminCommands) &&
            (await ctx.t(
              "plan.admin",
              "its commands for administrators: {names}",
              names(adminCommands),
            )),
          some(agentCommands) &&
            (await ctx.t("plan.agents", "its commands for agents: {names}", names(agentCommands))),
        )
      : await ctx.t("plan.silent", "Its publisher does not say what it does."),
    adds: r.adds.length
      ? await ctx.t("plan.adds", "New in this version: {names}", { names: r.adds.join(", ") })
      : "",
  };
}

export const fragmentsType = viewType({
  type: FRAGMENTS_TYPE,
  title: "Fragments",
  icon: "package",
  on: [FragmentsChanged],
  fields: ["query", "uri"],
  data: [
    "labels",
    "intro",
    "plan",
    "asked",
    "approved",
    "proposed",
    "found",
    "installed",
    "own",
    "ownOpen",
    "ownFold",
    "ownList",
    "start",
    "places",
    "form",
    "status",
    "failed",
  ],
  async load({ data, fields, params }, ctx) {
    const admin = owns(ctx, String(params?.user ?? ""));
    const { fragments, installs, failed } = await ctx.command(ListFragments)({});
    const { proposals } = await ctx.command(ListProposals)({});
    const { repositories } = await ctx.command(ListRepositories)({});
    const may = admin && installs === "on";
    data.labels = await labelsOf(ctx);
    data.intro = await {
      on: () => ctx.t("view.intro", "What this workspace runs, and what its repositories offer."),
      off: () =>
        ctx.t(
          "view.off",
          "Installing is off on this server: a fragment here could read the server's files and keys. The server's operator turns it on with STATEWALKER_INSTALLS=on in its environment.",
        ),
      none: () =>
        ctx.t(
          "view.fixed",
          "This host runs only the fragments it was built with: nothing can be installed here.",
        ),
    }[installs]();
    data.failed = failed
      ? await ctx.t("view.failed", "The last change was not made: {reason}", { reason: failed })
      : "";
    data.plan ??= [];
    data.asked ??= [];
    data.approved ??= [];
    data.found ??= [];
    data.proposed = await Promise.all(
      proposals.map(async ({ id, change, range = "", build = "", reason, by }) => ({
        id,
        range,
        build,
        change,
        title:
          change === "remove"
            ? await ctx.t("proposal.remove", "Remove {id}", { id })
            : await ctx.t("proposal.install", "Install {id}", { id }),
        detail: joined(
          build && (await ctx.t("proposal.build", "each new build of {build}", { build })),
          reason,
          by,
        ),
        may: admin ? [{ id, range, build, change }] : [],
      })),
    );
    // a fragment's translations come as one of their own: nothing to tell a person apart
    const own = fragments.filter((f) => f.own && !f.id.endsWith(".l10n"));
    const development = await ctx.t("view.development", "development build");
    data.installed = fragments
      .filter((f) => !f.own)
      .map((f) => ({
        title: joined(f.title, f.version, f.development && development),
        detail: joined(f.id, f.repository),
        may: may ? [{ id: f.id }] : [],
        back: may && f.previous ? [{ id: f.id }] : [],
      }));
    data.own = await ctx.t("view.own", "Fragments that come with the application: {count}", {
      count: own.length,
    });
    data.ownOpen ??= false;
    data.ownFold = data.ownOpen
      ? await ctx.t("view.own.hide", "Hide them")
      : await ctx.t("view.own.show", "Show them");
    data.ownList = data.ownOpen ? await giving(ctx, own) : [];
    data.start =
      admin && installs !== "none" && ctx.workspace.registry.has(FragmentStart.id) ? [{}] : [];
    data.places = repositories.map(({ uri, scope }) => ({
      uri,
      may: admin && scope !== "application" ? [{ uri }] : [],
    }));
    data.form = admin ? [{}] : [];
    data.status ??= "";
    fields.query ??= "";
    fields.uri ??= "";
  },
  components: () => [
    column("root", [
      "heading",
      "intro",
      "plan",
      "status",
      "failed",
      "proposed",
      "searching",
      "found",
      "installed",
      "ownRow",
      "ownList",
      "placesTitle",
      "places",
      "form",
    ]),
    row("heading", ["title", "start"], { justify: "spaceBetween" }),
    text("title", bind("/title"), "h4"),
    list("start", "starting", "/start"),
    row("starting", ["new"]),
    ...act("new", bind("/labels/start"), "start"),
    text("intro", bind("/intro"), "caption"),
    text("status", bind("/status"), "caption"),
    text("failed", bind("/failed")),

    // the consent: every release, then one answer for all of them
    list("plan", "consent", "/plan"),
    column("consent", ["question", "warning", "development", "releases", "answers"]),
    { ...text("question", bind("question"), "h4"), focus: true },
    text("warning", bind("warning")),
    text("development", bind("development")),
    list("releases", "release", "releases"),
    column("release", [
      "releaseTitle",
      "releaseDescription",
      "releaseDetail",
      "releaseAdds",
      "releaseEnforced",
      "releasePage",
      "releaseClaims",
    ]),
    text("releaseTitle", bind("title")),
    text("releaseDescription", bind("description"), "caption"),
    text("releaseDetail", bind("detail"), "caption"),
    text("releaseAdds", bind("adds")),
    text("releaseEnforced", bind("enforced"), "caption"),
    text("releasePage", bind("page")),
    text("releaseClaims", bind("claims"), "caption"),
    row("answers", ["install", "cancel"]),
    ...act("install", bind("/labels/install"), "install", {}, "primary"),
    ...act("cancel", bind("/labels/cancel"), "cancel"),

    list("proposed", "proposal", "/proposed"),
    row("proposal", ["proposalText", "proposalMay"]),
    column("proposalText", ["proposalTitle", "proposalDetail"]),
    text("proposalTitle", bind("title")),
    text("proposalDetail", bind("detail"), "caption"),
    list("proposalMay", "proposalActs", "may"),
    row("proposalActs", ["accept", "dismiss"]),
    ...act("accept", bind("/labels/review"), "accept", {
      id: bind("id"),
      range: bind("range"),
      build: bind("build"),
      change: bind("change"),
    }),
    ...act("dismiss", bind("/labels/dismiss"), "dismiss", { id: bind("id") }),

    row("searching", ["query", "search"], { align: "end" }),
    field("query", bind("/labels/search"), bind("/query")),
    ...act("search", bind("/labels/find"), "search"),
    list("found", "offer", "/found"),
    row("offer", ["offerText", "offerMay"]),
    column("offerText", ["offerTitle", "offerDescription", "offerDetail"]),
    text("offerTitle", bind("title")),
    text("offerDescription", bind("description"), "caption"),
    text("offerDetail", bind("detail"), "caption"),
    list("offerMay", "offerActs", "may"),
    row("offerActs", ["review"]),
    ...act("review", bind("/labels/review"), "review", { id: bind("id") }),

    list("installed", "fragment", "/installed"),
    row("fragment", ["fragmentText", "fragmentBack", "fragmentMay"]),
    column("fragmentText", ["fragmentTitle", "fragmentDetail"]),
    text("fragmentTitle", bind("title")),
    text("fragmentDetail", bind("detail"), "caption"),
    list("fragmentBack", "fragmentBackActs", "back"),
    row("fragmentBackActs", ["rollback"]),
    ...act("rollback", bind("/labels/rollback"), "rollback", { id: bind("id") }),
    list("fragmentMay", "fragmentActs", "may"),
    row("fragmentActs", ["remove"]),
    ...act("remove", bind("/labels/remove"), "remove", { id: bind("id") }),
    row("ownRow", ["own", "fold"]),
    text("own", bind("/own"), "caption"),
    ...act("fold", bind("/ownFold"), "fold"),
    list("ownList", "ownFragment", "/ownList"),
    column("ownFragment", ["ownTitle", "ownGives", "ownId"]),
    text("ownTitle", bind("title")),
    text("ownGives", bind("description"), "caption"),
    text("ownId", bind("detail"), "caption"),

    text("placesTitle", bind("/labels/repositories"), "h5"),
    list("places", "place", "/places"),
    row("place", ["placeUri", "placeMay"]),
    text("placeUri", bind("uri")),
    list("placeMay", "placeActs", "may"),
    row("placeActs", ["forget"]),
    ...act("forget", bind("/labels/remove"), "forget", { uri: bind("uri") }),
    list("form", "adding", "/form"),
    row("adding", ["uri", "add", "folder"], { align: "end" }),
    field("uri", bind("/labels/repository"), bind("/uri")),
    ...act("add", bind("/labels/add"), "add"),
    ...act("folder", bind("/labels/folder"), "folder"),
  ],
  actions: {
    async search({ object, ctx }) {
      const { fragments, problems } = await ctx.command(SearchFragments)({
        query: String(object.fields.query ?? ""),
      });
      const { fragments: here, installs } = await ctx.command(ListFragments)({});
      const known = new Set(here.map((f) => f.id));
      const may = object.data.form as unknown[];
      // what the application came with is looked through too: it is here to be used
      const words = String(object.fields.query ?? "")
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean);
      const mine = await giving(
        ctx,
        here.filter((f) => f.own),
      );
      const own = mine.filter(({ said }) => words.length && words.every((w) => said.includes(w)));
      const comes = await ctx.t("offer.own", "comes with the application");
      const offered = await Promise.all(
        fragments.map(async (f) => ({
          title: joined(
            f.title,
            f.version,
            f.installed &&
              (await ctx.t("offer.here", "{version} is here", { version: f.installed })),
          ),
          description: f.description,
          detail: joined(f.id, f.repository),
          may:
            may.length &&
            installs === "on" &&
            f.version !== f.installed &&
            (f.installed || !known.has(f.id))
              ? [{ id: f.id }]
              : [],
        })),
      );
      object.data.found = [
        ...own.map(({ title, description, detail }) => ({
          title: joined(title, comes),
          description,
          detail,
          may: [],
        })),
        ...offered,
      ];
      const passed = problems.map((p) => `${p.repository}: ${p.message}`).join("; ");
      object.data.status = joined(
        !own.length && !fragments.length && (await ctx.t("offer.none", "Nothing found.")),
        passed && (await ctx.t("offer.passed", "Passed over: {passed}", { passed })),
      );
    },
    review: ({ object, input, ctx }) => review(ctx, object.data, [{ id: String(input.id) }]),
    async accept({ object, input, ctx }) {
      const id = String(input.id);
      if (input.change === "remove") {
        const r = await ctx.command(RemoveFragment).settle({ id });
        object.data.status = "value" in r ? "" : r.error.message;
      } else
        await review(ctx, object.data, [
          {
            id,
            ...(input.range ? { range: String(input.range) } : {}),
            ...(input.build ? { build: String(input.build) } : {}),
          },
        ]);
    },
    async dismiss({ input, ctx }) {
      await ctx.command(DismissProposal)({ id: String(input.id) });
    },
    async install({ object, ctx }) {
      const { data } = object;
      const r = await ctx.command(InstallFragments).settle({
        wanted: data.asked as { id: string }[],
        approved: data.approved as { id: string; version: string; manifest: string }[],
      });
      close(data);
      data.found = [];
      data.status =
        "value" in r
          ? await ctx.t("status.installed", "Installed: {ids}", {
              ids: r.value.installed.join(", "),
            })
          : r.error.message;
    },
    async cancel({ object }) {
      close(object.data);
    },
    async remove({ object, input, ctx }) {
      const id = String(input.id);
      const r = await ctx.command(RemoveFragment).settle({ id });
      if (!("value" in r)) object.data.status = r.error.message;
      else if (r.value.removed)
        object.data.status = await ctx.t("status.removed", "Removed: {id}", { id });
    },
    async rollback({ object, input, ctx }) {
      const id = String(input.id);
      const r = await ctx.command(RollBack).settle({ id });
      object.data.status =
        "value" in r
          ? await ctx.t("status.back", "{id} is at {version} again", { id, ...r.value })
          : r.error.message;
    },
    async add({ object, ctx }) {
      const uri = String(object.fields.uri ?? "").trim();
      if (!/^(https?|resource):\/\/\S+$/.test(uri)) {
        object.data.status = await ctx.t(
          "add.address",
          "Write the address of a git repository (https://…), or choose a folder of this workspace.",
        );
        return;
      }
      const r = await ctx.command(AddRepository).settle({ uri });
      object.data.status = "value" in r ? "" : r.error.message;
      if ("value" in r) object.fields.uri = "";
    },
    /** Asks for a folder of the workspace, and puts its address in the field. */
    async folder({ object, ctx }) {
      const folders = await foldersOf(ctx);
      if (!folders.length) {
        object.data.status = await ctx.t("add.no-folder", "This workspace has no folder yet.");
        return;
      }
      const user = String(object.params?.user ?? "");
      const { choice, values } = await ctx.get(Workbench).ask({
        ...(user ? { answeredBy: user } : {}),
        title: await ctx.t("add.folder.title", "Add a repository of fragments"),
        inputs: [
          {
            name: "folder",
            label: await ctx.t("add.folder.label", "Folder"),
            type: "select",
            value: folders[0]?.value ?? "",
            options: folders,
            help: await ctx.t(
              "add.folder.help",
              "A git repository, or a folder that holds git repositories or bundles of them.",
            ),
          },
        ],
        choices: [
          { id: "ok", label: await ctx.t("view.add", "Add"), variant: "primary" },
          { id: "cancel", label: await ctx.t("view.cancel", "Cancel") },
        ],
      });
      const uri = String(values?.folder ?? "");
      if (choice !== "ok" || !uri) return;
      const r = await ctx.command(AddRepository).settle({ uri });
      object.data.status = "value" in r ? "" : r.error.message;
    },
    /** Shows, or hides, the fragments that came with the application. */
    async fold({ object, ctx }) {
      object.data.ownOpen = !object.data.ownOpen;
      const { fragments } = await ctx.command(ListFragments)({});
      object.data.ownList = object.data.ownOpen
        ? await giving(
            ctx,
            fragments.filter((f) => f.own),
          )
        : [];
      object.data.ownFold = object.data.ownOpen
        ? await ctx.t("view.own.hide", "Hide them")
        : await ctx.t("view.own.show", "Show them");
    },
    /** Starts a fragment of one's own, by the command of whoever builds them here. */
    async start({ ctx }) {
      const start = { kind: "command", id: ctx.get(FragmentStart).command } as const;
      await ctx.runtime.run(start as CommandToken<object, unknown>, {});
    },
    async forget({ object, input, ctx }) {
      const r = await ctx.command(RemoveRepository).settle({ uri: String(input.uri) });
      object.data.status = "value" in r ? "" : r.error.message;
    },
  },
});

/** The folders a repository can be in: each storage, and the folders at its top. */
async function foldersOf(ctx: Ctx): Promise<{ value: string; label: string }[]> {
  const all = await Promise.all(
    ctx.workspace.mounts().map(async ({ name, root }) => {
      const r = await ctx.command(ListFiles).settle({ uri: root });
      const inside = "value" in r ? r.value.entries.filter((e) => e.kind === "directory") : [];
      return [
        { value: root, label: name },
        ...inside.map((e) => ({ value: e.uri, label: `${name}/${e.name}` })),
      ];
    }),
  );
  return all.flat().slice(0, 500);
}

function close(data: Record<string, unknown>) {
  data.plan = [];
  data.asked = [];
  data.approved = [];
}

/** Shows what an install of `wanted` brings, for the owner's one answer. */
async function review(
  ctx: Ctx,
  data: Record<string, unknown>,
  wanted: { id: string; range?: string; build?: string }[],
): Promise<void> {
  close(data);
  const r = await ctx.command(PlanInstall).settle({ wanted });
  if (!("value" in r)) {
    data.status = r.error.message;
    return;
  }
  const { releases } = r.value;
  if (!releases.length) {
    data.status = await ctx.t("plan.none", "Nothing to install: it is here already.");
    return;
  }
  data.status = "";
  data.asked = wanted;
  data.approved = releases.map(({ id, version, manifest }) => ({ id, version, manifest }));
  data.plan = [
    {
      question: await ctx.t("plan.question", "Install this?"),
      warning: await ctx.t(
        "plan.warning",
        "Nobody has verified who made these: they are not signed. Once installed, a fragment can read and change everything in this workspace.",
      ),
      development: releases.some((r) => r.development)
        ? await ctx.t(
            "plan.development",
            "A development build runs: from now on each new build replaces it without asking. Whoever may change the project, its agents too, decides what runs here.",
          )
        : "",
      releases: await Promise.all(releases.map((release) => lineOf(ctx, release))),
    },
  ];
}
