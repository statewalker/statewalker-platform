// The diagrams of a text (its ```mermaid blocks), drawn in the preview by Mermaid, which is loaded
// when the first one is there. A diagram is shown as a picture: as such it runs no script and loads
// nothing from other sites, whatever its text asks for. One for the light theme and one for the
// dark, so that the page's theme can change with the diagram there.

import type { Mermaid } from "mermaid";

const THEMES = [
  ["default", "dark:hidden"],
  ["dark", "hidden dark:block"],
] as const;

let loading: Promise<Mermaid> | undefined;
const loaded = () => {
  loading ??= import("mermaid").then(({ createMermaid }) => {
    const mermaid = createMermaid();
    mermaid.initialize({ startOnLoad: false, securityLevel: "strict" });
    return mermaid;
  });
  // the next diagram asks again, as after a lost connection
  loading.catch(() => {
    loading = undefined;
  });
  return loading;
};

let drawn = 0;

/** Draws each of `places` (`data-diagram`) that is not drawn yet, in place of its code. Where it
 * can't be drawn its code stays, and why is said under it. */
export async function drawDiagrams(places: readonly HTMLElement[]): Promise<void> {
  const fresh = places.filter((place) => place.dataset.diagram === "");
  for (const place of fresh) place.dataset.diagram = "drawing";
  await Promise.all(fresh.map(draw));
}

async function draw(place: HTMLElement): Promise<void> {
  const source = place.querySelector("code")?.textContent ?? "";
  try {
    const mermaid = await loaded();
    const pictures: HTMLElement[] = [];
    for (const [theme, shown] of THEMES) {
      const config = { theme };
      const { svg, width, height, diagramType } = await mermaid.render(
        `diagram-${++drawn}`,
        source,
        { config },
      );
      const picture = document.createElement("img");
      picture.className = `${shown} h-auto max-w-full`;
      picture.width = Math.ceil(width);
      picture.height = Math.ceil(height);
      // its words, for who hears the page
      picture.alt = `${diagramType}: ${source.trim()}`;
      picture.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
      pictures.push(picture);
    }
    place.replaceChildren(...pictures);
    place.dataset.diagram = "drawn";
  } catch (e) {
    const why = document.createElement("p");
    why.className = "text-muted-foreground text-xs whitespace-pre-wrap";
    why.textContent = String((e as Error)?.message ?? e);
    place.append(why);
    place.dataset.diagram = "failed";
  }
}
