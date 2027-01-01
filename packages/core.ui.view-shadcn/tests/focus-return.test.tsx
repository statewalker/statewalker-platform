// A dialog that closes gives the keys back to what had them (statewalker-platform#928).

import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { Dialog, DialogContent, DialogTitle } from "../src/index.js";

afterEach(cleanup);

function Page({ open, item = true }: { open: boolean; item?: boolean }) {
  return (
    <>
      <div tabIndex={0} role="tree" aria-label="Files">
        {item ? <button type="button">Rename</button> : null}
      </div>
      {open ? (
        <Dialog open>
          <DialogContent aria-describedby={undefined}>
            <DialogTitle>New folder</DialogTitle>
            {/* biome-ignore lint/a11y/noAutofocus: a field that takes the keys itself */}
            <input aria-label="Name" autoFocus />
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  );
}
/** The dialog's focus is given back in a timer of Radix's. */
const settled = () => act(() => new Promise((done) => setTimeout(done, 20)));

it("goes back to what had the keys", async () => {
  const { rerender } = render(<Page open={false} />);
  screen.getByRole("button", { name: "Rename" }).focus();
  rerender(<Page open />);
  await settled();
  expect(document.activeElement).not.toBe(document.body);
  expect(screen.queryByRole("dialog")?.contains(document.activeElement)).toBe(true);
  rerender(<Page open={false} />);
  await settled();
  expect(document.activeElement?.textContent).toBe("Rename");
});

it("goes to what was around it when it is gone", async () => {
  const { rerender } = render(<Page open={false} />);
  screen.getByRole("button", { name: "Rename" }).focus();
  rerender(<Page open />);
  await settled();
  rerender(<Page open={false} item={false} />);
  await settled();
  expect(document.activeElement).toBe(screen.getByRole("tree"));
});

it("waits for a button that was disabled while the dialog was open", async () => {
  const Asks = ({ open, busy }: { open: boolean; busy: boolean }) => (
    <>
      <div tabIndex={0} role="tree" aria-label="Files">
        <button type="button" disabled={busy}>
          Put
        </button>
      </div>
      {open ? (
        <Dialog open>
          <DialogContent aria-describedby={undefined}>
            <DialogTitle>Page</DialogTitle>
          </DialogContent>
        </Dialog>
      ) : null}
    </>
  );
  const { rerender } = render(<Asks open={false} busy={false} />);
  const put = screen.getByRole<HTMLButtonElement>("button", { name: "Put" });
  put.focus();
  rerender(<Asks open={false} busy />);
  // as a browser does with a button that is disabled
  act(() => put.blur());
  rerender(<Asks open busy />);
  await settled();
  rerender(<Asks open={false} busy />);
  await settled();
  expect(document.activeElement).toBe(document.body);
  rerender(<Asks open={false} busy={false} />);
  await act(() => new Promise((done) => setTimeout(done, 100)));
  expect(document.activeElement).toBe(put);
});
