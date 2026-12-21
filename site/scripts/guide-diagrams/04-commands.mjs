// The fragment guide's commands diagrams (docs/guide/04-commands.md): 04-command.svg, the commands
// column of the app runtime zoomed (token, checks, handler) with every way in from the clients and
// the edge; 04-validation.svg, one call as numbered steps (where input, output and errors are
// checked, and what each caller is answered); 04-exposures.svg, one command offered as a menu item
// and view action, an agent tool, an MCP tool and a JSON API or HTTP call. All three keep the
// overview's lanes and places (l0-l1.mjs, PLACES) and dim what is out of focus.

import {
  arrow,
  badge,
  inner,
  lanes,
  line,
  note,
  part,
  runtimeCols,
  tag,
  writeSvg,
} from "../diagram-kit.mjs";
import { PLACES } from "./l0-l1.mjs";
import { OUT } from "./out.mjs";

const W = 1280;
const { views, commands, adapters } = runtimeCols();
const C = inner("clients");
const E = inner("edge");
const R = inner("runtime");
const S = inner("server");
const H = inner("host");
const dim = { dim: true };

/** The commands column's three parts, the same in each diagram. */
const TOKEN = { y: 100, h: 66 };
const CHECKS = { y: 172, h: 50 };
const HANDLER = { y: 228, h: 64 };

const commandColumn = (o = {}) => [
  part(commands.x, TOKEN.y, commands.w, TOKEN.h, "contract", "Token, `api.ts`", [
    "`input` `output`",
    "`errors` `access`",
  ]),
  part(commands.x, CHECKS.y, commands.w, CHECKS.h, "command", "Runtime checks", [
    "access, in, out",
  ]),
  part(commands.x, HANDLER.y, commands.w, HANDLER.h, "command", "Handler", [
    "`run(ctx, args)`",
    o.menu === false ? "or `via(…)`" : "menu · key · icon",
  ]),
];

/** The server part and the host lane, out of focus, where the overview puts them. */
const serverAndHost = ({ server = true } = {}) => [
  part(
    S.x,
    100,
    S.w,
    110,
    "server",
    "Server part",
    ["`greet` · `greetingJob`", "never checks values"],
    {
      dim: !server,
    },
  ),
  part(S.x + 20, PLACES.storage, S.w - 20, 54, "storage", "Storage", ["its own"], dim),
  part(H.x, 100, H.w, 110, "workflow", "Workflows", ["greet-later"], dim),
  part(H.x, PLACES.catalog, H.w, 54, "registry", "Catalog", [], dim),
  part(H.x, PLACES.archive, H.w, 72, "archive", "Archive store", [], dim),
];

const edgePart = (lines) => part(E.x, 100, E.w, 300, "edge", "Edge", lines);

// ---- 04-command: the commands column zoomed ----------------------------------------------------

