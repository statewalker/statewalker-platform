// The fragment guide's level 0 and level 1 diagrams (docs/guide/01-architecture.md):
// l0-overview.svg, the whole picture in the canonical lanes, and l1-fragment.svg, one fragment's
// parts in the same lanes and places. Every L2 diagram of the guide keeps this layout (the
// constants below are its places) and adds detail inside one lane or between two.

import { arrow, inner, lanes, note, part, runtimeCols, tag, writeSvg } from "../diagram-kit.mjs";
import { OUT } from "./out.mjs";

const W = 1280;
const { views, commands, adapters } = runtimeCols();
const C = inner("clients");
const E = inner("edge");
const R = inner("runtime");
const S = inner("server");
const H = inner("host");

/** The places every guide diagram shares (y of each row of parts). */
export const PLACES = {
  /** clients: page, agent, program */
  clients: [100, 210, 320],
  /** the edge, the runtime's columns, the server part, Workflows: from here */
  top: 100,
  /** the bottom of the runtime's columns */
  columnsBottom: 290,
  /** the registry band */
  registry: 352,
  /** storage and keyed instances, under the server part */
  storage: 224,
  keyed: 304,
  /** the catalog and the archive store in the host lane */
  catalog: 224,
  archive: 304,
};

// ---- level 0: the whole picture -----------------------------------------------------------------

{
  const h = 520;
  const content = [
    lanes(h, {
      subtitles: {
        clients: "pages · agents · programs",
        edge: "one HTTP entry",
        runtime: "one Durable Object per user and app",
        server: "one per runtime and fragment",
        host: "engine · catalog · code",
      },
    }),
    // clients
    part(C.x, 100, C.w, 80, "client", "Page", ["a browser tab", "draws A2UI"]),
    part(C.x, 210, C.w, 80, "client", "AI agent · MCP", ["commands as tools", "views as A2UI"]),
    part(C.x, 320, C.w, 80, "client", "Program", ["JSON API, HTTP", "OpenAPI"]),
    // the edge
    part(E.x, 100, E.w, 300, "edge", "Edge", [
      "checks the",
      "caller's",
      "Biscuit",
      "token",
      "",
      "routes to",
      "the app",
      "runtime",
    ]),
    arrow(
      [
        [C.right, 140],
        [E.x, 140],
      ],
      { kind: "a2ui" },
    ),
    arrow(
      [
        [C.right, 250],
        [E.x, 250],
      ],
      { kind: "http" },
    ),
    arrow(
      [
        [C.right, 360],
        [E.x, 360],
      ],
      { kind: "http" },
    ),
    // the app runtime
    part(views.x, 100, views.w, 190, "view", "View hub", [
      "view objects:",
      "the UI state of",
      "each open view",
      "`load` · `actions`",
      "A2UI to every",
      "connected client",
    ]),
    part(commands.x, 100, commands.w, 190, "command", "Commands", [
      "one API for people,",
      "agents, MCP, HTTP",
      "under the caller's",
      "access",
      "use only adapters",
      "menus, keys",
    ]),
    part(adapters.x, 100, adapters.w, 120, "adapter", "Adapters", [
      "typed, thin,",
      "mostly stateless",
      "the only gateway",
      "to a server part",
    ]),
    part(adapters.x, 232, adapters.w, 58, "other", "Other fragments", ["their adapters, by token"]),
    part(R.x, PLACES.registry, R.w, 54, "registry", "Registry · the workspace tree", [
      "contributions by typed token, on the workspace, its projects and resources",
    ]),
    arrow(
      [
        [E.right, 150],
        [views.x, 150],
      ],
      { kind: "a2ui" },
    ),
    arrow(
      [
        [E.cx, 100],
        [E.cx, 86],
        [commands.cx, 86],
        [commands.cx, 100],
      ],
      {
        kind: "http",
        label: "commands: MCP · HTTP · JSON API",
        at: [450, 86],
      },
    ),
    arrow(
      [
        [views.right, 160],
        [commands.x, 160],
      ],
      { kind: "call" },
    ),
    arrow(
      [
        [commands.right, 160],
        [adapters.x, 160],
      ],
      { kind: "lookup" },
    ),
    arrow(
      [
        [380, 290],
        [380, 306],
        [730, 306],
        [730, 290],
      ],
      {
        kind: "lookup",
        label: "`ctx.get(Token)`",
        at: [480, 306],
      },
    ),
    arrow(
      [
        [adapters.x, 200],
        [658, 200],
        [658, 332],
        [420, 332],
        [420, 290],
      ],
      {
        kind: "emit",
        label: "typed changes",
        at: [610, 332],
      },
    ),
    // server parts
    part(S.x, 100, S.w, 110, "server", "Server part", [
      "main instance: a DO or a facet",
      "`<user>/<app>/<fragment>`",
      "methods, alarm, `fetch`, caches",
    ]),
    part(S.x + 20, PLACES.storage, S.w - 20, 54, "storage", "Storage", [
      "SQLite, key-value: its own",
    ]),
    part(S.x + 20, PLACES.keyed, S.w - 26, 72, "keyed", "Keyed instances", [
      "one DO per key",
      "`<…>/<fragment>:<key>`",
    ]),
    arrow(
      [
        [R.right, 150],
        [S.x, 150],
      ],
      { kind: "rpc" },
    ),
    tag(838, 136, "RPC"),
    arrow(
      [
        [S.x, 196],
        [R.right, 196],
      ],
      { kind: "emit" },
    ),
    arrow(
      [
        [S.cx + 10, 210],
        [S.cx + 10, PLACES.storage],
      ],
      { kind: "plain" },
    ),
    arrow(
      [
        [S.x + 8, 210],
        [S.x + 8, 340],
        [S.x + 20, 340],
      ],
      { kind: "rpc" },
    ),
    // host services
    part(H.x, 100, H.w, 110, "workflow", "Workflows", [
      "run by the host's",
      "engine; steps",
      "call back",
    ]),
    part(H.x, PLACES.catalog, H.w, 54, "registry", "Catalog", ["fragments on offer"]),
    part(H.x, PLACES.archive, H.w, 72, "archive", "Archive store", ["fragments' code", "by hash"]),
    arrow(
      [
        [S.right, 150],
        [H.x, 150],
      ],
      { kind: "workflow" },
    ),
    arrow(
      [
        [H.x + 30, PLACES.archive + 72],
        [H.x + 30, 436],
        [S.cx + 40, 436],
        [S.cx + 40, 382],
      ],
      {
        kind: "load",
        label: "server parts",
        at: [1060, 436],
      },
    ),
    arrow(
      [
        [H.x + 60, PLACES.archive + 72],
        [H.x + 60, 462],
        [R.cx, 462],
        [R.cx, PLACES.registry + 54],
      ],
      {
        kind: "load",
        label: "runtime halves",
        at: [760, 462],
      },
    ),
    note(C.x, 492, [
      "Level 0. Clients reach the edge; the app runtime's views and commands use only adapters; an adapter calls its fragment's server part over RPC as the caller.",
    ]),
  ].join("");
  writeSvg(
    OUT,
    "l0-overview",
    W,
    h,
    "Level 0: the whole picture, in the five lanes every guide diagram uses",
    "Five lanes, left to right. Clients: a page draws A2UI, an AI agent or MCP client and a program call commands. The edge checks the caller's Biscuit token and routes to the app runtime. The app runtime, one Durable Object per user and app, holds the view hub (view objects served as A2UI to every client), the commands, the adapters (the fragment's own and other fragments') and the registry of contributions by typed token on the workspace tree. Views run commands; views and commands get adapters by token; adapters announce typed changes to views. An adapter calls its fragment's server part over RPC as the caller and hears its events. The server part keeps its own storage and reaches its keyed instances. Host services: Workflows that the server part starts and that call back, the catalog of fragments on offer, and the archive store from which the runtime halves and server parts load.",
    content,
  );
}

