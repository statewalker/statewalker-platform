# @statewalker/fragment.floor-plan

Draws floor plans: walls and doors in a drawing, and the same plan as a model in three dimensions. A door stands in the wall it is put on and goes with it, and a wall that ends near another joins it. The model follows each change, whoever makes it. It is also the example of a fragment that adds kinds of objects to [drawing](../org.statewalker.drawing).

## Provides

<!-- provides:begin (pnpm run docs) -->
**Commands** (`org.statewalker.floor-plan/<name>`)

| Command | Title | Access | Exposed to | Errors |
| --- | --- | --- | --- | --- |
| `show` | Show a Plan in 3D | read | agent | `not-a-drawing`, `not-found` |
| `new` | New Floor Plan | write |  | `no-place` |

**View types**

`org.statewalker.floor-plan/model`

**Menu items and keys**

- File: New Floor Plan (`new`)

**Adapters and resource views**

| Adapter | On | For | View |
| --- | --- | --- | --- |
| `org.statewalker.drawing/object-kinds` | workspace | any |  |
| `org.statewalker.floor-plan/model` | resource | ..drawing | `editor` |
| `system.files/file-actions` | workspace | any |  |
| `system.workbench/help-source` | workspace | any |  |

**Halves**

- Client half (`../client/client.tsx`): the components `PlanModel`.

**Requires**

`system.l10n/api` (adapter)
<!-- provides:end -->

- **`wall`** is a kind of object for `.drawing` files: `{from: {x, y}, to: {x, y}, thick?, high?}`. **`door`** is another: `{w?, high?}`, made with its middle near a wall. A unit of the drawing is a centimeter. A wall is 20 thick and 250 high, a door 90 wide and 210 high, when nobody says otherwise.
- **Tools.** The drawing's editor has Wall and Door among its tools. A wall is dragged from one end to the other, a door is placed with a click.
- **What follows what.** An end of a wall within its thickness of another wall joins it. A door turns into its wall, stays on it when the wall moves, and goes to another wall when it is pulled there. These are parts of the change that caused them, so one Undo takes all of it back.
- **`show`**, also Show in 3D in the menu of a file, opens the plan as a model. Every wall is solid, with openings where its doors are. It needs the right to read the file, and WebGL in the browser.
- An application without this fragment still draws the walls and doors of a file, and moves them, one by one.

## Requires

- `ObjectKinds`, `Drawings` and `DrawingChanged` of [drawing](../org.statewalker.drawing): an application lists both.
- `FileContent` and `FileActions` (`system.files`), `L10n` for its texts, `HelpSource` (`system.workbench`) for its help page.
- `three` draws the model, in the page only.

## Use

```ts
const file = "resource://notes/house.drawing";
const wall = { kind: "wall", props: { from: { x: 0, y: 0 }, to: { x: 400, y: 0 } } };
await app.run(NewDrawing, {
  file,
  steps: [
    { do: "create", id: "north", x: 0, y: 0, ...wall },
    { do: "create", id: "front", kind: "door", x: 130, y: 30 },
  ],
});
// the door stands in the wall, and goes with it
await app.run(EditDrawing, { file, steps: [{ do: "transform", ids: ["north"], move: [0, 50] }] });
await app.run(ShowPlan, { file }); // { surfaceId } of the model
```

## Test

- `tests/app.test.ts` (Node and workerd): doors that go with their walls, walls that join, undo, the model after each change, and what is refused.
- `tests/contract.test.ts`, `tests/l10n.test.ts`: the contract, and the texts in German, French and Russian.

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`core.shell.browser`](../../packages/core.shell.browser), [`core.ui.view-shadcn`](../../packages/core.ui.view-shadcn), [`org.statewalker.drawing`](../org.statewalker.drawing), [`system.files`](../system.files), [`system.l10n`](../system.l10n), [`system.workbench`](../system.workbench).
- Used by: [`apps/kitchen-sink`](../../apps/kitchen-sink).
<!-- layer:end -->
