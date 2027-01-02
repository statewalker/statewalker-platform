// The floor plans' public contract: two kinds of objects for drawings, and the plan in three
// dimensions. A unit of the drawing is a centimeter here.

import { declare, type Infer, s } from "@statewalker/core.sdk/schema";

export const ID = "org.statewalker.floor-plan";
const { command } = declare(ID);

/** The component that shows a plan in three dimensions (client/model.tsx). */
export const PLAN_MODEL = "PlanModel";

const Length = (description: string) =>
  s.number({ minimum: 1, maximum: 100_000, description: `${description}, in centimeters` });
const Place = (description: string) => s.strict({ x: s.number(), y: s.number() }, { description });

/** A wall, as an object of a drawing has it in its `props`. */
export const WallProps = s.strict({
  from: Place("Where its middle line starts"),
  to: Place("And where it ends"),
  thick: s.optional(Length("How thick it is; 20")),
  high: s.optional(Length("How high it is; 250")),
});
export type WallProps = Infer<typeof WallProps>;
/** A door stands in the wall that it is put on, and goes with it. */
export const DoorProps = s.strict({
  w: s.optional(Length("How wide it is; 90")),
  high: s.optional(Length("How high it is; 210")),
  wall: s.optional(s.string({ description: "The wall it is in: found when the door is placed" })),
  at: s.optional(s.number({ description: "How far its middle is from the wall's start" })),
});
export type DoorProps = Infer<typeof DoorProps>;
export const WALL = "wall";
export const DOOR = "door";
export const THICK = 20;
export const HIGH = 250;
export const WIDE = 90;
export const TALL = 210;

export const ShowPlan = command("show", {
  title: "Show a Plan in 3D",
  description:
    "Opens a drawing with walls and doors (.drawing) as a model in three dimensions, which follows each change of the drawing.",
  categories: ["Files"],
  tags: ["drawings.read"],
  keywords: ["3d", "model", "floor plan", "wall", "door", "house", "room", "view"],
  access: "read",
  expose: ["agent"],
  input: s.strict({
    file: s.string({ description: "The drawing's file, by its URI: resource://…/plan.drawing" }),
  }),
  output: s.object({ surfaceId: s.string() }),
  errors: {
    "not-a-drawing": s.object(
      { file: s.string() },
      { description: '"{file}" is no drawing: its name has to end with .drawing' },
    ),
    "not-found": s.object({ file: s.string() }, { description: 'No drawing "{file}"' }),
  },
});

export const NewPlan = command("new", {
  title: "New Floor Plan",
  description:
    "Makes a drawing with the walls of a room and its door to begin with, under a free name in the folder in front or in `folder`, and opens it.",
  categories: ["Files"],
  tags: ["drawings.write"],
  keywords: ["plan", "house", "room", "wall", "3d", "sketch", "draw", "create"],
  access: "write",
  input: s.strict({
    folder: s.optional(s.string({ description: "The folder for it, by its URI" })),
  }),
  output: s.object({ file: s.string() }),
  errors: { "no-place": s.object({ reason: s.string() }, { description: "{reason}" }) },
});
