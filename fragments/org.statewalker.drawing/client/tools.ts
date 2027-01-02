// What the editor gives the page to draw: its tools, its layers and the values of what is selected
// (core.sdk/client). Each makes a step of a change, as an agent's call would.

import type {
  DocumentOutline,
  DocumentProperties,
  EditorTool,
  OutlineEntry,
} from "@statewalker/core.sdk/client";
import type { Step } from "../src/api.js";
import type { Part, Selected } from "../src/hand.js";
import type { Label } from "../src/labels.js";
import { newId, type Style } from "../src/model/scene.js";
import type { NamedKind } from "../src/others.js";
import type { HandModel } from "../src/views.js";
import { MAKERS, type Tool } from "./canvas.js";
import type { TextProps } from "./typing.js";

export type Translate = (key: Label, params?: Record<string, string | number>) => string;

export interface Offered {
  t: Translate;
  hand: HandModel | undefined;
  /** Nobody changes it here. */
  reading: boolean;
  /** It is a file of very many shapes: areas, lines and points, side by side. */
  shapes: boolean;
  /** The kinds that other fragments add. */
  kinds: readonly NamedKind[];
  tool: Tool;
  zoom: number;
  run(action: string, context?: object): void;
  take(tool: Tool): void;
  /** How the next thing made looks, and another look for it. */
  next: Style;
  look(style: Style): void;
  /** Takes away what is selected, or the point of it that is picked. */
  remove(): void;
  zoomTo(zoom: number): void;
  fit(): void;
  /** Selects one, and shows it. */
  go(id: string): void;
}

const ZOOMS = [5, 10, 25, 50, 75, 100, 150, 200, 400, 800, 1600];
const SIDES = ["left", "center", "right", "top", "middle", "bottom"] as const;

const KINDS: Record<string, Label> = {
  rectangle: "rectangle",
  ink: "ink",
  ellipse: "ellipse",
  path: "path",
  text: "text",
  arrow: "arrow",
  group: "group",
  layer: "layer",
};
const kindName = ({ t, kinds }: Offered, kind: string) =>
  kinds.find((k) => k.kind === kind)?.title ?? t(KINDS[kind] ?? "shape");

/** What may be changed of what is selected. */
const own = ({ hand, reading }: Offered): Selected | undefined => {
  const selected = hand?.selected;
  return selected?.ids.length && !selected.locked && !reading ? selected : undefined;
};
const edit = (o: Offered, step: Step, take = false) =>
  o.run("edit", { steps: [step], ...(take && { take }) });

/** Whether one is selected that has an area to cut with. */
const cuts = ({ shapes }: Offered, selected: Selected | undefined): boolean => {
  const { kind, props } = selected?.one ?? {};
  // an ellipse in a file of shapes is a point
  if (kind === "rectangle" || (kind === "ellipse" && !shapes)) return true;
  const pieces = props?.pieces as { closed?: boolean }[] | undefined;
  return kind === "path" && (!pieces || pieces.every((p) => p.closed));
};

/** Something is made with the tool in the hand. */
const makes = ({ tool }: Offered) => (MAKERS as readonly string[]).includes(tool);
/** One of other fragments looks as they say, and its colours are theirs. */
const others = ({ kinds }: Offered, one: Selected["one"]) =>
  kinds.some(({ kind }) => kind === one?.kind);

function colour(o: Offered, name: "fill" | "stroke"): EditorTool {
  const selected = makes(o) ? undefined : own(o);
  return {
    id: name,
    label: o.t(name),
    group: "paint",
    atSelection: true,
    enabled: !!selected || makes(o),
    value: {
      type: "color",
      line: name === "stroke",
      is: (makes(o) ? o.next : selected?.style)?.[name] ?? "none",
      set: (value) => {
        if (makes(o)) o.look({ [name]: value });
        if (!selected) return;
        edit(o, {
          do: "style",
          ids: selected.ids,
          // a line has no width of its own before it has a colour
          style: {
            [name]: value,
            ...(name === "stroke" && !selected.style.width && { width: 2 }),
          } as Style,
        });
      },
    },
  };
}

/** How thick a pen writes, in pixels. */
const THICK = [2, 4, 8, 18, 32];
const thick = ({ t, next, look }: Offered): EditorTool => {
  const { width = 4 } = next;
  return {
    id: "width",
    label: t("width"),
    group: "paint",
    value: {
      type: "choice",
      is: String(width),
      choices: [...new Set([...THICK, width])]
        .sort((a, b) => a - b)
        .map((n) => ({ id: String(n), label: `${n} px` })),
      set: (id) => look({ width: Number(id) }),
    },
  };
};

/** Makes a layer, and puts what is selected into it. */
const layered = (o: Offered, ids: readonly string[]): EditorTool => ({
  id: "newLayer",
  label: o.t("newLayer"),
  icon: "layers",
  menu: "edit",
  menuOnly: true,
  run() {
    const id = newId();
    // what is selected goes into it, in its order
    const flat = (parts: readonly Part[] = []): string[] =>
      parts.flatMap((p) => [p.id, ...flat(p.parts)]);
    const order = flat(o.hand?.list?.parts);
    const sorted = [...ids].sort((a, b) => order.indexOf(b) - order.indexOf(a));
    const into = sorted.map(
      (one, i): Step => ({
        ...{ do: "into", id: one, parent: id },
        ...(i > 0 && { above: sorted[i - 1] as string }),
      }),
    );
    o.run("edit", { steps: [{ do: "create", id, kind: "layer" }, ...into], take: true });
  },
});

