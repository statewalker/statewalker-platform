// A dialog taller than the window (a form of ten fields on a phone) stays inside it and scrolls, so
// its title and its buttons are in reach (statewalker-platform#783).

import { render, screen } from "@testing-library/react";
import { expect, it } from "vitest";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogTitle,
  Dialog,
  DialogContent,
  DialogTitle,
} from "../src/index.js";

it("keeps a dialog inside the window, its content scrolled", () => {
  render(
    <Dialog open>
      <DialogContent aria-describedby={undefined}>
        <DialogTitle>Mount</DialogTitle>
      </DialogContent>
    </Dialog>,
  );
  expect(screen.getByRole("dialog").className).toMatch(/\bmax-h-dvh\b.*\boverflow-y-auto\b/);
});

it("does the same for a question, and leaves a dialog its own overflow", () => {
  render(
    <AlertDialog open>
      <AlertDialogContent aria-describedby={undefined}>
        <AlertDialogTitle>Sure?</AlertDialogTitle>
      </AlertDialogContent>
    </AlertDialog>,
  );
  expect(screen.getByRole("alertdialog").className).toMatch(/\bmax-h-dvh\b.*\boverflow-y-auto\b/);
  render(
    <Dialog open>
      <DialogContent aria-describedby={undefined} className="overflow-hidden">
        <DialogTitle>Commands</DialogTitle>
      </DialogContent>
    </Dialog>,
  );
  expect(document.querySelector('[role="dialog"]')?.className).not.toContain("overflow-y-auto");
});
