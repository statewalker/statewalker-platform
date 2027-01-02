// The previewer's client half: the preview view's panel, drawn with the shadcn kit around a frame
// of the preview's session origin. The origin is PeerShare's session shell
// (`@statewalker/fragment.peershare/session`): the page frames its relay and answers every
// request of it here, reading the project's output folder through the content route as this
// page's member (`client/serve.ts`), and asking the fragment that answers for the project
// (`PreviewSource`) for what the output has no file for. A script of ours runs first in the framed page
// (`client/frame.ts`): when a build writes the output, the page loads again where it is, or takes
// its new style sheets in place, and its console and errors show under it, each at its line of the
// project's sources (`client/places.ts`).

import { childUri } from "@statewalker/core.sdk";
import type { ClientContext, ClientRenderer } from "@statewalker/core.sdk/client";
import { openFile, runOn, showView, useModel } from "@statewalker/core.shell.browser";
import {
  Alert,
  AlertDescription,
  Badge,
  Button,
  cn,
  Icon,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Toggle,
} from "@statewalker/core.ui.view-shadcn";
import {
  type ChosenElement,
  elementName,
  OpenSession,
  PointAt,
} from "@statewalker/fragment.chat/api";
import {
  APP_SERVICE_KEY,
  openSession,
  type Session,
  sessionOrigins,
  sessionTemplate,
} from "@statewalker/fragment.peershare/session";
import { breakpoints, onBreakpoints } from "@statewalker/system.files/breakpoints";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import {
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  MAX_CHANGED,
  MAX_PAGE_LINE,
  MAX_PAGE_LINES,
  type PageLine,
  type PreviewPage as PageOf,
  type PageStep,
  type PageUsed,
  PREVIEW_PANEL,
  PREVIEW_VIEW_PREFIX,
} from "../src/api.js";
import { STEP_TEXTS, stepLine } from "../src/steps.js";
import { type ToldElement, withDrawn } from "./choose.js";
import {
  type FrameMessage,
  type FrameRequest,
  frameScript,
  type LogLevel,
  MESSAGE,
  told,
} from "./frame.js";
import { type SourcePlace, sourcePlaces } from "./places.js";
import { serveOutput, servePage } from "./serve.js";
import { withBreakpoints } from "./stops.js";

type PreviewPage = PageOf & { fragment: string };

interface Problem {
  uri: string;
  path: string;
  line?: number;
  message: string;
}

interface Model {
  labels?: Record<string, string>;
  project?: string;
  name?: string;
  projects?: { uri: string; name: string }[];
  output?: string;
  built?: boolean;
  /** The page a fragment answers itself: every request that the output has no file for. */
  page?: PreviewPage | null;
  session?: string;
  /** The one page it shows, for a file's own view: with it, there is no bar. */
  only?: string;
  /** The change stream's batch that last wrote the output: the page loads again. */
  version?: number;
  /** The batch that last wrote only style sheets: they are replaced in place. */
  styles?: number;
  /** Moves on as builds do: where they stand is read again. */
  builds?: number;
  building?: boolean;
  /** Its builds ran, and none failed. */
  ended?: boolean;
  /** Why the last build failed; "" when it did not. */
  failed?: string;
  problems?: Problem[];
  /** The change stream's batch that last changed which projects there are: the list is read again. */
  stale?: number;
  /** The project the member works in, which the view follows. */
  current?: string;
  /** The project it stays on instead. */
  pinned?: string;
  error?: string;
  /** An agent of the member's asks what the page shows (`ReadPage`), or to use it (`UsePage`). */
  asked?: Asked | null;
  /** The member stopped agents from using the page. */
  barred?: boolean;
  /** Whether a chat takes the elements chosen in the page. */
  points?: boolean;
}

/** What `ReadPage` asks for: a project, and a page of it (none: the one shown). */
interface Asked {
  id: string;
  project: string;
  path?: string;
  /** Whether it asks for what can be used on the page too. */
  controls?: boolean;
  /** What to do on it, and which page of the member's does it (`BY`). */
  steps?: PageStep[];
  by?: string;
}

/** This page of the member's, among those they have open. */
const BY = Math.random().toString(36).slice(2);
/** How long a page may take to answer after a step, in ms: it says itself after 5 s that it is busy. */
const ANSWERS = 9000;

type PageMessage = Extract<FrameMessage, { kind: "page" }>;

/** The lines of `a` that `b` has not, each as often as it has more of them. */
function linesLeft(a: string, b: string): string[] {
  const lines = (text: string) =>
    text
      .split("\n")
      .map((x) => x.trim())
      .filter(Boolean);
  const has = new Map<string, number>();
  for (const x of lines(b)) has.set(x, (has.get(x) ?? 0) + 1);
  return lines(a)
    .filter((x) => {
      const n = has.get(x) ?? 0;
      has.set(x, n - 1);
      return n <= 0;
    })
    .slice(0, MAX_CHANGED)
    .map((x) => x.slice(0, 500));
}

/** Whether a person who looks at the page sees `element`: its column may be closed, with no size, or
 * another view lie over it. */
