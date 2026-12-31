// The page's side of a note's live cells: one hidden frame where they all run (./run.ts), and under
// each cell's code a frame that shows its result (./show.ts). Both are on an origin apart from the
// page, new for each open note, so that a cell can't reach the page, its member's session or
// another note. Each stands in a wall, a document of the page with nothing else in it, whose policy
// lets it show that one page only: a frame's own policy doesn't limit where the frame goes, so
// without the wall a cell could send what it reads away in an address.
// The page sends the note's cells, tables and properties, and hears heights.

import type { PortableTextBlock } from "@portabletext/editor";
import { Button, Icon } from "@statewalker/core.ui.view-shadcn";
import { pageTemplate, sandboxOrigin } from "@statewalker/fragment.sandbox/origin";
import {
  createContext,
  type ReactNode,
  type RefObject,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ID } from "../../src/api.js";
import { t } from "../i18n.js";
import { CodeBehind } from "./behind.js";
import { givenBy } from "./note.js";
import type { FrameMessage, NoteMessage, Theme } from "./protocol.js";

/** The highest a result may be, in pixels: a frame says its own height. */
const HIGHEST = 4000;
const SANDBOX = "allow-scripts allow-same-origin";

/** Where the note's frames are: their origin, and the name of the one the cells run in. */
interface Place {
  origin: string;
  run: string;
}

interface NoteCells {
  place?: Place;
  /** Why no cell can run here. */
  problem?: string;
  /** Whether the reader lets them run. */
  allowed: boolean;
  /** The page's colour scheme. */
  scheme: string;
  /** Whether each cell's code is in view, as the reader last asked for all of them. */
  codes: boolean;
  allow(): void;
}
const Live = createContext<NoteCells>({ allowed: false, scheme: "", codes: false, allow() {} });

/** What the view around the note knows of its cells, for its tools. */
export interface CellsState {
  /** The note has some. */
  some: boolean;
  /** They wait for the reader. */
  waiting: boolean;
  allow(): void;
}

/** A frame's page on the note's origin. */
const address = ({ origin, run }: Place, page: string, cell = "") => {
  const path = new URL(`./${ID}/assets/${page}.html`, import.meta.url).pathname;
  return `${origin}${path}#${new URLSearchParams({ page: location.origin, run, cell })}`;
};