export function toolsOf(o: Offered): EditorTool[] {
  const { t } = o;
  const percent = Math.round(o.zoom * 100);
  const zoom: EditorTool = {
    id: "zoom",
    label: t("zoom"),
    group: "zoom",
    menu: "view",
    value: {
      type: "choice",
      is: String(percent),
      choices: [
        { id: "fit", label: t("fit") },
        ...[...new Set([...ZOOMS, percent])]
          .sort((a, b) => a - b)
          .map((z) => ({ id: String(z), label: `${z}%` })),
      ],
      set: (id) => (id === "fit" ? o.fit() : o.zoomTo(Number(id) / 100)),
    },
  };
  if (o.reading || !o.hand) return [zoom];
  const selected = own(o);
  const ids = selected?.ids ?? [];
  const inHand = (id: Tool, icon: string, key?: string, label = t(id as Label)): EditorTool => ({
    ...{ id, label, icon },
    ...(key && { key }),
    inHand: true,
    pressed: o.tool === id,
    run: () => o.take(id),
  });
  const of = (
    id: Label,
    icon: string,
    run: () => void,
    more: Partial<EditorTool> = {},
  ): EditorTool => ({
    id,
    label: t(id),
    icon,
    group: "shape",
    menu: "edit",
    atSelection: true,
    enabled: ids.length > 0,
    run: () => ids.length > 0 && run(),
    ...more,
  });
  return [
    {
      id: "undo",
      label: t("undo"),
      icon: "undo-2",
      group: "undo",
      menu: "edit",
      key: "Ctrl+Z",
      run: () => o.run("undo"),
    },
    {
      id: "redo",
      label: t("redo"),
      icon: "redo-2",
      group: "undo",
      menu: "edit",
      key: "Ctrl+Shift+Z",
      run: () => o.run("redo"),
    },
    inHand("select", "mouse-pointer", "V"),
    inHand("hand", "hand", "H"),
    inHand("rectangle", "square", "R"),
    inHand("ellipse", "circle", "E"),
    ...(o.shapes ? [] : [inHand("arrow", "move-up-right", "A")]),
    inHand("path", "pen-tool", "P"),
    ...o.kinds.flatMap(({ kind, title, tool }) =>
      tool ? [inHand(`other:${kind}`, tool.icon, undefined, title)] : [],
    ),
    ...(o.shapes
      ? []
      : [
          inHand("text", "type", "T"),
          inHand("ink", "pencil", "N"),
          inHand("marker", "highlighter", "M"),
          inHand("eraser", "eraser", "X"),
        ]),
    ...(o.tool === "ink" || o.tool === "marker"
      ? [colour(o, "stroke"), thick(o)]
      : selected?.one?.holds || (selected && others(o, selected.one))
        ? []
        : selected?.one?.kind === "ink"
          ? [colour(o, "stroke")]
          : [colour(o, "fill"), colour(o, "stroke")]),
    of("duplicate", "copy", () => edit(o, { do: "duplicate", ids }, true), { key: "Ctrl+D" }),
    ...(cuts(o, selected)
      ? [of("cutOut", "scissors", () => edit(o, { do: "cut", by: ids[0] as string }, true))]
      : []),
    ...(o.shapes
      ? []
      : [
          of("raise", "arrow-up", () => edit(o, { do: "order", ids, to: "up" }), {
            key: "Ctrl+]",
          }),
          of("lower", "arrow-down", () => edit(o, { do: "order", ids, to: "down" }), {
            key: "Ctrl+[",
          }),
        ]),
    ...(selected?.one?.holds
      ? [
          of("ungroup", "ungroup", () => edit(o, { do: "ungroup", ids }, true), {
            key: "Ctrl+Shift+G",
          }),
        ]
      : ids.length > 1 && !o.shapes
        ? [of("grouped", "group", () => edit(o, { do: "group", ids }, true), { key: "Ctrl+G" })]
        : []),
    of("remove", "trash-2", o.remove, { key: "Delete" }),
    ...(o.shapes ? [] : [layered(o, ids)]),
    {
      id: "saveSvg",
      label: t("saveSvg"),
      icon: "file-image",
      menu: "file",
      menuOnly: true,
      run: () => o.run("saveSvg"),
    },
    zoom,
  ];
}

