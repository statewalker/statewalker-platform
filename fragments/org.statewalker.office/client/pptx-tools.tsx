// The tools of a presentation open in PPTX Editor (pptx.tsx). The package's own bars are not shown:
// each of its commands the page offers is one of the page's tools, with the ids, names and keys of
// the Word editors' where they have it too.

import {
  type AnimationPreset,
  type AnimationTrigger,
  type ChromeSlotId,
  commandForSlotValue,
  type EditorCommand,
  type EditorSnapshot,
  type PptxEditorInstance,
  runToolbarCommand,
  toolbarCommandState,
} from "@pptx-editor.dev/core/editor";
import { attr, child, children, find, path, slideRefAt, textOf } from "@pptx-editor.dev/core/store";
import { useEditorState, useSlideLayouts, useSlideshow } from "@pptx-editor.dev/react";
import type { EditorTool } from "@statewalker/core.sdk/client";
import { PointMenu, type PointMenuEntry } from "@statewalker/core.ui.view-shadcn";
import { useMemo, useRef } from "react";
import type { LabelKey } from "../src/labels.js";
import { COLORS, type Named, SIZES, SPACINGS } from "./choices.js";
import type { Translate } from "./frame.js";
import type { Editing } from "./saving.js";

/** Runs a command and gives the keys back to the slide. */
export function act(editor: PptxEditorInstance, command: EditorCommand | null): boolean {
  if (!command) return false;
  const done = editor.exec(command).ok;
  editor.focus();
  return done;
}

/** The slides' titles: the title's text, else the first text on the slide. */
export function titlesOf(editor: PptxEditorInstance): string[] {
  const pkg = editor.session?.store.package;
  return editor.snapshot().slides.map(({ index }) => {
    const ref = pkg && slideRefAt(pkg, index);
    const part = ref && pkg.parts.get(ref.partName);
    const slide = part?.kind === "xml" ? part.xml.root : undefined;
    const shapes = children(path(slide, "p:cSld", "p:spTree"), "p:sp").map((shape) => ({
      text: children(child(shape, "p:txBody"), "a:p").map(textOf).join(" ").trim(),
      title: /^(ctrT|t)itle$/.test(attr(find(shape, "p:ph"), "type") ?? ""),
    }));
    const some = shapes.filter(({ text }) => text);
    return (some.find(({ title }) => title) ?? some[0])?.text ?? "";
  });
}

/** Gives the selected shapes the animation `preset`, in place of theirs (`effects`), as one step. */
function animate(
  editor: PptxEditorInstance,
  preset: string,
  effects: readonly { id: string; trigger: AnimationTrigger }[],
) {
  const historyGroup = editor.beginHistoryGroup();
  // the last of them first: an id may change with what stands before it
  for (const { id: effectId } of effects.toReversed())
    editor.exec({ type: "removeAnimation", effectId }, { historyGroup });
  if (preset !== NONE)
    editor.exec(
      { type: "addAnimation", preset: preset as AnimationPreset, trigger: effects[0]?.trigger },
      { historyGroup },
    );
  historyGroup.end();
  editor.focus();
}

