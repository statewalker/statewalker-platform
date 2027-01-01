// What the page shows while a hand moves something: the objects that it was handed, changed by the
// steps of the state that is the nearest to the pointer, as the server will make them in the end.

import { arrowEnds, type Ends } from "../src/hand.js";
import { runStep } from "../src/model/edits.js";
import { type Gesture, gestureOf, type Keys } from "../src/model/gestures.js";
import { kindOf } from "../src/model/kinds.js";
import type { Point } from "../src/model/matrix.js";
import { type Frame, frameOf } from "../src/model/pick.js";
import { type Found, follow, type Reach } from "../src/model/reach.js";
import { type Change, type Node, Scene } from "../src/model/scene.js";
import type { HandModel } from "../src/views.js";
import type { Live } from "./board.js";

type Lifted = NonNullable<HandModel["lifted"]>;

export class Preview {
  readonly scene: Scene;
  readonly #gesture: Gesture | undefined;
  #reach: Reach;
  #made: Change[] = [];
  /** The choice it was in last: the next one is told of it. */
  way: string | undefined;
  frame: Frame | undefined;
  /** Of an arrow: its ends, and the frames of what they hold on to. */
  ends: Ends | undefined;
  held: Frame[] = [];
  /** The one object that the hand is about, as it is now. */
  one: Node | undefined;
  lines: Found["lines"] = [];
  says = "";
  live: Live[] = [];
  /** Whether what was taken goes from where it was. */
  instead = true;

  constructor(
    readonly lifted: Lifted,
    nodes: readonly Node[],
    /** How many slots there are: what is made new lies in the last. */
    readonly slots: number,
  ) {
    this.scene = new Scene(nodes);
    const holds = (lifted.holds ?? []).map((id) => this.scene.get(id)).filter((n) => !!n);
    this.#gesture = gestureOf(this.scene, lifted.grab, () => holds);
    this.#reach = lifted.reach;
  }

  /** What can be reached with the keys that are held now. */
  reach(reach: Reach): void {
    this.#reach = reach;
  }

  move(at: Point, keys: Keys): void {
    const { scene, lifted } = this;
    scene.change(() => {
      for (const { id, before } of this.#made)
        if (before) scene.put(before);
        else scene.remove(id);
    });
    this.#made = [];
    if (!this.#gesture) return;
    const { state, lines, way } = follow(this.#reach, at, this.way);
    this.way = way;
    this.lines = lines;
    this.says = this.#gesture.says(state);
    const steps = this.#gesture.steps(state, keys);
    let ids: string[] = [...lifted.grab.ids];
    this.#made = scene.change(() => {
      for (const step of steps) ids = runStep(scene, step);
    });
    this.frame = frameOf(scene, ids);
    this.one = ids.length === 1 ? scene.get(ids[0]) : undefined;
    this.ends = arrowEnds(scene, ids);
    const { handle } = lifted.grab;
    this.held =
      this.ends && this.one && handle !== "body"
        ? (kindOf(this.one).follows?.(this.one) ?? [])
            .map((id) => frameOf(scene, [id]))
            .filter((f) => !!f)
        : [];
    const made = this.#made.filter((c) => !c.before);
    this.instead = !made.length;
    this.live = this.instead
      ? lifted.moving
      : made.map(({ id }) => ({ id, slot: Math.max(0, this.slots - 1) }));
  }
}