export function outlineOf(o: Offered): DocumentOutline | undefined {
  const { hand, reading, shapes } = o;
  if (!hand?.list) return undefined;
  const entries = (parts: readonly Part[]): OutlineEntry[] =>
    parts.map(({ id, kind, name, hidden, locked, parts }) => ({
      id,
      label: name ?? kindName(o, kind),
      ...(hidden && { hidden }),
      ...(locked && { locked }),
      ...(parts && { children: entries(parts) }),
    }));
  return {
    entries: entries(hand.list.parts),
    layers: true,
    more: hand.list.more,
    ...(hand.ids?.length === 1 && { active: hand.ids[0] as string }),
    go: o.go,
    ...(!reading &&
      !shapes && {
        hide: (id: string, hidden: boolean) => edit(o, { do: "set", ids: [id], hidden }),
        lock: (id: string, locked: boolean) => edit(o, { do: "set", ids: [id], locked }),
        move: (id: string, to: "up" | "down") => edit(o, { do: "order", ids: [id], to }),
      }),
  };
}

const shown = (n: number) => String(Number(n.toFixed(2)));
const numberIn = (text: string): number | undefined => {
  const n = Number(text.replace(",", ".").replace(/[%°\s]|px/g, ""));
  return text.trim() && Number.isFinite(n) ? n : undefined;
};

export function propertiesOf(o: Offered): DocumentProperties | undefined {
  const { t } = o;
  const selected = own(o);
  if (!selected) return undefined;
  const { ids, box, frame, one, style } = selected;
  const point = o.shapes && one?.kind === "ellipse";
  const field = (
    id: Label,
    group: string,
    is: string,
    set: (value: number) => Step | undefined,
  ): EditorTool => ({
    id,
    label: t(id),
    group,
    value: {
      type: "text",
      is,
      set: (text) => {
        const value = numberIn(text);
        const step = value !== undefined && text !== is && set(value);
        if (step) edit(o, step);
      },
    },
  });
  const props = (one?.props ?? {}) as Partial<TextProps> & { r?: number };
  const set = (props: Record<string, unknown>): Step => ({ do: "set", ids, props });
  const styled = (style: Style): Step => ({ do: "style", ids, style });
  const angle = frame && (Math.atan2(frame.m[1], frame.m[0]) * 180) / Math.PI;
  return {
    of: one ? (one.name ?? kindName(o, one.kind)) : t("shapes", { count: ids.length }),
    fields: [
      ...(one?.holds || others(o, one)
        ? []
        : one?.kind === "ink"
          ? [colour(o, "stroke")]
          : [colour(o, "fill"), colour(o, "stroke")]),
      ...(one?.holds || others(o, one)
        ? []
        : one?.kind === "ink"
          ? [
              field("width", "paint", shown(props.size ?? 1), (size) =>
                size > 0 ? set({ size }) : undefined,
              ),
            ]
          : [
              field(
                "width",
                "paint",
                style.width === undefined ? "" : shown(style.width),
                (width) => (width >= 0 ? styled({ width }) : undefined),
              ),
            ]),
      field("opacity", "paint", `${Math.round((style.opacity ?? 1) * 100)}%`, (n) =>
        styled({ opacity: Math.min(100, Math.max(0, n)) / 100 }),
      ),
      ...(box
        ? [
            field("x", "place", shown(box.x), (x) => ({
              do: "transform",
              ids,
              move: [x - box.x, 0],
            })),
            field("y", "place", shown(box.y), (y) => ({
              do: "transform",
              ids,
              move: [0, y - box.y],
            })),
          ]
        : []),
      ...(one && frame && !one.holds && !others(o, one) && !point && ids[0]
        ? (["w", "h"] as const).map((side) =>
            field(side, "place", shown(frame.box[side]), (n) =>
              n > 0
                ? { do: "fit", id: ids[0] as string, box: { ...frame.box, [side]: n } }
                : undefined,
            ),
          )
        : []),
      ...(one?.kind === "rectangle"
        ? [field("round", "place", shown(props.r ?? 0), (r) => (r >= 0 ? set({ r }) : undefined))]
        : []),
      ...(one?.kind === "text"
        ? [
            field("size", "text", shown(props.size ?? 16), (size) =>
              size >= 1 ? set({ size }) : undefined,
            ),
            {
              id: "bold",
              label: t("bold"),
              group: "text",
              pressed: (props.weight ?? 400) >= 500,
              run: () => edit(o, set({ weight: (props.weight ?? 400) >= 500 ? 400 : 600 })),
            } satisfies EditorTool,
            {
              id: "lines",
              label: t("lines"),
              group: "text",
              value: {
                type: "choice",
                is: props.align ?? "left",
                choices: (["left", "center", "right"] as const).map((id) => ({ id, label: t(id) })),
                set: (align) => edit(o, set({ align })),
              },
            } satisfies EditorTool,
          ]
        : []),
      ...(one
        ? []
        : [
            {
              id: "align",
              label: t("align"),
              group: "place",
              value: {
                type: "choice",
                is: "",
                choices: SIDES.map((id) => ({ id, label: t(id) })),
                set: (to) => edit(o, { do: "align", ids, to: to as (typeof SIDES)[number] }),
              },
            } satisfies EditorTool,
          ]),
      ...(one && angle !== undefined && !o.shapes
        ? [
            field("turn", "place", `${shown(angle)}°`, (to) => ({
              do: "transform",
              ids,
              turn: to - angle,
            })),
          ]
        : []),
    ],
  };
}
