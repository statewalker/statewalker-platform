// The icon bar as it is drawn (rail.tsx), the row a view's buttons go to (slots.tsx), and the menu of
// a text (editor-menu.tsx).

import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { useEditorMenu } from "../../src/shell/editor-menu.js";
import { fitting } from "../../src/shell/fitting.js";
import { PhoneBar } from "../../src/shell/phone.js";
import { Rail } from "../../src/shell/rail.js";
import { TitleTools, titleRows } from "../../src/shell/slots.js";
import { pageTools } from "../../src/shell/tools.js";

afterEach(cleanup);

it("a button per view, pressed while it is on show, with the view's menu", () => {
  const onClick = vi.fn();
  const onMenu = vi.fn();
  render(
    <Rail
      label="Views"
      views={[
        { id: "files", title: "Explorer", icon: "files", pressed: true, onClick, onMenu },
        { id: "git", title: "Git", icon: "git-branch", pressed: false, onClick() {} },
      ]}
      foot={[{ id: "views", title: "All Views", icon: "blocks", onClick() {} }]}
    />,
  );
  const files = screen.getByRole("button", { name: "Explorer" });
  expect(files.getAttribute("aria-pressed")).toBe("true");
  expect(screen.getByRole("button", { name: "Git" }).getAttribute("aria-pressed")).toBe("false");
  expect(screen.getByRole("button", { name: "All Views" }).hasAttribute("aria-pressed")).toBe(
    false,
  );
  fireEvent.click(files);
  expect(onClick).toHaveBeenCalledTimes(1);
  fireEvent.contextMenu(files, { clientX: 5, clientY: 7 });
  expect(onMenu).toHaveBeenCalledWith({ x: 5, y: 7 });
});

it("the application's places are named in a list, the one in front told, on a phone too", () => {
  const go = vi.fn();
  const files = { id: "files", icon: "files", pressed: true };
  const build = { id: "build", icon: "hammer", pressed: false };
  const names = () =>
    within(screen.getByRole("list", { name: "Places" }))
      .getAllByRole("button")
      .map((b) => [b.textContent, b.getAttribute("aria-current"), b.getAttribute("aria-pressed")]);
  const expected = [
    ["Files", "true", null],
    ["Build", null, null],
  ];
  const buttons = [
    { ...files, title: "Files", onClick() {} },
    { ...build, title: "Build", onClick: go },
  ];
  render(<Rail label="Views" places={{ label: "Places", buttons }} views={[]} foot={[]} />);
  expect(names()).toEqual(expected);
  fireEvent.click(screen.getByRole("button", { name: "Build" }));
  expect(go).toHaveBeenCalledTimes(1);
  cleanup();
  const actions = [
    { ...files, label: "Files", run() {} },
    { ...build, label: "Build", run: go },
  ];
  render(<PhoneBar label="Page" places={{ label: "Places", actions }} actions={[]} />);
  expect(names()).toEqual(expected);
  fireEvent.click(screen.getByRole("button", { name: "Build" }));
  expect(go).toHaveBeenCalledTimes(2);
});

it("a view's buttons are in its title row while there is one, else where they stand", () => {
  const row = document.body.appendChild(document.createElement("div"));
  const view = render(
    <main>
      <TitleTools surfaceId="files">
        <button type="button">New File</button>
      </TitleTools>
    </main>,
  );
  const within = (e: Element) => e.contains(screen.getByRole("button"));
  expect(within(view.container)).toBe(true);
  let gone = () => {};
  act(() => {
    gone = titleRows.give("files", row);
  });
  expect([within(row), within(view.container)]).toEqual([true, false]);
  act(() => gone());
  expect(within(view.container)).toBe(true);
  row.remove();
});

it("what fits in a row, with room kept for the button of the rest", () => {
  expect(fitting([30, 30, 30], 90, 30)).toBe(3);
  expect(fitting([30, 30, 30], 89, 30)).toBe(1);
  expect(fitting([30, 30], 10, 30)).toBe(0);
});

it("a text has a menu of what its editor offers there; without any, the browser's own", async () => {
  function Panel() {
    const { menu, onContextMenu } = useEditorMenu("code");
    return (
      // biome-ignore lint/a11y/noStaticElementInteractions: as the page's panel
      <div onContextMenu={onContextMenu}>
        {menu}
        <div contentEditable suppressContentEditableWarning>
          text
        </div>
        <p>beside</p>
      </div>
    );
  }
  render(<Panel />);
  const text = screen.getByText("text");
  // jsdom does not work it out
  Object.defineProperty(text, "isContentEditable", { value: true });
  expect(fireEvent.contextMenu(text)).toBe(true);
  const run = vi.fn();
  act(() =>
    pageTools.publish("code", {}, [
      { id: "definition", label: "Go to Definition", context: true, run },
      { id: "undo", label: "Undo", run() {} },
    ]),
  );
  expect(fireEvent.contextMenu(screen.getByText("beside"))).toBe(true);
  expect(fireEvent.contextMenu(text, { shiftKey: true })).toBe(true);
  expect(fireEvent.contextMenu(text)).toBe(false);
  const names = (await screen.findAllByRole("menuitem")).map((e) => e.textContent);
  expect(names[0]).toBe("Go to Definition");
  expect(names).toHaveLength(5);
  fireEvent.click(screen.getByRole("menuitem", { name: "Go to Definition" }));
  expect(run).toHaveBeenCalledTimes(1);
  act(() => pageTools.keep([]));
});
