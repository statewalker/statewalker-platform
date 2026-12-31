// Opening a file at a place of it: the document of the tab is told where to go, at once or as soon
// as it can, and no other document is.

import { render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { openFile, pageTabs } from "../../src/shell/page-tabs.js";
import { PanelId } from "../../src/shell/panel.js";
import { Places, pagePlaces } from "../../src/shell/places.js";
import { useDocument } from "../../src/shell/tools.js";

afterEach(() => vi.restoreAllMocks());

const at = (surfaceId: string, panelId = "tab") => ({ panelId, surfaceId });

it("goes at once in a document that is shown", () => {
  const places = new Places();
  const go = vi.fn();
  places.publish(at("a.pdf"), {}, go);
  places.go(at("a.pdf"), { page: 3 });
  expect(go.mock.calls).toEqual([[{ page: 3 }]]);
});

it("goes once the document can, to the last place asked for, one time", async () => {
  const places = new Places();
  const go = vi.fn();
  places.go(at("a.pdf"), { page: 3 });
  places.go(at("a.pdf"), { page: 4 });
  places.publish(at("a.pdf"), {}, undefined);
  places.publish(at("a.pdf"), {}, go);
  places.publish(at("a.pdf"), {}, go);
  await Promise.resolve();
  expect(go.mock.calls).toEqual([[{ page: 4 }]]);
});

it("leaves the document the tab showed before, and the same one in another tab", async () => {
  const places = new Places();
  const [before, other, now] = [vi.fn(), vi.fn(), vi.fn()];
  places.publish(at("a.pdf"), {}, before);
  places.publish(at("b.pdf", "tab 2"), {}, other);
  places.go(at("b.pdf"), { page: 2 });
  places.publish(at("b.pdf"), {}, now);
  await Promise.resolve();
  expect([before, other, now].map((go) => go.mock.calls.length)).toEqual([0, 0, 1]);
});

it("does not ask a component no longer drawn", () => {
  const places = new Places();
  const by = {};
  const go = vi.fn();
  places.publish(at("a.pdf"), by, go);
  places.retire(by);
  places.go(at("a.pdf"), { page: 2 });
  expect(go).not.toHaveBeenCalled();
});

it("openFile tells the tab's own viewer, once it is ready", async () => {
  vi.spyOn(pageTabs, "open").mockResolvedValue("tab-1");
  vi.spyOn(pageTabs, "surfaceOf").mockReturnValue("editor:resource://p/a.pdf");
  const go = vi.fn();
  function Viewer({ ready }: { ready: boolean }) {
    useDocument("editor:resource://p/a.pdf", { goTo: ready ? go : undefined });
    return null;
  }
  const drawn = (ready: boolean) => (
    <PanelId.Provider value="tab-1">
      <Viewer ready={ready} />
    </PanelId.Provider>
  );
  const { rerender, unmount } = render(drawn(false));
  await openFile("resource://p/a.pdf", { place: { page: 7 } });
  expect(go).not.toHaveBeenCalled();
  rerender(drawn(true));
  await Promise.resolve();
  expect(go.mock.calls).toEqual([[{ page: 7 }]]);
  // a link names a section alone: its place is looked up
  const placeOf = vi.spyOn(pageTabs, "placeOf").mockResolvedValue({ page: 4, section: "page-4" });
  await openFile("resource://p/a.pdf", { place: { section: "page-4" } });
  expect(go).toHaveBeenLastCalledWith({ page: 4, section: "page-4" });
  await openFile("resource://p/a.pdf", { place: { page: 5, section: "page-5" } });
  expect(placeOf).toHaveBeenCalledTimes(1);
  unmount();
  go.mockClear();
  pagePlaces.go({ panelId: "tab-1", surfaceId: "editor:resource://p/a.pdf" }, { page: 8 });
  expect(go).not.toHaveBeenCalled();
});