/** What a tool is beside: a shape that is selected, or the text typed in. */
type At = "shape" | "text";
/** The tools that are one command of the engine: id, its name there, and where it is shown. */
const COMMANDS: readonly {
  id: string;
  slot: ChromeSlotId;
  group: string;
  menu: string;
  /** Without one it is in its menu only. */
  icon?: string;
  key?: string;
  /** It is on or off where the cursor is. */
  pressed?: boolean;
  at?: readonly At[];
}[] = [
  { id: "undo", slot: "history.undo", group: "undo", menu: "edit", icon: "undo-2", key: "Ctrl+Z" },
  {
    id: "redo",
    slot: "history.redo",
    group: "undo",
    menu: "edit",
    icon: "redo-2",
    key: "Ctrl+Shift+Z",
  },
  {
    id: "duplicate",
    slot: "more.duplicate",
    group: "object",
    menu: "edit",
    icon: "copy-plus",
    key: "Ctrl+D",
    at: ["shape"],
  },
  {
    id: "delete",
    slot: "more.delete",
    group: "object",
    menu: "edit",
    icon: "trash-2",
    at: ["shape"],
  },
  { id: "newSlide", slot: "slide.add", group: "slide", menu: "insert", icon: "plus" },
  { id: "hideSlide", slot: "slide.hide", group: "slide", menu: "edit", pressed: true },
  { id: "textBox", slot: "insert.textBox", group: "insert", menu: "insert", icon: "file-type" },
  ...(
    [
      ["bold", "text.bold", "bold"],
      ["italic", "text.italic", "italic"],
      ["underline", "text.underline", "underline"],
      ["strike", "text.strike", "strikethrough"],
      ["superscript", "script.super"],
      ["subscript", "script.sub"],
    ] as const
  ).map(([id, slot, icon]) => ({
    id,
    slot,
    group: "format",
    menu: "format",
    pressed: true,
    ...(icon ? { icon, at: ["text"] as const } : {}),
  })),
  { id: "clear", slot: "format.clear", group: "format", menu: "format" },
  {
    id: "bullets",
    slot: "list.bullet",
    group: "list",
    menu: "format",
    icon: "list",
    pressed: true,
    at: ["text"],
  },
  {
    id: "numbers",
    slot: "list.numbered",
    group: "list",
    menu: "format",
    icon: "list-ordered",
    pressed: true,
    at: ["text"],
  },
  { id: "indent", slot: "list.indent", group: "list", menu: "format" },
  { id: "outdent", slot: "list.outdent", group: "list", menu: "format" },
  { id: "groupObjects", slot: "arrange.group", group: "arrange", menu: "format" },
  { id: "ungroup", slot: "arrange.ungroup", group: "arrange", menu: "format" },
];
const SIDES = [
  ["left", "l"],
  ["center", "ctr"],
  ["right", "r"],
  ["justify", "just"],
] as const;
const SHAPES: Named = [
  ["rect", "shape.rect"],
  ["roundRect", "shape.roundRect"],
  ["ellipse", "shape.ellipse"],
  ["triangle", "shape.triangle"],
  ["diamond", "shape.diamond"],
  ["rightArrow", "shape.rightArrow"],
  ["wedgeRoundRectCallout", "shape.callout"],
  ["star5", "shape.star"],
];
const LINES: Named = [
  ["line", "shape.line"],
  ["arrow", "shape.arrow"],
  ["elbow", "shape.elbow"],
  ["curved", "shape.curve"],
];
const ORDERS: Named = [
  ["front", "order.front"],
  ["forward", "order.forward"],
  ["backward", "order.backward"],
  ["back", "order.back"],
];
const PLACES: Named = [
  ["left", "place.left"],
  ["center", "place.center"],
  ["right", "place.right"],
  ["top", "place.top"],
  ["middle", "place.middle"],
  ["bottom", "place.bottom"],
  ["distributeHorizontal", "place.across"],
  ["distributeVertical", "place.down"],
];
const TRANSITIONS: Named = [
  ["none", "motion.none"],
  ["fade", "motion.fade"],
  ["push", "motion.push"],
  ["wipe", "motion.wipe"],
  ["split", "motion.split"],
  ["cut", "motion.cut"],
];
/** They come in, draw the eye, and go out. */
const ANIMATIONS: Named = [
  ["none", "motion.none"],
  ["appear", "motion.appear"],
  ["fade", "motion.fade"],
  ["flyIn", "motion.flyIn"],
  ["wipe", "motion.wipe"],
  ["zoom", "motion.zoom"],
  ["pulse", "motion.pulse"],
  ["spin", "motion.spin"],
  ["growShrink", "motion.growShrink"],
  ["disappear", "motion.disappear"],
  ["fadeOut", "motion.fadeOut"],
  ["flyOut", "motion.flyOut"],
  ["wipeOut", "motion.wipeOut"],
  ["zoomOut", "motion.zoomOut"],
];
const STARTS: Named = [
  ["onClick", "motion.onClick"],
  ["withPrevious", "motion.withPrevious"],
  ["afterPrevious", "motion.afterPrevious"],
];
const WIDTHS = [0.5, 1, 1.5, 2.25, 3, 4.5, 6];
const NONE = "none";

const OTHER = "other";