{
  const h = 470;
  const content = [
    lanes(h, {
      focus: ["clients", "edge", "runtime"],
      subtitles: {
        clients: "people · agents · programs",
        edge: "checks the token",
        runtime: "the commands column zoomed",
        server: "reached through adapters",
      },
    }),
    part(C.x, 100, C.w, 80, "client", "Page", ["menus, keys", "view actions"]),
    part(C.x, 210, C.w, 80, "client", "AI agent · MCP", ["`tools/call`", "`structuredContent`"]),
    part(C.x, 320, C.w, 80, "client", "Program", ["JSON API", "`commands/<id>`"]),
    edgePart([
      "checks the",
      "caller's",
      "Biscuit",
      "token",
      "",
      "then the",
      "runtime",
      "checks",
      "`access`,",
      "`expose`",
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
    // views: an action runs a command
    part(views.x, 100, views.w, 190, "view", "View hub", [
      "a view's action",
      "runs a command",
      "as the connection's",
      "caller:",
      "`ctx.command(T)`",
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
        [views.right, 190],
        [commands.x, 190],
      ],
      { kind: "call" },
    ),
    tag(482, 178, "run"),
    // the commands column
    ...commandColumn(),
    arrow(
      [
        [E.cx, 100],
        [E.cx, 86],
        [commands.cx, 86],
        [commands.cx, 100],
      ],
      { kind: "http", label: "`api/run` · `mcp` · `commands/<id>`", at: [440, 86] },
    ),
    // nested: a handler runs another command through the same checks
    arrow(
      [
        [commands.x, 276],
        [486, 276],
        [486, 212],
        [commands.x, 212],
      ],
      { kind: "call" },
    ),
    // adapters
    part(adapters.x, 100, adapters.w, 120, "adapter", "Greeter", [
      "the gateway:",
      "`ctx.get(Greeter)`",
      "acts as the",
      "command's caller",
    ]),
    part(adapters.x, 232, adapters.w, 62, "other", "Other fragments", [
      "their adapters,",
      "as the caller",
    ]),
    arrow(
      [
        [commands.right, 246],
        [660, 246],
        [660, 180],
        [adapters.x, 180],
      ],
      { kind: "lookup" },
    ),
    arrow(
      [
        [commands.right, 270],
        [adapters.x, 270],
      ],
      { kind: "lookup" },
    ),
    // the registry
    part(R.x, PLACES.registry, R.w, 54, "registry", "Registry: commands by id", [
      "`org.statewalker.hello/greet`, wrapped by `checked()`: every way in runs it",
    ]),
    arrow(
      [
        [commands.cx, HANDLER.y + HANDLER.h],
        [commands.cx, PLACES.registry],
      ],
      {
        kind: "lookup",
      },
    ),
    // server and host, out of focus
    ...serverAndHost({ server: false }),
    arrow(
      [
        [R.right, 150],
        [S.x, 150],
      ],
      { kind: "rpc", dim: true },
    ),
    note(C.x, 440, [
      "Every way in (a page's menu or action, an agent, MCP, the JSON API, an HTTP route) runs the one command in the registry; its handler reaches state only through adapters, as the caller.",
    ]),
  ].join("");
  writeSvg(
    OUT,
    "04-command",
    W,
    h,
    "Commands: the app runtime's commands column zoomed, with every way in",
    "The lanes of level 0, with the commands column of the app runtime zoomed into three parts: the token in api.ts (input, output, errors, access), the runtime's checks (access, input, output) and the handler (run(ctx, args), with its menu item, key and icon, or a via forward). A page reaches the view hub over A2UI, and a view's action runs the command as the connection's caller. An AI agent or MCP client and a program reach the edge over HTTP; the edge checks the Biscuit token and the runtime's entry the command's access and exposure, through the JSON API's run, MCP or commands/<id>. A handler may run another command through the same checks (the loop on the left). It gets adapters by token: its fragment's gateway and other fragments' adapters, which act as the command's caller. The registry holds the checked command by id; every way in runs it from there. The server part, reached only through the gateway, and the host services are out of focus.",
    content,
  );
}

// ---- 04-validation: one call, step by step -----------------------------------------------------

{
  const h = 600;
  const content = [
    lanes(h, {
      focus: ["clients", "edge", "runtime", "server"],
      subtitles: {
        clients: "an MCP client",
        edge: "checks the token",
        runtime: "checks run here",
        server: "checks nothing",
      },
    }),
    part(C.x, 100, C.w, 80, "client", "Page", ["`settle(…)`"], dim),
    part(C.x, 210, C.w, 80, "client", "AI agent · MCP", ["calls the tool", "`greet`"]),
    part(C.x, 320, C.w, 80, "client", "Program", ["JSON API"], dim),
    edgePart(["Biscuit", "token: who", "is calling", "", "entry:", "`access`", "and", "`expose`"]),
    part(views.x, 100, views.w, 190, "view", "View hub", ["its actions call", "the same way"], dim),
    ...commandColumn({ menu: false }),
    part(adapters.x, 100, adapters.w, 120, "adapter", "Greeter", [
      '`forward("greet", …)`',
      "as the caller",
    ]),
    part(adapters.x, 232, adapters.w, 62, "other", "Other fragments", ["their adapters"], dim),
    part(R.x, PLACES.registry, R.w, 54, "registry", "Registry", [
      "the command by id, wrapped by `checked()` (command-checks.ts)",
    ]),
    ...serverAndHost(),
    // 1. the client calls
    arrow(
      [
        [C.right, 240],
        [E.x, 240],
      ],
      { kind: "http" },
    ),
    badge(1, 188, 228, "http"),
    // 2. the edge forwards to the runtime's entry, which checks access and exposure
    arrow(
      [
        [E.cx, 100],
        [E.cx, 86],
        [commands.cx, 86],
        [commands.cx, 100],
      ],
      {
        kind: "http",
        label: "as alice: `access`, `expose`",
        at: [430, 86],
      },
    ),
    badge(2, 250, 86, "http"),
    // 3. input checked
    badge(3, commands.right, CHECKS.y + 30, "call"),
    // 4. the handler runs
    arrow(
      [
        [commands.x + 20, CHECKS.y + CHECKS.h],
        [commands.x + 20, HANDLER.y],
      ],
      { kind: "call" },
    ),
    badge(4, commands.x + 38, 225, "call"),
    // 5. it gets the gateway
    arrow(
      [
        [commands.right, 250],
        [660, 250],
        [660, 190],
        [adapters.x, 190],
      ],
      { kind: "lookup" },
    ),
    badge(5, 660, 220, "lookup"),
    // 6. RPC as the caller
    arrow(
      [
        [R.right, 140],
        [S.x, 140],
      ],
      { kind: "rpc" },
    ),
    badge(6, 838, 124, "rpc"),
    // 7. the answer: a value, or a declared error as data
    arrow(
      [
        [S.x, 180],
        [R.right, 180],
      ],
      { kind: "rpc" },
    ),
    tag(S.x + 74, 198, "value · `failed(…)`"),
    badge(7, 838, 166, "rpc"),
    // 8. output and errors checked
    arrow(
      [
        [commands.x, 276],
        [486, 276],
        [486, 200],
        [commands.x, 200],
      ],
      { kind: "call" },
    ),
    badge(8, 486, 238, "call"),
    // 9. the answer goes back
    arrow(
      [
        [E.x, 274],
        [C.right, 274],
      ],
      { kind: "http" },
    ),
    badge(9, 188, 288, "http"),
    // what each caller sees: a caption panel across the lanes, as the walkthrough's
    `<rect x="20" y="418" width="${W - 40}" height="170" rx="12" fill="#ffffff" stroke="#d4d8de"/>`,
    line(40, 442, "What the caller is answered, by outcome", { size: 13.5, weight: 700 }),
    ...[
      ["A value", ["JSON API: 200 `{ value }`", "MCP: `structuredContent`", "checked: `output`"]],
      ["`invalid-input`", ["400 · MCP `isError`", "`data.problems`", "told by `description`"]],
      ["A declared code", ["422 · MCP `isError`", "`fail(Token, code, …)`", "text `error.<code>`"]],
      ["`internal`", ["500 · MCP `isError`", "any other throw, a bad", "result; details logged"]],
    ].map(([title, lines], i) => part(40 + i * 302, 454, 290, 96, "command", title, lines)),
    note(40, 572, [
      "1–2 the call enters as its caller · 3 input checked · 4 handler · 5 gateway · 6 RPC as the caller · 7 a value or failed(code, data) · 8 output and errors checked · 9 the answer",
    ]),
  ].join("");
  writeSvg(
    OUT,
    "04-validation",
    W,
    h,
    "One command call, step by step: where input, output and errors are checked",
    "An MCP client calls the greet tool. 1: its request reaches the edge, which checks the Biscuit token. 2: the runtime's entry checks the command's access level and exposure for that caller. 3: the runtime checks the arguments against the token's input; a mismatch is invalid-input. 4: the handler runs. 5: it gets the gateway Greeter by token. 6: the gateway calls the server part over RPC as the caller. 7: the server part answers a value, or a declared error as data (failed); it checks nothing itself. 8: the runtime checks the result against output and maps failures: a declared code keeps its data and its translated text, anything else is internal. 9: the answer goes back. Below, what each outcome gives: a value is 200 and MCP structuredContent; invalid-input is 400 with data.problems; a declared code is 422; internal is 500 with the details only in the log; every failure is an MCP result with isError.",
    content,
  );
}

// ---- 04-exposures: one command, four ways ------------------------------------------------------

{
  const h = 520;
  const content = [
    lanes(h, {
      focus: ["clients", "edge", "runtime"],
      subtitles: {
        clients: "four ways to one command",
        edge: "one entry",
        runtime: "one command: Greet",
      },
    }),
    part(C.x, 100, C.w, 80, "client", "Page", ["menu item, key", "view action"]),
    part(C.x, 210, C.w, 80, "client", "AI agent · MCP", ["`expose: mcp`", "an MCP tool"]),
    part(C.x, 320, C.w, 80, "client", "Program", ["`api/run`", "`commands/<id>`"]),
    edgePart(["`/ws`", "A2UI", "", "`api/run`", "", "`mcp`", "", "`commands/`", "`http/…`"]),
    arrow(
      [
        [C.right, 130],
        [E.x, 130],
      ],
      { kind: "a2ui" },
    ),
    arrow(
      [
        [C.right, 160],
        [E.x, 160],
      ],
      { kind: "http" },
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
    part(views.x, 100, views.w, 120, "view", "Hello view", [
      "its action `greet`",
      "runs Greet as the",
      "connection's caller",
    ]),
    part(views.x, 232, views.w, 62, "other", "Assistant", ["`expose: agent`"]),
    arrow(
      [
        [E.right, 140],
        [views.x, 140],
      ],
      { kind: "a2ui" },
    ),
    arrow(
      [
        [views.right, 170],
        [commands.x, 170],
      ],
      { kind: "call" },
    ),
    arrow(
      [
        [views.right, 262],
        [commands.x, 262],
      ],
      { kind: "call" },
    ),
    part(commands.x, 100, commands.w, 192, "command", "Greet", [
      "`org.statewalker.`",
      "`hello/greet`",
      "title: Greet",
      "access: write",
      "`expose:`",
      '`["agent", "mcp"]`',
      "one handler",
    ]),
    arrow(
      [
        [E.cx, 100],
        [E.cx, 86],
        [commands.cx, 86],
        [commands.cx, 100],
      ],
      {
        kind: "http",
        label: "menu: `api/run` · `mcp` · `commands/<id>`",
        at: [452, 86],
      },
    ),
    part(
      adapters.x,
      100,
      adapters.w,
      120,
      "adapter",
      "Greeter",
      ["the same, whoever", "calls"],
      dim,
    ),
    part(adapters.x, 232, adapters.w, 62, "other", "Other fragments", [], dim),
    arrow(
      [
        [commands.right, 160],
        [adapters.x, 160],
      ],
      { kind: "lookup", dim: true },
    ),
    part(R.x, PLACES.registry, R.w, 54, "registry", "Registry", [
      "Greet once, by id: menus, tool lists and OpenAPI come from it, filtered by caller",
    ]),
    ...serverAndHost({ server: false }),
    arrow(
      [
        [R.right, 150],
        [S.x, 150],
      ],
      { kind: "rpc", dim: true },
    ),
    part(
      C.x,
      428,
      S.right - C.x,
      64,
      "contract",
      "`expose` on the token: who may run it besides a person's page",
      [
        "none: the page only  ·  `agent`: agents in the runtime and tokens narrowed for an agent  ·  `mcp`: a tool of `<prefix>/mcp`  ·  `http`: `POST <prefix>/commands/<id>` and a declared `http` route",
      ],
    ),
  ].join("");
  writeSvg(
    OUT,
    "04-exposures",
    W,
    h,
    "One command, four ways: a menu item and view action, an agent tool, an MCP tool, an HTTP call",
    "Hello's Greet command, declared once (id org.statewalker.hello/greet, title Greet, access write, exposed to agent and mcp, one handler), reached four ways. A person's page shows its menu item and key and draws the Hello view over A2UI; the view's greet action runs Greet as the connection's caller, and a menu item runs it through the JSON API. The assistant, another fragment in the runtime, offers it to its agents as a tool because it is exposed to agent. An MCP client calls it as a tool of the runtime's mcp endpoint because it is exposed to mcp. A program calls it through the JSON API's run, or at POST commands/<id> when it is exposed to http. The registry holds it once by id; menus, tool lists and the OpenAPI document are read from it, filtered to what the caller may run. Under them, what each value of expose on the token opens.",
    content,
  );
}
