// Where the entries of the menu bar are, for a text that tells a person the way (the help).

import { expect, it } from "vitest";
import { menuOfPlaces } from "../src/shell/app-places.js";
import { pathsOf } from "../src/shell/menus.js";

it("says the submenus on the way, those of the application's places too", () => {
  const view = {
    title: "Ansicht",
    items: [
      { command: "x/team", title: "Team" },
      { command: "x/guest", title: "Gast" },
      { command: "x/sharer", title: "Teilen mit" },
      { command: "x/search", title: "Suche" },
      { command: "x/other", title: "Anderes" },
    ],
  };
  const places = [
    {
      id: "share",
      title: { en: "Share", de: "Teilen" },
      icon: "users",
      views: [
        "x/team",
        { title: { de: "Freigaben", en: "Sharing" }, icon: "share", tabs: ["x/guest", "x/sharer"] },
      ],
    },
    // a submenu of one entry is that entry itself
    { id: "find", title: { en: "Find" }, icon: "search", views: ["x/search"] },
  ];
  const titles = { others: "Weitere", perspective: "Perspektive" };
  const paths = pathsOf([menuOfPlaces(view, places as never, "de", titles)]);
  const way = (command: string) => paths.find((p) => p.command === command)?.path;
  expect(way("x/team")).toEqual(["Ansicht", "Teilen", "Team"]);
  expect(way("x/guest")).toEqual(["Ansicht", "Teilen", "Freigaben", "Gast"]);
  expect(way("x/search")).toEqual(["Ansicht", "Suche"]);
  expect(way("x/other")).toEqual(["Ansicht", "Anderes"]);
});