const hex = (color: string | undefined) => color?.replace("#", "").toLowerCase();
/** A fill or a line: one colour, none, or what no choice here sets (the theme's, a gradient). */
const filling = (color: string | undefined) =>
  color === NONE || color?.startsWith("#") ? (hex(color) ?? OTHER) : OTHER;
/** What the selection has, of what a choice sets. */
const valuesOf = ({
  format: f,
  geometry: g,
  slides,
  currentSlide,
  selection,
  animations,
}: EditorSnapshot) => ({
  font: f?.fontFamily ?? "",
  size: f?.fontSize ? String(f.fontSize) : "",
  color: hex(f?.color) ?? "",
  spacing: "",
  layout: slides[currentSlide]?.layoutId ?? "",
  fill: g?.kind === "shape" ? filling(g.fill) : "",
  lineColor: g ? filling(g.lineColor) : "",
  lineWidth: g?.lineWidth ? String(g.lineWidth) : "",
  align: f?.align ?? "",
  kind: selection.kind,
  transition: animations?.transition.kind ?? NONE,
  animated: !!animations?.editable,
  /** The animations of the shape that is selected, when it is one. */
  effects: (animations?.effects ?? [])
    .filter(
      ({ nodeId }) =>
        selection.kind === "shapes" &&
        selection.nodeIds.length === 1 &&
        nodeId === selection.nodeIds[0],
    )
    .map(({ id, preset, trigger }) => ({ id, preset: preset ?? OTHER, trigger })),
  slide: currentSlide,
  slides: slides.length,
});

