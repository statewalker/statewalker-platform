// `VectorNote`: a drawing in a note. It is a picture there, which needs no WebGL and prints as
// sharp as the text, until somebody clicks it: then the drawing itself is in its place, with its
// tools. A page has room for few canvases of WebGL, and a note may show many drawings.

import { PlacedDocument, useModel } from "@statewalker/core.shell.browser";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { ID } from "../src/api.js";
import { LABELS, type Label } from "../src/labels.js";
import { FONTS } from "../src/layers.js";
import type { EditorModel } from "../src/views.js";
import { addFonts } from "./font.js";
import { routed } from "./page.js";

const Editor = lazy(() => import("./editor.js"));

/** The picture as an element, its texts in the letters that were measured. */
function pictureIn(text: string): SVGSVGElement | undefined {
  const root = new DOMParser().parseFromString(text, "image/svg+xml").documentElement;
  if (!(root instanceof SVGSVGElement)) return undefined;
  addFonts();
  const family = [...FONTS.map((name) => `"${name}"`), "sans-serif"].join(", ");
  for (const words of root.querySelectorAll("text")) words.setAttribute("font-family", family);
  root.setAttribute("aria-hidden", "true");
  // no larger than it is drawn, and never higher than a screen
  root.setAttribute("class", "mx-auto block h-auto max-h-[80vh] max-w-full");
  return document.importNode(root, true);
}

export default function VectorNote(props: ComponentProps) {
  const { client, surfaceId } = props;
  const shared = useModel(client, surfaceId) as EditorModel;
  const place = useRef<HTMLSpanElement>(null);
  const [height, setHeight] = useState<number>();
  const [drawn, setDrawn] = useState(false);
  const working = height !== undefined;
  const back = useRef(false);
  const { picture, box, problem, title } = shared;
  const { rev } = shared.changed ?? {};
  const t = (key: Label) => shared.labels?.[key] ?? LABELS[key];

  // each change (`rev`) is another picture
  useEffect(() => {
    if (!picture || working) return;
    let over = false;
    void routed(ID, picture.replace(`fragment://${ID}/`, ""))
      .then((bytes) => {
        const element = pictureIn(new TextDecoder().decode(bytes));
        if (over || !element) return;
        place.current?.replaceChildren(element);
        setDrawn(true);
      })
      .catch((e) => console.warn("The drawing:", e));
    return () => {
      over = true;
    };
  }, [picture, rev, working]);

  // `here`: whoever worked in it goes on from its picture, and is not where they went instead
  const done = (here: boolean) => {
    back.current = here;
    setHeight(undefined);
    setDrawn(false);
  };
  if (problem) return <p className="text-muted-foreground text-sm">{problem}</p>;
  if (!working)
    return (
      <button
        ref={(button) => {
          if (button && back.current) button.focus({ preventScroll: true });
          back.current = false;
        }}
        type="button"
        data-drawing={title}
        aria-label={t("work").replace("{name}", title ?? "")}
        className="block w-full cursor-pointer overflow-hidden rounded-md border bg-white p-2 focus-visible:outline-2 focus-visible:outline-ring"
        // with the room for its tools
        onClick={(e) => setHeight(Math.min(720, Math.max(360, e.currentTarget.offsetHeight + 80)))}
      >
        <span ref={place} className="contents" />
        {drawn && !box && <span className="text-neutral-500 text-sm">{t("empty")}</span>}
      </button>
    );
  return (
    <PlacedDocument
      surfaceId={surfaceId}
      className="relative overflow-hidden rounded-md border"
      left={() => done(false)}
    >
      {/* biome-ignore lint/a11y/noStaticElementInteractions: Escape is the canvas's own as long as it has something to give up */}
      <div
        className="flex min-w-0 flex-1 flex-col"
        style={{ height }}
        onKeyDown={(e) => {
          if (e.key === "Escape" && !e.defaultPrevented) done(true);
        }}
      >
        <Suspense fallback={null}>
          <Editor {...props} inHand />
        </Suspense>
      </div>
      <button
        type="button"
        className="absolute end-2 bottom-2 rounded-md border bg-background px-3 py-1 text-sm shadow-sm hover:bg-muted"
        onClick={() => done(true)}
      >
        {t("done")}
      </button>
    </PlacedDocument>
  );
}