function inSight(element: Element | null): boolean {
  const { x, y, width, height } = element?.getBoundingClientRect() ?? new DOMRect();
  const middle = document.elementFromPoint?.(x + width / 2, y + height / 2);
  return width > 40 && height > 40 && middle === element;
}

/** Whether two addresses are of one page: "/", "/index" and "/index.html" are. */
const samePage = (a: string, b: string) => {
  const plain = (path: string) =>
    (/^[^?#]*/.exec(path)?.[0] ?? "").replace(/(\.html|\/)$/, "").replace(/(^|\/)index$/, "") ||
    "/";
  return plain(a).replace(/\/$/, "") === plain(b).replace(/\/$/, "");
};

/** The console's lines as `ReadPage` answers them. */
const linesTold = (lines: readonly Line[]): PageLine[] =>
  lines
    .flatMap(({ level, text, place, times }) =>
      level === "reached"
        ? []
        : [
            {
              level,
              text: text.slice(0, MAX_PAGE_LINE),
              ...(place ? { uri: place.uri, line: place.line } : {}),
              ...(times > 1 ? { times } : {}),
            },
          ],
    )
    .slice(-MAX_PAGE_LINES);

/** The page's context (its content route, as its member), once the page shows its runtime. */
let page: ClientContext | undefined;

/** How a session is opened: PeerShare's shell on the page's session origins; a test sets its
 * own. Undefined: the page's host serves none. */
export type Opener = (name: string, handler: (r: Request) => Promise<Response>) => Promise<Session>;
let opener: Opener | undefined | null = null;

function defaultOpener(): Opener | undefined {
  const origins = sessionOrigins(new URL(location.href), sessionTemplate());
  if (!origins) return undefined;
  return (name, handler) =>
    openSession({
      name,
      origin: origins,
      services: [{ key: APP_SERVICE_KEY, path: "/", handler }],
    });
}

export function setOpener(o: Opener | undefined): void {
  opener = o;
}

/** A file as this page's member reads it. */
const read = (uri: string) =>
  page
    ? page.content.read(uri)
    : Promise.reject(Object.assign(new Error("no page"), { status: 404 }));

const readText = async (uri: string) => {
  const bytes = await read(uri);
  return bytes && new TextDecoder().decode(bytes);
};

/** An element that the page told of, as the chat takes it: written in files of the project that this
 * member reads, whatever the page says. */
async function pointedAt(
  { places, ...element }: ToldElement,
  project: string,
  path: string,
): Promise<ChosenElement> {
  const found = await Promise.all(
    places.map(async ({ file, line }) => {
      const parts = file.replace(/^\.\//, "").split("/");
      if (parts.some((part) => !part || part === "." || part === "..") || file.includes(":"))
        return [];
      const uri = childUri(project, parts.join("/"));
      const there = await read(uri).catch(() => undefined);
      return there ? [{ uri, ...(line ? { line } : {}) }] : [];
    }),
  );
  return { ...element, page: path.slice(0, 500), places: found.flat() };
}

interface Shown {
  project: string;
  output: string;
  /** Whether there is an output yet. */
  built: boolean;
  /** What answers what the output does not. */
  page?: PreviewPage;
}

/** One session per preview view, while the page lives; its handler reads the view's output now. */
interface Open {
  name: string;
  session: Promise<Session>;
  shown: Shown;
  /** What it shows answered something else than reading it: a browser that loads it again would ask
   * to send that again. */
  sent?: boolean;
}
const sessions = new Map<string, Open>();

/** The file that answers a request, where the output has none. */
function answering({ file, files }: PreviewPage, { url, method }: Request): string | undefined {
  if (method !== "GET" && method !== "HEAD") return file;
  let path = "";
  try {
    path = decodeURIComponent(new URL(url).pathname).slice(1);
  } catch {
    // no name of a file
  }
  return files && Object.hasOwn(files, path) ? files[path] : file;
}

/** Whether a tab of its own can show what is served at `url` while this page is open. A browser keeps
 * the worker that answers there apart for each site, so only a page of the same site reaches it. */
export function opensAlone(url: string, here = location.hostname): boolean {
  const there = new URL(url).hostname;
  const site = here
    .split(".")
    .slice(here.split(".").length > 2 ? 1 : 0)
    .join(".");
  return site.includes(".") && there.endsWith(`.${site}`);
}

const isHtml = (r: Response) => /^text\/html\b/i.test(r.headers.get("content-type") ?? "");

function sessionOf(view: string, name: string, shown: Shown, open: Opener) {
  let s = sessions.get(view);
  if (s && s.name !== name) {
    const old = s;
    sessions.delete(view);
    if (![...sessions.values()].includes(old))
      void old.session.then((x) => x.close()).catch(() => {});
    s = undefined;
  }
  if (!s) {
    // one page shown in two views (a notebook's, beside its blocks and beside its text): one answers
    // for its origin
    s = [...sessions.values()].find((other) => other.name === name);
    if (s) sessions.set(view, s);
  }
  if (!s) {
    const at = { ...shown };
    const isolated = (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated === true;
    const live = {
      script: frameScript(location.origin),
      module: async (path: string, code: string) =>
        withDrawn(await withBreakpoints(code, readText, { ...at, path }, breakpoints())),
    };
    const answer = async (r: Request) => {
      const { project, page: own, output, built } = at;
      const asks = r.method !== "GET" && r.method !== "HEAD";
      const by = own && answering(own, r);
      if (!by || (built && !asks)) {
        const file = await serveOutput(read, output, r, isolated, live);
        if (!by || file.status !== 404) {
          if (isHtml(file)) its.sent = false;
          return file;
        }
      }
      const answered = await servePage(
        async (path, init) => {
          if (!page?.request) throw new Error("This page reaches no fragment");
          return page.request(own.fragment, path, init);
        },
        { project, file: by },
        r,
        isolated,
        live.script,
      );
      if (isHtml(answered)) its.sent = r.method !== "GET";
      return answered;
    };
    const its: Open = { name, shown: at, session: open(name, answer) };
    s = its;
    sessions.set(view, s);
  }
  Object.assign(s.shown, { page: undefined, ...shown });
  return s.session;
}

/** A line of the console: what the page wrote or what failed in it, and where in the sources. */
interface Line {
  id: number;
  level: LogLevel | "reached";
  text: string;
  place?: SourcePlace;
  /** How many times in a row. */
  times: number;
}

/** The lines the console keeps. */
const KEPT = 500;
/** Builds write file by file: the page follows once they are quiet for this long, in ms. */
const QUIET = 120;

const openAt = ({ uri, line }: { uri: string; line?: number }) =>
  void openFile(uri, { ownTab: true, ...(line ? { place: { startLine: line } } : {}) });

/** A place of a file as a link to it: "src/main.ts:12". */
function PlaceLink({ uri, line, project }: { uri: string; line?: number; project: string }) {
  const path = uri.startsWith(`${project}/`) ? uri.slice(project.length + 1) : uri;
  return (
    <button
      type="button"
      // a long address leaves the message its room: its end is what tells
      className="max-w-[40%] shrink-0 cursor-pointer truncate text-primary underline-offset-2 hover:underline"
      title={line ? `${path}:${line}` : path}
      onClick={() => openAt({ uri, line })}
    >
      {path.length > 40 ? `…/${path.split("/").at(-1)}` : path}
      {line ? `:${line}` : ""}
    </button>
  );
}

const TONE: Partial<Record<Line["level"], string>> = {
  error: "bg-destructive/10 text-destructive",
  warn: "bg-amber-500/10 text-amber-700 dark:text-amber-400",
  reached: "bg-primary/10",
  debug: "text-muted-foreground",
};

function IconButton({
  icon,
  label,
  ...props
}: { icon: string; label: string } & Parameters<typeof Button>[0]) {
  return (
    <Button size="icon-sm" variant="ghost" aria-label={label} title={label} {...props}>
      <Icon name={icon} plain />
    </Button>
  );
}

export function PreviewPanel({ client, surfaceId }: ComponentProps) {
  const m = useModel(client, surfaceId) as Model;
  const l = m.labels ?? {};
  const t = (key: string, english: string) => l[key] ?? english;
  const act = (action: string, input: Record<string, unknown> = {}) =>
    runOn(client, surfaceId, action, input);
  const [session, setSession] = useState<Session>();
  /** The project whose session it is: another's while the next one opens. */
  const [sessionFor, setSessionFor] = useState("");
  const [failure, setFailure] = useState("");
  const frame = useRef<HTMLIFrameElement>(null);
  /** What the frame loads, a new frame for each. */
  const [shown, setShown] = useState({ n: 0, path: "/" });
  /** Where the page in it is. */
  const [path, setPath] = useState("/");
  const [typed, setTyped] = useState<string>();
  const [phone, setPhone] = useState(false);
  const [lines, setLines] = useState<readonly Line[]>([]);
  const [consoleOpen, setConsoleOpen] = useState(false);
  /** Whether our script runs in the frame's page: it told so since it was last asked to load. */
  const answers = useRef(false);
  /** Moves on as the frame's page starts. */
  const [starts, setStarts] = useState(0);
  /** What the page showed, for `ReadPage`: told once its console's places are known. */
  const [pageRead, setPageRead] = useState<PageMessage>();
  /** The step an agent takes on the page now. */
  const [stepNow, setStepNow] = useState<PageStep>();
  /** What the steps wait for: what the page shows, or that a step is done. */
  const expects = useRef<{ id: string; kind: "page" | "acted"; done(m?: FrameMessage): void }>(
    undefined,
  );
  /** The lines that a page left behind which an agent uses: a page that starts clears them. */
  const leftLines = useRef<readonly Line[]>(undefined);

  /** Whether elements of the page are being chosen, and what was last at or chosen. */
  const [choosing, setChoosing] = useState(false);
  const [lastOf, setLastOf] = useState<{
    name: string;
    /** The chat that has what was chosen. */
    chat?: string;
    /** It is in the chat; else the keys are at it. */
    chosen?: boolean;
    failed?: string;
  }>();

  const opened = useRef<{ session: Session; only: string }>(undefined);
  const { project = "", output = "", session: name, only = "" } = m;
  const { file, fragment = "", version: used = "" } = m.page ?? {};
  const files = JSON.stringify(m.page?.files ?? {});
  const built = m.built !== false;
  // the same page in each model that says so
  const own = useMemo(
    () =>
      file || files !== "{}"
        ? { ...(file && { file }), files: JSON.parse(files), fragment, version: used }
        : undefined,
    [file, files, fragment, used],
  );
  useEffect(() => {
    if (!name || !output) return;
    if (opener === null) opener = defaultOpener();
    if (!opener) {
      setFailure("nosessions");
      return;
    }
    let live = true;
    sessionOf(surfaceId, name, { project, output, built, ...(own && { page: own }) }, opener)
      .then((s) => {
        if (!live) return;
        if (opened.current?.session !== s || opened.current.only !== only) {
          // another project, or its one page told only now: it starts there
          opened.current = { session: s, only };
          answers.current = false;
          setPath(only || "/");
          setLines([]);
          setShown(({ n }) => ({ n: n + 1, path: only || "/" }));
        }
        setSession(s);
        setSessionFor(project);
        setFailure("");
      })
      .catch((e) => {
        // it may be free the next time
        if (sessions.get(surfaceId)?.name === name) sessions.delete(surfaceId);
        const message = String((e as Error)?.message ?? e);
        if (live) setFailure(/already served by another/.test(message) ? "elsewhere" : message);
      });
    return () => {
      live = false;
    };
  }, [surfaceId, name, project, output, built, own, only]);

  const ask = useCallback(
    (request: FrameRequest) => {
      const target = frame.current?.contentWindow;
      if (!answers.current || !target || !session) return false;
      target.postMessage({ [MESSAGE]: request }, session.origin);
      return true;
    },
    [session],
  );
  const pathNow = useRef(path);
  pathNow.current = path;
  /** Loads the page again where it is: by itself when it can, else in a new frame. */
  const reload = useCallback(() => {
    const asked = !sessions.get(surfaceId)?.sent && ask({ do: "reload" });
    answers.current = false;
    if (!asked) setShown(({ n }) => ({ n: n + 1, path: pathNow.current }));
  }, [ask, surfaceId]);
  const go = (to: string) => {
    const at = `/${to.trim().replace(/^\/+/, "")}`;
    setTyped(undefined);
    const asked = ask({ do: "go", path: at });
    // what comes may be no page (data, a picture), which tells nothing and can't be asked again
    answers.current = false;
    setPath(at);
    if (!asked) setShown(({ n }) => ({ n: n + 1, path: at }));
  };

  /** Starts or ends choosing; ended with something chosen, the chat comes to the front. */
  const choose = useCallback(
    (on: boolean, chat?: string) => {
      setChoosing(on);
      setLastOf(undefined);
      ask({ do: "choose", on });
      if (on) frame.current?.focus();
      else if (chat) void Promise.resolve(page?.run(OpenSession.id, { id: chat })).catch(() => {});
    },
    [ask],
  );
  // each page that starts is told again
  useEffect(() => {
    if (choosing) ask({ do: "choose", on: true });
  }, [starts, choosing, ask]);
  const chat = lastOf?.chat;
  /** Hears of the elements, from the page's script. */
  const pointed = useRef<(message: FrameMessage) => void>(undefined);
  pointed.current = (message) => {
    if (!choosing) return;
    if (message.kind === "unchoosing") choose(false, chat);
    if (message.kind === "at")
      setLastOf((was) => ({
        name: elementName(message.element),
        ...(was?.chat ? { chat: was.chat } : {}),
      }));
    if (message.kind !== "chosen") return;
    const name = elementName(message.element);
    void pointedAt(message.element, project, pathNow.current)
      .then((element) => page?.run(PointAt.id, { elements: [element] }))
      .then((given) =>
        setLastOf({ name, chosen: true, chat: (given as { id: string } | undefined)?.id }),
      )
      .catch((e: unknown) =>
        setLastOf((was) => ({ ...was, name, failed: String((e as Error)?.message ?? e) })),
      );
  };

  const linesNow = useRef(lines);
  linesNow.current = lines;
  // what the page tells; heard from the moment its frame is there, or its start could be missed
  const count = useRef(0);
  useLayoutEffect(() => {
    if (!session) return;
    let sourceOf = sourcePlaces(readText, project, output);
    const add = (line: Omit<Line, "id" | "times">) => {
      const id = ++count.current;
      setLines((all) => {
        const last = all.at(-1);
        const again =
          last?.level === line.level &&
          last.text === line.text &&
          (!line.place ||
            (last.place?.uri === line.place.uri && last.place.line === line.place.line));
        if (last && again) return [...all.slice(0, -1), { ...last, times: last.times + 1 }];
        return [...all, { ...line, id, times: 1 }].slice(-KEPT);
      });
      return id;
    };
    const hear = (e: MessageEvent) => {
      const message = told(e, frame.current?.contentWindow, session.origin);
      if (!message) return;
      if (message.kind === "start") {
        setStarts((n) => n + 1);
        if (leftLines.current) leftLines.current = [...leftLines.current, ...linesNow.current];
        setLines([]);
        // it may be another build's
        sourceOf = sourcePlaces(readText, project, output);
      }
      // (a place in the same page: it is there without starting again)
      const moved = message.kind === "path" && !answers.current;
      if (message.kind === "start" || message.kind === "path") {
        answers.current = true;
        setPath(message.path);
      }
      pointed.current?.(message);
      const waits = expects.current;
      if (message.kind === "start") {
        // the step led here; or what was to tell what it shows is gone, and this one is to
        if (waits?.kind === "acted") waits.done();
      }
      if ((message.kind === "start" || moved) && waits?.kind === "page")
        ask({ do: "read", id: waits.id });
      if ((message.kind === "page" || message.kind === "acted") && message.id === waits?.id)
        waits.done(message);
      if (message.kind === "page" && answers.current) setPageRead(message);
      if (message.kind === "reached") {
        const at = /^(.+):(\d+)$/.exec(message.at);
        if (!at?.[1]) return;
        add({ level: "reached", text: "", place: { uri: at[1], line: Number(at[2]) } });
      }
      if (message.kind === "log") {
        const { level, text, at } = message;
        const id = add({ level, text });
        if (at)
          void sourceOf(at)
            .catch(() => undefined)
            .then((place) => {
              if (place) setLines((all) => all.map((x) => (x.id === id ? { ...x, place } : x)));
            });
      }
    };
    addEventListener("message", hear);
    return () => removeEventListener("message", hear);
  }, [session, project, output, ask]);

  // a build wrote the output: once it is quiet, the page loads again, or takes its styles
  const { version = 0, styles = 0 } = m;
  const last = useRef({ version, styles, own });
  /** The project whose page was shown as a build that ended left it. */
  const [whole, setWhole] = useState("");
  const building = m.building === true;
  /** The builds ran to their end: files written before the view hears of a first one are no page. */
  const over = !building && (m.ended === true || !!m.failed);
  useEffect(() => {
    if (session && sessionFor === project && over) setWhole(project);
  }, [session, sessionFor, project, over]);
  useEffect(() => {
    // what a build that runs has written is a part of a page: the one shown stays until it ends
    if (building) return;
    const before = last.current;
    if (version === before.version && styles === before.styles && own === before.own) return;
    if (!session) {
      // nothing shown yet: what it will load is what was written
      last.current = { version, styles, own };
      return;
    }
    const timer = setTimeout(() => {
      last.current = { version, styles, own };
      if (own !== before.own || version !== before.version) reload();
      else if (!ask({ do: "styles" })) reload();
    }, QUIET);
    return () => clearTimeout(timer);
  }, [building, version, styles, own, session, ask, reload]);

  const versionNow = useRef(version);
  versionNow.current = version;
  const askedNow = useRef(m.asked);
  askedNow.current = m.asked;
  /** Waits for what the page answers to `request`; none in time: undefined. */
  const answerTo = (kind: "page" | "acted", request: FrameRequest & { id: string }) =>
    new Promise<FrameMessage | undefined>((resolve) => {
      const done = (message?: FrameMessage) => {
        clearTimeout(timer);
        if (expects.current?.done === done) expects.current = undefined;
        resolve(message);
      };
      const timer = setTimeout(done, ANSWERS);
      expects.current = { id: request.id, kind, done };
      // one that loads is asked as it starts
      ask(request);
    });
  /** Carries out the steps an agent asked for, one after another as the person sees them, and tells
   * what changed. It ends where the person stops it: nobody waits for the answer then. */
  const useNow = async (id: string, steps: PageStep[]) => {
    const mine = () => askedNow.current?.id === id;
    let n = 0;
    const look = async () => {
      const page = await answerTo("page", { do: "read", id: `${id}-${++n}` });
      return page?.kind === "page" ? page : undefined;
    };
    if (choosing) choose(false);
    // the person is to see it
    if (!inSight(frame.current)) showView(surfaceId);
    leftLines.current = [];
    const since = count.current;
    try {
      const before = await look();
      let now = before;
      let done = 0;
      let problem = before ? undefined : "The page does not answer";
      for (const step of steps) {
        if (problem || !mine()) break;
        setStepNow(step);
        if (step.do === "phone-width" || step.do === "full-width")
          setPhone(step.do === "phone-width");
        else if (step.do === "go") {
          if (step.path) go(step.path);
          else problem = "It needs the path to go to";
        } else {
          const acted = await answerTo("acted", { do: "act", id: `${id}-${++n}`, step });
          if (acted?.kind === "acted") problem = acted.problem;
        }
        if (problem || !mine()) break;
        done++;
        now = await look();
        if (!now) problem = "After this step the page tells nothing: what it led to may be no page";
      }
      if (!mine()) return;
      // the places of the lines are read meanwhile
      await new Promise((r) => setTimeout(r, QUIET));
      const all = [...leftLines.current, ...linesNow.current].filter((x) => x.id > since);
      const used: PageUsed = {
        done,
        ...(problem ? { problem } : {}),
        path: pathNow.current,
        title: now?.title ?? "",
        added: now ? linesLeft(now.text, before?.text ?? "") : [],
        removed: now ? linesLeft(before?.text ?? "", now.text) : [],
        ...(now?.busy ? { busy: true as const } : {}),
        errors: all.filter((x) => x.level === "error").length,
        console: linesTold(all),
        controls: now?.controls ?? [],
      };
      act("told", { id, ...used });
    } finally {
      leftLines.current = undefined;
      setStepNow(undefined);
    }
  };

  // an agent of the member's asks what the page shows: the project it asks for, then the page of it,
  // each once; then what the page of the last build says, asked again as another starts
  const { asked } = m;
  const went = useRef({ id: "", project: false, page: false, take: false, steps: false });
  useEffect(() => {
    if (!asked) return;
    if (went.current.id !== asked.id)
      went.current = { id: asked.id, project: false, page: false, take: false, steps: false };
    const done = went.current;
    if (project !== asked.project) {
      if (!done.project) act("project", { project: asked.project });
      done.project = true;
      return;
    }
    // the frame may still show the project before, and what a build wrote may not be loaded yet: the
    // page starts once more
    if (!session || sessionFor !== project) return;
    if (last.current.version !== version || last.current.own !== own) return;
    if (asked.path && !done.page && !samePage(asked.path, pathNow.current)) {
      done.page = true;
      go(asked.path);
      return;
    }
    if (asked.steps) {
      if (done.steps) return;
      if (asked.by) {
        done.steps = true;
        if (asked.by === BY) void useNow(asked.id, asked.steps);
      } else if (!done.take) {
        done.take = true;
        // the page that the member looks at is the first to say so
        setTimeout(() => act("take", { id: asked.id, by: BY }), document.hidden ? 500 : 0);
      }
      return;
    }
    ask({ do: "read", id: asked.id });
  }, [asked?.id, asked?.by, project, session, sessionFor, version, own, starts, ask]);
  // (the lines' places are read from the source maps meanwhile)
  useEffect(() => {
    if (!pageRead || pageRead.id !== asked?.id) return;
    const { kind: _, controls, ...shows } = pageRead;
    const timer = setTimeout(() => {
      // it loads again: the page that starts then tells
      if (!answers.current || last.current.version !== versionNow.current) return;
      const all = linesNow.current;
      act("told", {
        ...shows,
        path: pathNow.current,
        version: versionNow.current,
        errors: all.filter((x) => x.level === "error").length,
        console: linesTold(all),
        ...(asked.controls ? { controls } : {}),
      });
    }, QUIET);
    return () => clearTimeout(timer);
  }, [pageRead]);

  // a breakpoint set or taken away: what runs has it from its next load. One that only moves with
  // the text being typed waits for that text's build, which loads the page anyway
  useEffect(() => {
    const all = () =>
      Object.entries(breakpoints())
        .filter(([uri]) => uri.startsWith(`${project}/`))
        .map(([uri, lines]) => `${uri} ${lines.length}`)
        .sort()
        .join("\n");
    let before = all();
    return onBreakpoints(() => {
      const now = all();
      if (now === before) return;
      before = now;
      reload();
    });
  }, [project, reload]);

  useEffect(() => {
    if (!m.builds) return;
    const timer = setTimeout(() => runOn(client, surfaceId, "builds", {}), QUIET);
    return () => clearTimeout(timer);
  }, [m.builds, client, surfaceId]);

  useEffect(() => {
    if (m.stale) runOn(client, surfaceId, "projects", {});
  }, [m.stale, client, surfaceId]);

  // told of the project worked in, or shown again with none read yet: read as this member
  const { pinned, current } = m;
  useEffect(() => {
    if (!project || (!pinned && current && current !== project))
      runOn(client, surfaceId, "follow", {});
  }, [project, pinned, current, client, surfaceId]);

  const isolated = (globalThis as { crossOriginIsolated?: boolean }).crossOriginIsolated === true;
  const failures = lines.filter((x) => x.level === "error").length;
  /** Whether there is something to show. */
  const shows = !!m.page?.file || built;
  /** A build runs, and the page it was called for was never whole here; or it was, and stays. */
  const first = building && whole !== project;
  const stays = building && !!session && whole === project;
  let body: ReactNode = null;
  if (!m.projects?.length)
    body = (
      <p className="p-3 text-muted-foreground text-sm">
        {t("view.noprojects", "No project to preview.")}
      </p>
    );
  else if (!stays && !first && !built && m.page?.problem && !m.page.unbuilt)
    body = <p className="p-3 text-muted-foreground text-sm">{m.page.problem}</p>;
  else if (!stays && (first || (!built && (!shows || m.page?.unbuilt))))
    // what is missing and its button, where the page will be; a build that runs says so there
    body = m.building ? (
      <p role="status" className="flex items-center gap-2 p-3 text-muted-foreground text-sm">
        <Icon name="hammer" plain className="animate-pulse" />
        {t(
          "view.first",
          "The project is being built. The page shows here once it is; the first build can take a minute or two.",
        )}
      </p>
    ) : m.failed ? null : m.ended && !m.page?.problem ? (
      <p className="p-3 text-muted-foreground text-sm">
        {t("view.nopage", "This project has no page to show.")}
      </p>
    ) : (
      <div className="flex flex-col items-start gap-2 p-3 text-muted-foreground text-sm">
        <p>
          {m.page?.problem ||
            t("view.nooutput", "This project is not built yet. Its pages show here once it is.")}
        </p>
        <Button size="sm" variant="outline" onClick={() => act("build")}>
          <Icon name="hammer" plain />
          {t("view.build", "Build")}
        </Button>
      </div>
    );
  else if (session)
    body = (
      <div className={cn("relative flex min-h-0 flex-1 justify-center", phone && "bg-muted p-2")}>
        {stays ? (
          <p
            role="status"
            className="absolute start-2 bottom-2 z-10 flex items-center gap-2 rounded-md border bg-background px-2 py-1 text-muted-foreground text-xs shadow-sm"
          >
            <Icon name="hammer" plain className="animate-pulse" />
            {t("view.rebuilding", "Building… This is the page of the last build.")}
          </p>
        ) : null}
        <iframe
          key={`${session.name}-${shown.n}`}
          ref={frame}
          title={m.name ?? "preview"}
          src={session.url(shown.path)}
          // the frame is cross-origin isolated too where the page is (Astro's shared memory)
          allow="cross-origin-isolated"
          className={cn("h-full bg-white", phone ? "w-[390px] max-w-full border" : "w-full")}
        />
      </div>
    );
  /** The pages are there, and what they ask is not answered. */
  const unanswered = built && !m.page?.unbuilt && !m.building ? m.page?.problem : undefined;
  return (
    <div
      className={cn(
        "flex flex-col overflow-hidden",
        // as high as what it is shown in
        only ? "h-[100cqh] min-h-64" : "sw-fill sw-flush",
      )}
    >
      <div className={cn("flex items-center gap-1 border-b p-1", only && "hidden")}>
        <Select value={project} onValueChange={(project) => act("project", { project })}>
          <SelectTrigger
            className="h-8 min-w-20 max-w-32 shrink px-2"
            aria-label={t("view.project", "Project")}
          >
            <SelectValue placeholder={t("view.project", "Project")} />
          </SelectTrigger>
          <SelectContent>
            {(m.projects ?? []).map((p) => (
              <SelectItem key={p.uri} value={p.uri}>
                {p.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {(m.projects?.length ?? 0) > 1 ? (
          <Toggle
            size="sm"
            aria-label={t("view.pin", "Stay on this project")}
            title={t("view.pin", "Stay on this project")}
            pressed={!!m.pinned}
            onPressedChange={(on) => act("pin", { on })}
          >
            <Icon name="pin" plain />
          </Toggle>
        ) : null}
        <IconButton icon="rotate-cw" label={t("view.reload", "Reload")} onClick={reload} />
        <form
          className="min-w-10 flex-1"
          onSubmit={(e) => {
            e.preventDefault();
            go(typed ?? path);
          }}
        >
          <Input
            className="h-8 text-xs"
            aria-label={t("view.path", "Address in the site")}
            value={typed ?? path}
            onChange={(e) => setTyped(e.target.value)}
            onBlur={() => setTyped(undefined)}
          />
        </form>
        <Toggle
          size="sm"
          aria-label={t("view.phone", "Phone width")}
          title={t("view.phone", "Phone width")}
          pressed={phone}
          onPressedChange={setPhone}
        >
          <Icon name="smartphone" plain />
        </Toggle>
        {m.points && session ? (
          <Toggle
            size="sm"
            aria-label={t("view.choose", "Choose elements for the chat")}
            title={t("view.choose", "Choose elements for the chat")}
            pressed={choosing}
            onPressedChange={(on) => choose(on, chat)}
          >
            <Icon name="mouse-pointer-click" plain />
          </Toggle>
        ) : null}
        {session && opensAlone(session.url(path)) ? (
          <Button size="icon-sm" variant="ghost" asChild>
            <a
              href={session.url(path)}
              target="_blank"
              rel="noopener"
              referrerPolicy="origin"
              aria-label={t("view.open", "Open in a new tab")}
              title={t("view.open", "Open in a new tab")}
            >
              <Icon name="external-link" plain />
            </a>
          </Button>
        ) : null}
        <IconButton
          icon="hammer"
          label={m.building ? t("view.building", "Building…") : t("view.build", "Build")}
          className={cn(m.building && "animate-pulse")}
          disabled={m.building}
          onClick={() => act("build")}
        />
        {isolated ? (
          <Badge variant="secondary">{t("view.isolated", "Cross-origin isolated")}</Badge>
        ) : null}
      </div>
      {m.barred || stepNow ? (
        <div
          role="status"
          className="flex min-h-10 items-center gap-2 border-b bg-primary/10 px-3 py-1 text-xs"
        >
          <span className="min-w-0 flex-1 break-words">
            {m.barred ? (
              t("view.barred", "You stopped the assistant: it no longer uses this page.")
            ) : (
              <>
                <strong className="font-medium">
                  {t("view.using", "The assistant uses this page")}
                </strong>
                {": "}
                {stepNow &&
                  stepLine(stepNow, (key, values) =>
                    // (all at once: what is put in may look like another place)
                    t(key, STEP_TEXTS[key]).replace(/\{(\w+)\}/g, (_, k) => values[k] ?? ""),
                  )}
              </>
            )}
          </span>
          <Button
            size="sm"
            variant="outline"
            className="h-7"
            onClick={() => act("stop", { on: !m.barred })}
          >
            {m.barred ? t("view.allow", "Allow again") : t("view.stop", "Stop")}
          </Button>
        </div>
      ) : null}
      {m.error || failure ? (
        <Alert variant="destructive" className="rounded-none border-x-0">
          <AlertDescription>
            {failure === "nosessions"
              ? t("view.nosessions", "No session origin here: nothing can be previewed.")
              : failure === "elsewhere"
                ? t(
                    "view.elsewhere",
                    "Another window or tab of your browser shows this page. Close it there, then open it here again.",
                  )
                : m.error || failure}
          </AlertDescription>
        </Alert>
      ) : null}
      {m.failed ? (
        <div
          role="alert"
          className="flex flex-col gap-1 border-b bg-destructive/10 px-3 py-2 text-destructive text-xs"
        >
          <strong className="font-medium">
            {!shows
              ? t("view.failed-first", "The build failed: there is nothing to show yet.")
              : t("view.failed", "The build failed. This is the last build that worked.")}
          </strong>
          {m.problems?.length ? (
            m.problems.map((p) => (
              <div key={`${p.uri}:${p.line}:${p.message}`} className="flex gap-2 font-mono">
                <PlaceLink uri={p.uri} line={p.line} project={project} />
                <span className="line-clamp-3 whitespace-pre-wrap [overflow-wrap:anywhere]">
                  {p.message}
                </span>
              </div>
            ))
          ) : m.failed === "failed" ? null : (
            <span className="font-mono">{m.failed}</span>
          )}
        </div>
      ) : null}
      {choosing ? (
        <div className="flex flex-wrap items-center gap-2 border-b bg-primary/10 px-3 py-1.5 text-xs">
          <span role="status" className={cn("flex-1", lastOf?.failed && "text-destructive")}>
            {lastOf?.failed ??
              (lastOf?.chosen
                ? t("view.chosen", "In the chat: {name}").replace("{name}", lastOf.name)
                : (lastOf?.name ??
                  t(
                    "view.choosing",
                    "Click an element, or go to it with the arrow keys and press Enter. Escape ends.",
                  )))}
          </span>
          {chat ? (
            <Button size="sm" variant="outline" className="h-7" onClick={() => choose(false, chat)}>
              {t("view.done", "Go to the chat")}
            </Button>
          ) : null}
        </div>
      ) : null}
      {unanswered ? (
        <p role="note" className="border-b px-2 py-1.5 text-muted-foreground text-xs">
          {unanswered}
        </p>
      ) : null}
      {body}
      {session && shows && !m.page?.problem ? (
        <section
          className={cn("mt-auto flex flex-col border-t text-xs", consoleOpen && "h-2/5 min-h-24")}
        >
          <header className="flex items-center gap-2 px-1">
            <button
              type="button"
              className="flex flex-1 cursor-pointer items-center gap-1.5 py-1.5"
              aria-expanded={consoleOpen}
              onClick={() => setConsoleOpen((open) => !open)}
            >
              <Icon name={consoleOpen ? "chevron-down" : "chevron-right"} plain />
              {t("console.title", "Console")}
              {failures ? <Badge variant="destructive">{failures}</Badge> : null}
              {!consoleOpen && lines.length > failures ? (
                <Badge variant="secondary">{lines.length - failures}</Badge>
              ) : null}
            </button>
            {consoleOpen ? (
              <IconButton
                icon="trash-2"
                label={t("console.clear", "Clear")}
                onClick={() => setLines([])}
              />
            ) : null}
          </header>
          {consoleOpen ? (
            // the newest at the bottom, in view, as in a browser's own
            <div className="flex min-h-0 flex-1 flex-col-reverse overflow-auto border-t">
              <ul className="mb-auto font-mono">
                {lines.length ? (
                  lines.map((x) => (
                    <li
                      key={x.id}
                      data-level={x.level}
                      className={cn("flex gap-2 border-b px-2 py-1", TONE[x.level])}
                    >
                      {x.times > 1 ? <Badge variant="secondary">{x.times}</Badge> : null}
                      <span className="min-w-0 flex-1 whitespace-pre-wrap [overflow-wrap:anywhere]">
                        {x.level === "reached"
                          ? t(
                              "console.reached",
                              "Breakpoint reached. Open the browser's developer tools (F12) to stop here and step.",
                            )
                          : x.text}
                      </span>
                      {x.place ? <PlaceLink {...x.place} project={project} /> : null}
                    </li>
                  ))
                ) : (
                  <li className="p-2 font-sans text-muted-foreground">
                    {t(
                      "console.empty",
                      "What the page writes to its console, and its errors, show here.",
                    )}
                  </li>
                )}
              </ul>
            </div>
          ) : null}
        </section>
      ) : null}
    </div>
  );
}

/** Registers the preview view's panel. Its tab (title and icon) is the view type's, sent with
 * its surface (ADR fragment-declaration-api, point 5). */
export function activate(renderer: ClientRenderer): void {
  renderer.component?.(PREVIEW_PANEL, PreviewPanel);
  renderer.surface?.({ match: (id) => id.startsWith(PREVIEW_VIEW_PREFIX), embeds: true });
}

export function start(context: ClientContext): void {
  page = context;
}