/** The presentation's tools, for the page's toolbox and menus; only the show while it is read. */
export function usePptxTools(
  editor: PptxEditorInstance | null,
  { editable, unsaved, saving, save }: Editing,
  t: Translate,
  ask: { link(): void; picture(): void; find(): void },
): readonly EditorTool[] {
  const asked = useRef(ask);
  asked.current = ask;
  const show = useRef(useSlideshow());
  show.current = useSlideshow();
  // a mark for each command: whether it can run now, and whether it is on
  const states = useEditorState(() =>
    COMMANDS.map(({ slot, pressed }) => {
      const { enabled, active } = toolbarCommandState(editor, slot);
      return `${enabled ? 1 : 0}${pressed && active ? 1 : 0}`;
    }).join(),
  );
  const values = useEditorState((s) => JSON.stringify(valuesOf(s)));
  const fonts = useEditorState(() => [...(editor?.fontFamilies() ?? [])].sort().join("\n"));
  const layouts = useSlideLayouts();
  return useMemo(() => {
    if (!editor) return [];
    const is = JSON.parse(values) as ReturnType<typeof valuesOf>;
    const at: At | undefined =
      is.kind === "shapes" ? "shape" : is.kind === "text" ? "text" : undefined;
    const beside = (on: readonly At[] | undefined) =>
      at && on?.includes(at) ? { atSelection: true } : {};
    const tool = (
      id: string,
      group: string,
      menu: string,
      icon: string | undefined,
      run: () => void,
      more: Partial<EditorTool> = {},
    ): EditorTool => ({
      id,
      label: t(`edit.${id}` as LabelKey),
      ...(icon ? { icon } : { menuOnly: true }),
      group,
      menu,
      run,
      ...more,
    });
    const play = tool("present", "present", "view", "play", () => show.current.start("current"), {
      enabled: is.slides > 0,
    });
    if (!editable) return [play];
    const now = states.split(",");
    const of = new Map(
      COMMANDS.map(({ id, slot, group, menu, icon, key, pressed, at: on }, i) => [
        id,
        tool(
          id,
          group,
          menu,
          icon,
          () => {
            runToolbarCommand(editor, slot);
            editor.focus();
          },
          {
            enabled: now[i]?.[0] === "1",
            ...(pressed ? { pressed: now[i]?.[1] === "1" } : {}),
            ...(key ? { key } : {}),
            ...beside(on),
          },
        ),
      ]),
    );
    const some = (...ids: string[]) => ids.flatMap((id) => of.get(id) ?? []);
    const choice = (
      id: string,
      group: string,
      menu: string,
      value: string,
      choices: readonly (readonly [id: string, label: string])[],
      set: (id: string) => EditorCommand | null,
      more: Partial<EditorTool> = { menuOnly: true },
    ): EditorTool => ({
      id,
      label: t(`edit.${id}` as LabelKey),
      group,
      menu,
      value: {
        type: "choice",
        is: value,
        // what is there is a choice too, also when it is none of the usual ones
        choices: [
          ...(value && !choices.some(([known]) => known === value) ? [[value, value]] : []),
          ...choices,
        ].map(([id = "", label = ""]) => ({ id, label })),
        set: (chosen) => void act(editor, set(chosen)),
      },
      ...more,
    });
    const named = (of: Named) => of.map(([value, name]) => [value, t(name)] as const);
    const numbers = (of: readonly number[]) =>
      of.map((n) => [String(n), n.toLocaleString(t("viewer.locale"))] as const);
    const slot =
      (slot: ChromeSlotId, to: (id: string) => unknown = (id) => id) =>
      (id: string) =>
        commandForSlotValue(slot, to(id), editor);
    const color = (id: string) => (id === NONE ? null : `#${id}`);
    const filled = (value: string) => [
      ...(value === OTHER ? [[OTHER, t("color.other")] as const] : []),
      [NONE, t("color.none")] as const,
      ...named(COLORS),
    ];
    const fill = (slot: ChromeSlotId) => (id: string) =>
      id === OTHER ? null : commandForSlotValue(slot, color(id), editor);
    const { slide } = is;
    const animation = is.effects[0]?.preset ?? NONE;
    const moving = (of: Named, value: string) => [
      ...named(of),
      ...(value === OTHER ? [[OTHER, t("motion.other")] as const] : []),
    ];
    return [
      tool("save", "file", "file", "save", () => void save(), {
        key: "Ctrl+S",
        enabled: unsaved && !saving,
      }),
      ...some("undo", "redo"),
      tool("find", "find", "edit", "search", () => asked.current.find(), { key: "Ctrl+F" }),
      play,
      ...some("newSlide"),
      choice(
        "layout",
        "slide",
        "format",
        is.layout,
        layouts.map(({ id, name }) => [id, name] as const),
        slot("slide.layout"),
      ),
      tool("duplicateSlide", "slide", "edit", undefined, () =>
        act(editor, { type: "duplicateSlide", index: slide }),
      ),
      tool(
        "slideUp",
        "slide",
        "edit",
        undefined,
        () => act(editor, { type: "moveSlide", from: slide, to: slide - 1 }),
        { enabled: slide > 0 },
      ),
      tool(
        "slideDown",
        "slide",
        "edit",
        undefined,
        () => act(editor, { type: "moveSlide", from: slide, to: slide + 1 }),
        { enabled: slide < is.slides - 1 },
      ),
      ...some("hideSlide"),
      tool(
        "deleteSlide",
        "slide",
        "edit",
        undefined,
        () => act(editor, { type: "deleteSlide", index: slide }),
        { enabled: is.slides > 1 },
      ),
      ...some("textBox"),
      tool("picture", "insert", "insert", "picture", () => asked.current.picture()),
      tool("table", "insert", "insert", "table", () => {
        act(editor, { type: "insertTable", rows: 3, cols: 3 });
      }),
      choice("shape", "insert", "insert", "", named(SHAPES), slot("insert.shape")),
      choice("line", "insert", "insert", "", named(LINES), slot("insert.line")),
      tool("link", "insert", "insert", "link", () => asked.current.link(), {
        ...beside(["text", "shape"]),
        enabled: !!at,
      }),
      choice(
        "font",
        "font",
        "format",
        is.font,
        fonts.split("\n").map((name) => [name, name] as const),
        slot("font.family"),
        { menuOnly: true, ...beside(["text"]) },
      ),
      choice("size", "font", "format", is.size, numbers(SIZES), slot("font.size", Number), {
        menuOnly: true,
        label: t("edit.fontSize"),
        ...beside(["text"]),
      }),
      ...some("bold", "italic", "underline", "strike", "superscript", "subscript", "clear"),
      choice("color", "color", "format", is.color, named(COLORS), slot("text.color", color)),
      ...some("bullets", "numbers", "indent", "outdent"),
      ...SIDES.map(([id, align]) =>
        tool(
          id,
          "align",
          "format",
          `align-${id}`,
          () => act(editor, slot("paragraph.align")(align)),
          { pressed: is.align === align, enabled: !!at, ...beside(["text"]) },
        ),
      ),
      choice(
        "spacing",
        "spacing",
        "format",
        is.spacing,
        numbers(SPACINGS),
        slot("list.lineSpacing", Number),
        { menuOnly: true, label: t("edit.lineSpacing") },
      ),
      choice("fill", "shape", "format", is.fill, filled(is.fill), fill("shape.fill"), {
        menuOnly: true,
        enabled: !!is.fill,
        ...(is.fill ? beside(["shape"]) : {}),
      }),
      choice(
        "lineColor",
        "shape",
        "format",
        is.lineColor,
        filled(is.lineColor),
        fill("shape.lineColor"),
      ),
      choice(
        "lineWidth",
        "shape",
        "format",
        is.lineWidth,
        numbers(WIDTHS),
        slot("shape.lineWidth", Number),
      ),
      choice(
        "transition",
        "motion",
        "format",
        is.transition,
        moving(TRANSITIONS, is.transition),
        (id) => (id === OTHER ? null : ({ type: "setTransition", kind: id } as EditorCommand)),
      ),
      choice(
        "animation",
        "motion",
        "format",
        animation,
        moving(ANIMATIONS, animation),
        (id) => {
          if (id !== OTHER && id !== animation) animate(editor, id, is.effects);
          return null;
        },
        { menuOnly: true, enabled: at === "shape" && is.animated },
      ),
      choice(
        "animationStart",
        "motion",
        "format",
        is.effects[0]?.trigger ?? "",
        named(STARTS),
        (trigger) =>
          ({
            type: "setAnimationTiming",
            effectId: is.effects[0]?.id,
            trigger,
          }) as EditorCommand,
        { menuOnly: true, enabled: is.animated && is.effects.length > 0 },
      ),
      choice("order", "arrange", "format", "", named(ORDERS), slot("arrange.order")),
      choice("place", "arrange", "format", "", named(PLACES), slot("arrange.align")),
      ...some("groupObjects", "ungroup", "duplicate", "delete"),
    ];
  }, [editor, editable, unsaved, saving, save, states, values, fonts, layouts, t]);
}

