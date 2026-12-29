// What an installed fragment's own styles reach (src/internal/fragment-scope.tsx): its views and
// what they draw elsewhere in the page, not what the page draws in them.

import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  FragmentScope,
  PageScope,
  Popover,
  PopoverContent,
  PopoverTrigger,
  SameScope,
} from "../src/index.js";

afterEach(cleanup);
const ID = "org.example.x";
const scopeOf = (text: string) =>
  screen.getByText(text).closest("[data-fragment]")?.getAttribute("data-fragment");

const views = (
  <>
    <p>own</p>
    <SameScope>
      <p>drawn elsewhere</p>
    </SameScope>
    <PageScope>
      <p>of the page</p>
      <SameScope>
        <p>of the page, elsewhere</p>
      </SameScope>
    </PageScope>
    <Popover open>
      <PopoverTrigger>open</PopoverTrigger>
      <PopoverContent>in a popover</PopoverContent>
    </Popover>
    <Dialog open>
      <DialogContent aria-describedby={undefined}>
        <DialogTitle>in a dialog</DialogTitle>
      </DialogContent>
    </Dialog>
  </>
);

it("marks a fragment's views, and their popovers and dialogs at the page's end", () => {
  render(<FragmentScope id={ID}>{views}</FragmentScope>);
  for (const text of ["own", "drawn elsewhere", "in a popover", "in a dialog"])
    expect(scopeOf(text), text).toBe(ID);
  for (const text of ["of the page", "of the page, elsewhere"])
    expect(scopeOf(text), text).toBe("");
});

it("adds nothing to the views of the page's own build", () => {
  render(views);
  expect(document.querySelector("[data-fragment]")).toBeNull();
});
