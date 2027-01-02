// A file of very many shapes as the drawing's editor works on it. Its features stand in tables
// (@statewalker/geo.shape-tiles); what somebody works on is brought into a small scene
// (src/model/scene.ts), so a hand and the steps of a change are those of a drawing.

import {
  boxOfEdges,
  type Changed,
  DOT,
  dotAt,
  edgesIn,
  edgesOf,
  FINE,
  LONG,
  type Projection,
  type Row,
  rewritten,
  ShapeTables,
  seenOf,
  within,
} from "@statewalker/geo.shape-tiles";
import { MAX_UNDO, type Query, ROWS, type Step } from "../api.js";
import {
  type Drop,
  dropped,
  type Look,
  type Made,
  madeBy,
  type Press,
  partsIn,
  press,
  reachOf,
  selectedOf,
  type Taken,
} from "../hand.js";
import { runStep, Wrong } from "../model/edits.js";
import type { Grab, Keys } from "../model/gestures.js";
import { boundsOf } from "../model/kinds.js";
import type { Box } from "../model/matrix.js";
import { type Node, Scene } from "../model/scene.js";
import { deal } from "../model/slots.js";
import { svgOf } from "../model/svg.js";
import { type Answer, type Ctx, WrongStep } from "../store.js";
import { type As, looksOf, nodeOf, originOf, refuse, shapeOf } from "./nodes.js";

/** The most shapes that one change, a selection or a picture is about. */
export const MOST = 5000;
/** The most that a hand finds around it. */
const NEAR = 300;
/** An object whose props are longer is listed without them. */
const LONG_PROPS = 4000;

const tooMany = () => new Wrong("too-many", { max: MOST });

/** What steps can do here, and not. */
function check(step: Step): void {
  if (["group", "ungroup", "order", "into"].includes(step.do))
    refuse(`a GeoJSON file has no groups, and no order to change: no "${step.do}"`);
  if (step.do === "create" && step.parent) refuse("a GeoJSON file has no groups");
  if (step.do === "set" && (step.hidden !== undefined || step.locked !== undefined))
    refuse("in a GeoJSON file nothing is hidden or locked");
  if ("style" in step && step.style?.dash?.length) refuse("a GeoJSON file has no dashed lines");
}

export class Shapes extends ShapeTables {
  readonly slots = 1;
  /** How large points are where a hand works, in units. */
  #dot = DOT;

  constructor(ctx: Ctx) {
    super(ctx, { undo: MAX_UNDO });
  }

