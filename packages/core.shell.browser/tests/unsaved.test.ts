import { expect, it, vi } from "vitest";
import { UnsavedEdits } from "../src/shell/unsaved.js";

it("edits a closed document was left with are unsaved, and nobody can save them until it is open", async () => {
  const edits = new UnsavedEdits();
  const heard = vi.fn();
  edits.subscribe(heard);
  const back = edits.leave("a");
  expect([edits.has("a"), edits.left("a"), edits.left("b")]).toEqual([true, true, false]);
  expect(await edits.save("a")).toBe(false);
  // opened again: the editor has them
  const free = edits.hold("a", async () => true);
  expect(edits.left("a")).toBe(false);
  back();
  expect(await edits.save("a")).toBe(true);
  free();
  expect([edits.has("a"), edits.left("a")]).toEqual([false, false]);
  expect(heard).toHaveBeenCalledTimes(4);
});
