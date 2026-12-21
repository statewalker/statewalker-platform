// The legend of every guide diagram (docs/guide/legend.md): the parts (colour and glyph per kind),
// the arrows (one style per interaction), the five lanes and the conventions. It draws from the
// kit's tables, so it cannot drift from what the diagrams use.

import {
  ARROW_KINDS,
  ARROWS,
  arrow,
  badge,
  dimmed,
  KINDS,
  LANES,
  lanes,
  line,
  MUTED,
  note,
  PART_KINDS,
  part,
  writeSvg,
} from "../diagram-kit.mjs";
import { OUT } from "./out.mjs";

/** One line of what each kind of part is, in the guide's words. */
const PART_TEXT = {
  client: ["page, AI agent,", "MCP client, program"],
  edge: ["the one HTTP entry;", "checks the token"],
  view: ["view type, view object,", "the view hub"],
  command: ["a command and", "its menu items"],
  adapter: ["a gateway, or a", "provider on a handle"],
  registry: ["contributions by token;", "the host's catalog"],
  runtime: ["the runtime's own: the", "RPC link, its worker"],
  server: ["a fragment's server part:", "a DO or a facet"],
  keyed: ["one more DO per key", "(a second frame)"],
  storage: ["SQLite, key-value,", "files"],
  workflow: ["durable steps, run", "by the host's engine"],
  archive: ["the fragments' code,", "by hash"],
  other: ["another fragment's", "part (always dashed)"],
  contract: ["`api.ts`: `ID`, tokens,", "types"],
};

/** One line of what each kind of arrow carries. */
const ARROW_TEXT = {
  a2ui: "surface updates out, actions back",
  http: "a client's or program's request",
  call: "in process: an action runs a command",
  lookup: "`ctx.get(Token)`: the registry answers",
  rpc: "adapter to its server part, as the caller",
  emit: "`ctx.emit`, `changed(Token)`: to views",
  workflow: "`ctx.jobs.start`; steps call `env.server`",
  load: "a half loaded from the archive store",
  plain: "uses or holds: its storage; data read",
};

const W = 1280;
const out = [];
let y = 40;
out.push(line(20, y, "Legend of the fragment guide's diagrams", { size: 17, weight: 700 }));
out.push(
  line(20, y + 22, "Every diagram uses these colours, glyphs, arrows and lanes, and these names.", {
    size: 12.5,
    fill: MUTED,
  }),
);

// parts: 6 columns
y += 50;
out.push(line(20, y, "Parts: one colour and one glyph per kind", { size: 14.5, weight: 700 }));
y += 14;
const PW = 195;
const PH = 72;
PART_KINDS.forEach((kind, i) => {
  const x = 20 + (i % 6) * (PW + 14);
  const py = y + Math.floor(i / 6) * (PH + 16) + (kind === "keyed" ? 6 : 0);
  out.push(
    part(x, py, PW, PH - (kind === "keyed" ? 6 : 0), kind, KINDS[kind].name, PART_TEXT[kind]),
  );
});
y += Math.ceil(PART_KINDS.length / 6) * (PH + 16) + 20;

// arrows: 4 columns
out.push(line(20, y, "Arrows: one style per kind of interaction", { size: 14.5, weight: 700 }));
y += 24;
const AW = 305;
ARROW_KINDS.forEach((kind, i) => {
  const x = 20 + (i % 4) * (AW + 6);
  const ay = y + Math.floor(i / 4) * 56;
  out.push(
    arrow(
      [
        [x + 4, ay + 8],
        [x + 86, ay + 8],
      ],
      { kind },
    ),
  );
  out.push(
    line(x + 98, ay + 12, ARROWS[kind].name, { size: 13, weight: 650, fill: ARROWS[kind].color }),
  );
  out.push(line(x + 98, ay + 30, ARROW_TEXT[kind], { size: 11.5, fill: MUTED }));
});
y += Math.ceil(ARROW_KINDS.length / 4) * 56 + 16;

// lanes: the real bands, short
out.push(
  line(20, y, "Lanes: the same five, left to right, in every diagram", { size: 14.5, weight: 700 }),
);
y += 10;
const LANE_TEXT = {
  clients: "pages · agents · programs",
  edge: "one HTTP entry",
  runtime: "views · commands · adapters · registry",
  server: "DOs · keyed instances · storage",
  host: "Workflows · catalog · archive",
};
out.push(`<g transform="translate(0 ${y - 20})">${lanes(126, { subtitles: LANE_TEXT })}</g>`);
for (const l of LANES) {
  if (l.id === "runtime") {
    out.push(
      line(l.x + 12, y + 72, "columns: views | commands | adapters", { size: 11.5, fill: MUTED }),
    );
    out.push(line(l.x + 12, y + 88, "registry: a band under them", { size: 11.5, fill: MUTED }));
  }
}
y += 126;

// conventions: four cells
out.push(line(20, y, "Conventions", { size: 14.5, weight: 700 }));
y += 16;
const cell = (i) => 20 + i * 310;
out.push(part(cell(0), y, 140, 52, "adapter", "Dashed", ["a dashed frame"], { dashed: true }));
out.push(
  note(cell(0) + 152, y + 20, ["optional, planned, or", "another fragment's"], { size: 12 }),
);
out.push(dimmed(part(cell(1), y, 140, 52, "command", "Dimmed", ["a faded part"])));
out.push(
  note(cell(1) + 152, y + 20, ["outside the diagram's", "focus: kept in place"], { size: 12 }),
);
out.push(part(cell(2), y + 6, 134, 46, "keyed", "Keyed", ["two frames"]));
out.push(note(cell(2) + 152, y + 20, ["one of many instances", "of the same kind"], { size: 12 }));
out.push(badge(1, cell(3) + 10, y + 16, "rpc"));
out.push(badge(2, cell(3) + 34, y + 16, "emit"));
out.push(note(cell(3) + 52, y + 20, ["step order, in the", "arrow's colour"], { size: 12 }));
out.push(note(cell(3), y + 52, ["`code` in monospace: a name", "from the code"], { size: 12 }));
y += 96;

writeSvg(
  OUT,
  "legend",
  W,
  y,
  "Legend of the fragment guide's diagrams: parts, arrows, lanes, conventions",
  `Parts, one colour and glyph per kind: ${PART_KINDS.map((k) => `${KINDS[k].name} (${PART_TEXT[k].join(" ").replace(/`/g, "")})`).join("; ")}. Arrows, one style per interaction: ${ARROW_KINDS.map((k) => `${ARROWS[k].name} (${ARROW_TEXT[k]})`).join("; ")}. Lanes, left to right: ${LANES.map((l) => `${l.title} (${LANE_TEXT[l.id]})`).join(", ")}. A dashed frame is optional, planned or another fragment's; a dimmed part is outside the diagram's focus and stays in place; a numbered badge gives the step order; a keyed instance has a second frame.`,
  out.join(""),
);