  /** A scene of these shapes alone. */
  #scene(rows: Iterable<Row>, as?: As): Scene {
    const scene = new Scene();
    for (const row of rows) scene.bring(nodeOf(seenOf(row), as));
    return scene;
  }
  /** What a hand works with: those selected, those at its place, and the larger ones around. */
  #around({ ids, at, zoom, seen }: Pick<Press, "ids" | "at" | "zoom" | "seen">) {
    this.#dot = dotAt(zoom) / zoom;
    const by = 4 / zoom + this.#dot / 2;
    const scene = this.#scene(
      [
        ...this.named(ids.slice(0, MOST)),
        ...this.in({ x: at.x - by, y: at.y - by, w: 2 * by, h: 2 * by }, NEAR),
        ...this.in(seen, NEAR, 8 / zoom),
      ],
      { zoom },
    );
    return { scene, dealt: deal(scene) };
  }

  // ---- changes -----------------------------------------------------------------------------------

  /** Brings into `scene` what a step is about. */
  #bring(scene: Scene, step: Step): void {
    check(step);
    const bring = (rows: Row[]) => {
      if (scene.nodes.size + rows.length > MOST) throw tooMany();
      for (const row of rows) scene.bring(nodeOf(seenOf(row), { dot: this.#dot }));
    };
    const named = [
      ...("ids" in step ? (step.ids ?? []) : []),
      ...(step.do === "cut" ? [step.by] : []),
      ...(step.do === "fit" ? [step.id] : []),
    ];
    // one that is gone in this change stays so
    const fresh = (id: string | number) => !this.#seen.has(String(id));
    const bringing = named.filter(fresh);
    if (bringing.length > MOST) throw tooMany();
    bring(this.named(bringing));
    for (const id of named) this.#seen.add(id);
    if (step.do !== "cut" || step.ids) return;
    const knife = scene.get(step.by);
    const box = knife && boundsOf(knife, scene);
    if (!box) return;
    const under = this.in(box, MOST + 1).filter((row) => fresh(row.id));
    bring(under);
    for (const { id } of under) this.#seen.add(String(id));
  }
  #seen = new Set<string>();

  /** The feature that `after` is; `before` is absent for one that was made, as a copy or anew. */
  #written(after: Node, before: Node | undefined, projection: Projection): string {
    const from = originOf(before ?? after);
    const placed = before && before.props === after.props && before.m.join() === after.m.join();
    const shape = placed && from ? from.shape : shapeOf(after, from?.shape);
    const { x, y, r, b } = edgesOf(shape.rings);
    // written in degrees and read again it may be a little elsewhere
    if (!within({ x: x - FINE, y: y - FINE, r: r + FINE, b: b + FINE }))
      refuse("it would be too far from the others");
    const text = rewritten(
      (from && this.text(from.id)) ?? undefined,
      {
        form: shape.form,
        looks: looksOf(after, shape, from?.looks ?? {}),
        ...(!placed && { shape }),
        ...(!before && { other: true }),
      },
      projection,
    );
    if (text.length > LONG) refuse("the shape is too long");
    return text;
  }

  /** Makes `steps`, all or none, as one change of `who`. */
  edit(who: string, steps: readonly Step[]): { ids: string[][]; answer: Answer } {
    const ids: string[][] = [];
    const scene = new Scene();
    this.#seen.clear();
    let now = 0;
    try {
      return this.whole(() => {
        const changes = scene.change(() => {
          for (const step of steps) {
            now++;
            this.#bring(scene, step);
            ids.push(runStep(scene, step));
          }
        });
        const { projection } = this;
        const names = new Map<string, string>();
        const rows: Changed[] = [];
        for (const { id, before, after } of changes) {
          const number = before ? Number(id) : this.next();
          if (!before) names.set(id, String(number));
          const was = before ? this.text(number) : null;
          const text = after ? this.#written(after, before, projection) : null;
          rows.push({ id: number, before: was, after: text });
        }
        return {
          ids: ids.map((its) => its.map((id) => names.get(id) ?? id)),
          answer: this.change(who, rows),
        };
      });
    } catch (e) {
      throw e instanceof Wrong ? new WrongStep(Math.max(1, now), e) : e;
    } finally {
      this.#dot = DOT;
    }
  }

  // ---- what is asked -----------------------------------------------------------------------------

  /** What makes something that a page drew by itself (src/hand.ts). */
  made = (what: Made): Step | undefined => madeBy(new Scene(), what);

  press(on: Press): Taken {
    const { scene, dealt } = this.#around(on);
    const { lifted, ...its } = press(scene, dealt, on);
    if (!lifted) return its;
    // all are in the one slot that the tiles have
    const moving = lifted.moving.map((m) => ({ ...m, slot: 0 }));
    return { ...its, lifted: { ...lifted, moving } };
  }
  reach(grab: Grab, keys: Keys) {
    const { scene, dealt } = this.#around(grab);
    return reachOf(scene, dealt, grab, keys);
  }
  /** The steps of a hand that lets go. */
  dropped(drop: Drop): Step[] {
    const { scene, dealt } = this.#around(drop.grab);
    return dropped(scene, dealt, drop);
  }
  /** What is selected; of what there is, only that is listed. */
  look(ids: readonly string[]): Look {
    const rows = this.named(ids.slice(0, MOST));
    const scene = this.#scene(rows);
    const { parts } = partsIn(scene);
    return {
      rev: this.rev,
      selected: selectedOf(scene, ids),
      list: { parts, more: this.count.shown > parts.length },
    };
  }
  within(box: Box): string[] {
    const ids = this.inside(box, MOST);
    if (ids.length > MOST) throw new WrongStep(1, tooMany());
    return ids.map(String);
  }
  rubbed = (): string[] => [];
  enter = (): undefined => undefined;

  svg(): string {
    if (this.count.shown > MOST) throw new WrongStep(1, tooMany());
    return svgOf(this.#scene(this.sql("SELECT * FROM shapes ORDER BY id") as Row[]));
  }

  list({ ids, box, from = 0, rows = ROWS }: Query) {
    let its: Row[];
    let total: number;
    if (ids || box) {
      let all = ids ? this.named(ids) : this.in(box as Box, MOST + 1);
      if (all.length > MOST) throw new WrongStep(1, tooMany());
      if (ids && box) {
        const { x, y, r, b } = edgesIn(box);
        all = all.filter((row) => row.x <= r && row.r >= x && row.y <= b && row.b >= y);
      }
      total = all.length;
      its = all.slice(from, from + rows);
    } else {
      total = this.count.shown;
      its = this.sql("SELECT * FROM shapes ORDER BY id LIMIT ? OFFSET ?", rows, from) as Row[];
    }
    const all = this.box;
    return {
      total,
      ...(all && { box: all }),
      objects: its.map((row) => {
        const object = nodeOf(seenOf(row));
        const long = !ids && JSON.stringify(object.props).length > LONG_PROPS;
        return {
          object: long ? { ...object, props: {} } : object,
          box: boxOfEdges(row),
          ...(long && { cut: true }),
        };
      }),
    };
  }
}