const escaped = (text: string) => text.replace(/&/g, "&amp;").replace(/"/g, "&quot;");

/** The document around a frame that shows `src`, and lets it show nothing else. */
export const wall = (src: string) => {
  const only = src.replace(/#.*/, "").replace(/[;,]/g, encodeURIComponent);
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; frame-src ${escaped(only)}"><style>body{margin:0}iframe{display:block;width:100%;height:100vh;border:0}</style><iframe sandbox="${SANDBOX}" referrerpolicy="no-referrer" src="${escaped(src)}"></iframe>`;
};

/** The frame inside the wall `frame`. */
const inside = (frame: HTMLIFrameElement | null): Window | undefined =>
  frame?.contentWindow?.frames[0];

/** What the frame in the wall `frame` says from the origin `origin`, and nobody else. */
function useSaid(
  frame: RefObject<HTMLIFrameElement | null>,
  origin: string | undefined,
  heard: (message: FrameMessage) => void,
) {
  const latest = useRef(heard);
  latest.current = heard;
  useEffect(() => {
    const listen = (event: MessageEvent) => {
      if (!origin || event.origin !== origin) return;
      if (!event.source || event.source !== inside(frame.current)) return;
      if (event.data && typeof event.data === "object") latest.current(event.data as FrameMessage);
    };
    window.addEventListener("message", listen);
    return () => window.removeEventListener("message", listen);
  }, [frame, origin]);
}

function themeOf(element: Element): Theme {
  const { color, fontFamily, fontSize, colorScheme } = getComputedStyle(element);
  return { color, font: fontFamily, size: fontSize, scheme: colorScheme };
}

/** Tells the note's cells what it holds now. */
export type Tell = (blocks: readonly PortableTextBlock[], front: string | undefined) => void;

/** The cells of one open note. `tell` is given what tells them of a change. */
export function CellsOfNote({
  ask,
  tell,
  codes = false,
  onState,
  children,
}: {
  /** They run only once the reader says so. */
  ask: boolean;
  tell: RefObject<Tell | undefined>;
  /** Shows the code of every cell. */
  codes?: boolean;
  /** Hears what there is to run. */
  onState?(state: CellsState): void;
  children: ReactNode;
}) {
  const [allowed, setAllowed] = useState(!ask);
  const [some, setSome] = useState(false);
  const [scheme, setScheme] = useState("");
  const where = useMemo((): { place?: Place; problem?: string } => {
    try {
      const { id, origin } = sandboxOrigin(new URL(location.href), pageTemplate());
      return { place: { origin, run: `cells-${id}` } };
    } catch {
      return {
        problem: t(
          "cells.nowhere",
          {},
          "This site has no separate address to run cells on, so they don't run here",
        ),
      };
    }
  }, []);
  const { place } = where;
  const frame = useRef<HTMLIFrameElement>(null);
  const ready = useRef(false);
  const note = useRef<Omit<NoteMessage, "type" | "theme"> | undefined>(undefined);
  const sent = useRef("");
  const send = () => {
    const to = frame.current;
    if (!to || !place || !ready.current || !note.current) return;
    const message: NoteMessage = {
      type: "note",
      ...note.current,
      theme: themeOf(to.parentElement ?? to),
    };
    const json = JSON.stringify(message);
    if (json === sent.current) return;
    sent.current = json;
    setScheme(message.theme.scheme);
    inside(to)?.postMessage(message, place.origin);
  };
  tell.current = (blocks, front) => {
    note.current = givenBy(blocks, front);
    setSome(note.current.cells.length > 0);
    send();
  };
  useSaid(frame, place?.origin, (message) => {
    if (message.type !== "ready") return;
    ready.current = true;
    sent.current = "";
    send();
  });
  // the page's theme is a class of its root
  const latest = useRef(send);
  latest.current = send;
  useEffect(() => {
    const themes = new MutationObserver(() => latest.current());
    themes.observe(document.documentElement, { attributeFilter: ["class"] });
    return () => themes.disconnect();
  }, []);
  const value = useMemo(
    () => ({ ...where, allowed, scheme, codes, allow: () => setAllowed(true) }),
    [where, allowed, scheme, codes],
  );
  const waiting = some && !!place && !allowed;
  useEffect(
    () => onState?.({ some, waiting, allow: () => setAllowed(true) }),
    [onState, some, waiting],
  );
  return (
    <Live.Provider value={value}>
      {children}
      {place && allowed && some ? (
        // drawn, though not seen: a browser stops the animations of a hidden frame
        <iframe
          ref={frame}
          name={place.run}
          title={t("cells.running", {}, "The note's cells")}
          srcDoc={wall(address(place, "cells"))}
          tabIndex={-1}
          aria-hidden
          className="pointer-events-none fixed start-0 bottom-0 size-px border-0 opacity-0"
        />
      ) : null}
    </Live.Provider>
  );
}

/** A cell in the note: its result, and its code (./behind.tsx). One that shows nothing, or is
 * hidden, has a line to open it by. */
export function CellBlock({
  id,
  empty,
  echo,
  hidden = false,
  selected = false,
  summary = "",
  code,
  opened,
  pin,
}: {
  id: string;
  /** It holds no code yet: there is nothing else to show. */
  empty: boolean;
  echo: boolean;
  /** Nothing it gives is shown. */
  hidden?: boolean;
  /** The cursor of the note is on it. */
  selected?: boolean;
  /** What its line says of it. */
  summary?: string;
  code: ReactNode;
  /** Called as the reader opens the code: it may take the keys. */
  opened?(): void;
  /** Keeps its code in view, or not; absent where the note can't be changed. */
  pin?(on: boolean): void;
}) {
  const { place, problem, allowed, codes, allow } = useContext(Live);
  const [bare, setBare] = useState(false);
  const running = !!place && allowed && !problem;
  return (
    <CodeBehind
      code={code}
      stays={echo || codes || empty}
      pinned={echo}
      selected={selected}
      opened={opened}
      pin={pin}
      line={hidden || (running && bare) ? summary : undefined}
      icon={hidden ? "eye-off" : "code-xml"}
    >
      {(show) =>
        problem ? (
          <p className="text-muted-foreground text-sm">{problem}</p>
        ) : running ? (
          <div hidden={hidden}>
            <Result id={id} place={place} onBare={setBare} onPress={show} />
          </div>
        ) : (
          <Button type="button" variant="ghost" size="sm" onClick={allow}>
            <Icon name="play" /> {t("cells.run", {}, "Run the cells of this note")}
          </Button>
        )
      }
    </CodeBehind>
  );
}

function Result({
  id,
  place,
  onBare,
  onPress,
}: {
  id: string;
  place: Place;
  /** Hears whether it shows nothing. */
  onBare(bare: boolean): void;
  /** The reader pressed on it. */
  onPress(): void;
}) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(24);
  const { scheme } = useContext(Live);
  // a frame of another colour scheme than what is around it is not transparent
  const dress = () => {
    const root = frame.current?.contentDocument?.documentElement;
    if (root) root.style.colorScheme = scheme;
  };
  useEffect(dress);
  useSaid(frame, place.origin, (message) => {
    // only a press puts the focus of the page there
    if (message.type === "pressed") {
      if (document.activeElement === frame.current) onPress();
      return;
    }
    if (message.type !== "height" || !Number.isFinite(message.height)) return;
    onBare(message.height < 4);
    setHeight(Math.min(HIGHEST, Math.max(8, message.height)));
  });
  return (
    <iframe
      ref={frame}
      title={t("cells.result", {}, "Result")}
      data-testid="pt-cell"
      srcDoc={wall(address(place, "cell", id))}
      onLoad={dress}
      style={{ height }}
      className="block w-full border-0"
    />
  );
}