/** The menu of the thing under the pointer: a slide at the side, or what is on the slide. */
export function PptxMenu(p: {
  t: Translate;
  editor: PptxEditorInstance;
  at: { x: number; y: number };
  slides: boolean;
  onClose(): void;
}) {
  const { t, editor } = p;
  const entry = (label: LabelKey, slot: ChromeSlotId, more = {}): PointMenuEntry[] =>
    toolbarCommandState(editor, slot).enabled
      ? [
          {
            label: t(label),
            onSelect: () => {
              runToolbarCommand(editor, slot);
              editor.focus();
            },
            ...more,
          },
        ]
      : [];
  const { selectedSlides: indices, slides } = editor.snapshot();
  const items: PointMenuEntry[] = p.slides
    ? [
        ...entry("edit.newSlide", "slide.add"),
        {
          label: t("edit.duplicateSlide"),
          onSelect: () => act(editor, { type: "duplicateSlides", indices }),
        },
        ...entry("edit.hideSlide", "slide.hide"),
        ...(slides.length > indices.length
          ? [
              {
                label: t("edit.deleteSlide"),
                destructive: true,
                separator: true,
                onSelect: () => act(editor, { type: "deleteSlides", indices }),
              },
            ]
          : []),
      ]
    : [
        ...entry("edit.cut", "edit.cut"),
        ...entry("edit.copy", "edit.copy"),
        ...entry("edit.paste", "edit.paste"),
        ...entry("edit.rowAbove", "table.insertRowAbove", { separator: true }),
        ...entry("edit.rowBelow", "table.insertRowBelow"),
        ...entry("edit.columnLeft", "table.insertColumnLeft"),
        ...entry("edit.columnRight", "table.insertColumnRight"),
        ...entry("edit.duplicate", "more.duplicate", { separator: true }),
        ...entry("edit.groupObjects", "arrange.group"),
        ...entry("edit.ungroup", "arrange.ungroup"),
        ...entry("edit.delete", "more.delete", { destructive: true }),
      ];
  return <PointMenu label={t("viewer.more")} at={p.at} items={items} onClose={p.onClose} />;
}