// ---- level 1: one fragment, part by part -------------------------------------------------------

{
  const h = 560;
  const content = [
    lanes(h, {
      focus: ["clients", "runtime", "server", "host"],
      subtitles: {
        clients: "its client half, optional",
        runtime: "its runtime half: `index.ts`",
        server: "its server part: `server.ts`",
        host: "Workflows, archive",
      },
    }),
    // clients
    part(C.x, 100, C.w, 80, "client", "Page", ["draws the surfaces"], { dim: true }),
    part(
      C.x,
      210,
      C.w,
      110,
      "client",
      "`client.ts`",
      ["React components", "for custom view", "parts; none when", "views are A2UI"],
      {
        dashed: true,
      },
    ),
    part(E.x, 100, E.w, 300, "edge", "Edge", ["no part of a", "fragment"], { dim: true }),
    arrow(
      [
        [C.right, 140],
        [E.x, 140],
      ],
      { kind: "a2ui", dim: true },
    ),
    arrow(
      [
        [E.right, 150],
        [views.x, 150],
      ],
      { kind: "a2ui", dim: true },
    ),
    // the runtime half
    part(views.x, 100, views.w, 190, "view", "View type", [
      "`viewType(Hello, …)`",
      "title, icon",
      "`on`: the changes",
      "`load(object, ctx)`",
      "`components` (A2UI)",
      "`actions`",
    ]),
    part(commands.x, 100, commands.w, 190, "command", "Commands", [
      "`command(Token, run,`",
      "`  { menu })`",
      "one per command:",
      "greet, greetings,",
      "greet later, job;",
      "show opens the view",
    ]),
    part(adapters.x, 100, adapters.w, 120, "adapter", "Adapter Greeter", [
      "`adapter(Greeter,`",
      '`  forward("greet",…))`',
      "acts as the caller",
      "or `provide(Token,…)`",
    ]),
    part(adapters.x, 232, adapters.w, 58, "other", "L10n · Views", ["`requires`: theirs"]),
    part(R.x, PLACES.registry, R.w, 54, "registry", "Registry: `org.statewalker.hello/<key>`", [
      "its contributions as data (`contributes: [...]`), read by `declaredContributions`",
    ]),
    arrow(
      [
        [views.right, 160],
        [commands.x, 160],
      ],
      { kind: "call" },
    ),
    tag(482, 128, "run"),
    arrow(
      [
        [commands.right, 160],
        [adapters.x, 160],
      ],
      { kind: "lookup" },
    ),
    arrow(
      [
        [380, 290],
        [380, 306],
        [730, 306],
        [730, 290],
      ],
      {
        kind: "lookup",
        label: "`ctx.get(Greeter)`",
        at: [480, 306],
      },
    ),
    arrow(
      [
        [adapters.x, 200],
        [658, 200],
        [658, 332],
        [420, 332],
        [420, 290],
      ],
      {
        kind: "emit",
        label: "`GreetingsChanged`",
        at: [610, 332],
      },
    ),
    // the server part
    part(S.x, 100, S.w, 110, "server", "`defineServer(methods)`", [
      "`greetings` · `greet`",
      "`greetLater` · `greetingJob`",
      "`satisfies ServerOf<GreeterApi>`",
    ]),
    part(S.x + 20, PLACES.storage, S.w - 20, 54, "storage", "`ctx.state` · `ctx.storage`", [
      "the count, the last name",
    ]),
    part(
      S.x + 20,
      PLACES.keyed,
      S.w - 26,
      72,
      "keyed",
      "Keyed instances",
      ["`ctx.instances.get(key)`", "fsm-process: one per run"],
      { dashed: true },
    ),
    arrow(
      [
        [R.right, 150],
        [S.x, 150],
      ],
      { kind: "rpc" },
    ),
    tag(838, 136, "RPC"),
    arrow(
      [
        [S.x, 196],
        [R.right, 196],
      ],
      { kind: "emit" },
    ),
    arrow(
      [
        [S.cx + 10, 210],
        [S.cx + 10, PLACES.storage],
      ],
      { kind: "plain" },
    ),
    arrow(
      [
        [S.x + 8, 210],
        [S.x + 8, 340],
        [S.x + 20, 340],
      ],
      { kind: "rpc" },
    ),
    // host services
    part(H.x, 100, H.w, 110, "workflow", "greet-later", [
      "`workflow(...)`",
      "`step.sleep`,",
      "`step.do`: calls",
      "`server.greet`",
    ]),
    part(H.x, PLACES.catalog, H.w, 54, "registry", "Catalog", ["lists hello@1.0"], { dim: true }),
    part(H.x, PLACES.archive, H.w, 72, "archive", "Its archive", [
      "`.`: runtime half",
      "`./server`: server",
    ]),
    arrow(
      [
        [S.right, 150],
        [H.x, 150],
      ],
      { kind: "workflow" },
    ),
    tag(1092, 128, "jobs"),
    arrow(
      [
        [H.x + 30, PLACES.archive + 72],
        [H.x + 30, 436],
        [S.cx + 40, 436],
        [S.cx + 40, 382],
      ],
      {
        kind: "load",
        label: "`./server`",
        at: [1060, 436],
      },
    ),
    arrow(
      [
        [H.x + 60, PLACES.archive + 72],
        [H.x + 60, 462],
        [R.cx, 462],
        [R.cx, PLACES.registry + 54],
      ],
      {
        kind: "load",
        label: "`.` (the runtime half)",
        at: [760, 462],
      },
    ),
    // the contract
    part(
      R.x,
      482,
      S.right - R.x,
      50,
      "contract",
      "`api.ts`: the contract every part and every other fragment imports",
      [
        "`ID`; tokens from `declare(ID)`: commands with `s.*` schemas, the adapter interface, the change, the view",
      ],
    ),
    part(C.x, 482, C.w, 50, "other", "Others", ["import only `api.ts`"]),
    arrow(
      [
        [C.right, 507],
        [R.x, 507],
      ],
      { kind: "plain", dashed: true },
    ),
  ].join("");
  writeSvg(
    OUT,
    "l1-fragment",
    W,
    h,
    "Level 1: one fragment's parts, in the same five lanes",
    "The hello fragment, part by part, in the lanes of level 0. In the clients lane, client.ts: React components for custom view parts, optional, none when every view is A2UI. The edge is no part of a fragment (dimmed). In the app runtime, its runtime half (index.ts): a view type (title, icon, the changes it follows, load, A2UI components, actions), its commands (one command(Token, run, { menu }) each, ShowHello opening the view), the adapter Greeter (a gateway forwarding named methods to the server part as the caller, or providers on handles) beside the adapters it requires from other fragments, and its contributions in the registry under org.statewalker.hello/<key>. Its server part (server.ts): defineServer methods checked against the adapter's interface, its key-value and SQLite storage, and keyed instances when it needs them (fsm-process has one per run). In the host lane: its Workflow greet-later, started as a job and calling server.greet from a step, and its archive, whose two entries load separately: the runtime half into the app runtime, ./server into the server part. Under all of them, api.ts: the contract every part and every other fragment imports.",
    content,
  );
}
