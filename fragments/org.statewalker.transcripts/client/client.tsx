// The transcripts fragment's client half: `RecordingPlayer`, a recording or a video played beside
// what is said in it. The phrase being said is marked and kept in sight; a click or Enter on another
// plays from there.

import {
  type ClientContext,
  type ClientRenderer,
  clock,
  type DocumentPlace,
  FoundMarks,
  type FoundText,
  rangeBetween,
} from "@statewalker/core.sdk/client";
import { useAllowed, useDocument, useModel } from "@statewalker/core.shell.browser";
import { Alert, AlertDescription, Button } from "@statewalker/core.ui.view-shadcn";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import {
  type KeyboardEvent,
  memo,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { PLAYER, Transcribe } from "../src/api.js";
import { LABELS } from "../src/labels.js";
import { addressOf, framePage, streams, TooLarge } from "./media.js";
import { phraseAt, phraseWith, type Said, sectionAt, useSaid } from "./said.js";

interface Model {
  title?: string;
  uri?: string;
  rev?: string;
  sound?: boolean;
  labels?: Record<string, string>;
}
type Key = keyof typeof LABELS;
type T = (key: Key, values?: Record<string, string | number>) => string;

/** The page's context, once it shows its runtime. */
let page: ClientContext | undefined;

/** How long the text stays where the person scrolled it, before the phrase being said leads again. */
const LEFT_ALONE = 6000;

export function RecordingPlayer({ client, surfaceId }: ComponentProps) {
  const m = useModel(client, surfaceId) as Model;
  const { uri = "", rev = "", title = "", sound = false, labels } = m;
  const t = useCallback<T>(
    (key, values = {}) =>
      (labels?.[key] ?? LABELS[key]).replace(/\{(\w+)\}/g, (_, name) => String(values[name] ?? "")),
    [labels],
  );
  const { said, again } = useSaid(page, uri, rev);
  const writes = useAllowed(client, WRITES).length > 0;
  const video = useRef<HTMLVideoElement>(null);
  const [at, setAt] = useState(-1);
  const phrases = said?.phrases ?? NONE;
  const list = useRef<PhrasesHandle>(null);

  const heard = useRef(phrases);
  heard.current = phrases;
  /** Where to begin, until the file is there. */
  const begin = useRef(0);
  const follow = useCallback(() => {
    const time = video.current?.currentTime ?? begin.current;
    setAt(phraseAt(heard.current, time));
  }, []);
  // more of it was written down meanwhile
  useEffect(() => {
    if (phrases.length) follow();
  }, [phrases, follow]);
  const seek = useCallback((time: number) => {
    begin.current = time;
    const its = video.current;
    if (its?.readyState) its.currentTime = time;
  }, []);
  const play = useCallback(
    (i: number) => {
      const start = heard.current[i]?.start;
      if (start === undefined) return;
      setAt(i);
      seek(start);
      // refused where the file is not there yet: it begins there once it is played
      void video.current?.play().catch(() => undefined);
    },
    [seek],
  );
  const goTo = useMemo(
    () =>
      said &&
      (({ time, found }: DocumentPlace) => {
        if (time === undefined) return;
        const i = phraseWith(heard.current, time, found);
        seek(heard.current[i]?.start ?? time);
        setAt(i);
        list.current?.show(i);
        list.current?.mark(found, ...sectionAt(heard.current, time));
      }),
    [said, seek],
  );
  useDocument(surfaceId, goTo ? { goTo } : {});

  if (!uri) return null;
  return (
    <div className="flex flex-col gap-4">
      {/* over the view's padding too, where the text would show above it */}
      <div className="sticky z-10 bg-background py-2" style={{ top: -8, marginTop: -8 }}>
        <Player
          // a changed file is another one
          key={`${uri} ${rev}`}
          video={video}
          uri={uri}
          name={title}
          sound={sound}
          begin={begin}
          onTime={follow}
          t={t}
        />
      </div>
      <section aria-label={t("said.title")} className="flex flex-col gap-2">
        <Told
          said={said}
          writes={writes}
          t={t}
          onHear={async () => {
            await client.run(surfaceId, { name: "hear", context: {} });
            again();
          }}
          onSave={() => void page?.run(Transcribe.id, { file: uri, choose: true }).catch(() => {})}
        />
        {phrases.length ? (
          <Phrases ref={list} phrases={phrases} at={at} onPlay={play} t={t} />
        ) : null}
      </section>
    </div>
  );
}
const WRITES = [{ access: "write" as const }];
const NONE: Said["phrases"] = [];

interface PlayerProps {
  video: React.RefObject<HTMLVideoElement | null>;
  uri: string;
  name: string;
  /** No picture is to be expected. */
  sound: boolean;
  begin: React.RefObject<number>;
  onTime(): void;
  t: T;
}
/** Draws the frame as light or dark as the page. */
function look(frame: HTMLIFrameElement | null) {
  const root = frame?.contentDocument?.documentElement;
  if (frame && root) root.style.colorScheme = getComputedStyle(frame).colorScheme;
}

/** The browser's own player, in the frame whose ServiceWorker brings it the file. */
function Player({ video, uri, name, sound, begin, onTime, t }: PlayerProps) {
  const frame = useRef<HTMLIFrameElement>(null);
  const [src, setSrc] = useState<string>();
  const [loading, setLoading] = useState<number>();
  const [failed, setFailed] = useState<Key>();
  /** Its width by its height; undefined without a picture. */
  const [shape, setShape] = useState<number | undefined>(sound ? undefined : 16 / 9);
  const close = useRef<() => void>(() => {});
  const gone = useRef(false);

  useEffect(() => {
    gone.current = false;
    // the frame is its worker's own only when it is opened after that runs
    void streams().then(() => gone.current || setSrc(framePage()));
    return () => {
      gone.current = true;
      close.current();
      video.current = null;
    };
  }, [video]);

  useEffect(() => {
    const seen = new MutationObserver(() => look(frame.current));
    seen.observe(document.documentElement, { attributeFilter: ["class"] });
    return () => seen.disconnect();
  }, []);

  const opened = async () => {
    const window = frame.current?.contentWindow;
    const content = page?.content;
    if (!frame.current || !window || !content) return;
    const { document } = window;
    look(frame.current);
    const its = document.createElement("video");
    its.controls = true;
    its.preload = "metadata";
    its.setAttribute("aria-label", name);
    its.addEventListener("loadedmetadata", () => {
      setShape(its.videoWidth ? its.videoWidth / its.videoHeight : undefined);
      if (begin.current) its.currentTime = begin.current;
    });
    its.addEventListener("timeupdate", onTime);
    its.addEventListener("seeked", onTime);
    its.addEventListener("error", () => setFailed("player.failed"));
    try {
      const { url, close: done } = await addressOf(
        window,
        { uri, type: typeOf(name), content },
        setLoading,
      );
      if (gone.current) return done();
      close.current = done;
      setLoading(undefined);
      its.src = url;
      document.body.replaceChildren(its);
      video.current = its;
    } catch (e) {
      setLoading(undefined);
      setFailed(e instanceof TooLarge ? "player.too-large" : "player.failed");
    }
  };

  if (failed)
    return (
      <Alert variant="destructive">
        <AlertDescription>{t(failed)}</AlertDescription>
      </Alert>
    );
  return (
    <>
      <iframe
        ref={frame}
        src={src}
        title={t("player.name")}
        allow="autoplay; fullscreen; picture-in-picture"
        allowFullScreen
        onLoad={() => src && void opened()}
        className="block w-full rounded-md border-0"
        style={shape ? { aspectRatio: shape, maxHeight: "45vh" } : { height: 54 }}
      />
      {loading === undefined ? null : (
        <p role="status" className="text-muted-foreground text-sm">
          {t("player.loading", { percent: loading })}
        </p>
      )}
    </>
  );
}

const TYPES: Record<string, string> = {
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  m4b: "audio/mp4",
  aac: "audio/aac",
  wav: "audio/wav",
  ogg: "audio/ogg",
  oga: "audio/ogg",
  opus: "audio/ogg",
  flac: "audio/flac",
  mka: "audio/webm",
  weba: "audio/webm",
  // browsers play what is in them when it is called so
  mp4: "video/mp4",
  m4v: "video/mp4",
  mov: "video/mp4",
  webm: "video/webm",
  mkv: "video/webm",
};
const typeOf = (name: string) =>
  TYPES[name.split(".").pop()?.toLowerCase() ?? ""] ?? "application/octet-stream";

interface ToldProps {
  said: Said | undefined;
  writes: boolean;
  t: T;
  onHear(): Promise<void>;
  onSave(): void;
}
/** How far what is said is known, and what can be done about it. */
function Told({ said, writes, t, onHear, onSave }: ToldProps) {
  /** The person asked for it; then what was known when that was done, until the next answer says more. */
  const [by, setBy] = useState<"asked" | Said>();
  const now = useRef(said);
  now.current = said;
  const asked = !!by && (by === "asked" || by === said);
  const { state, share = 0, phrases = NONE, to } = said ?? {};
  if (state === "none") return null;
  const percent = Math.floor(100 * share);
  const text =
    state === undefined
      ? t("said.reading")
      : state === "hearing" || (asked && state !== "heard")
        ? t("said.hearing", { percent })
        : state === "waiting"
          ? t("said.waiting")
          : state === "unheard"
            ? t("said.unheard")
            : state === "failed"
              ? t("said.failed")
              : phrases.length
                ? ""
                : t("said.nothing");
  const hears = writes && !asked && (state === "waiting" || state === "unheard");
  return (
    <div className="flex min-h-8 flex-wrap items-center gap-2">
      <p role="status" className={text ? "text-muted-foreground text-sm" : "sr-only"}>
        {text}
      </p>
      {hears ? (
        <Button
          size="sm"
          onClick={() => {
            setBy("asked");
            void onHear().then(
              () => setBy(now.current),
              () => setBy(undefined),
            );
          }}
        >
          {t("said.hear")}
        </Button>
      ) : null}
      {hears && to ? (
        <p className="text-muted-foreground text-sm">{t("said.sent", { host: to })}</p>
      ) : null}
      {writes && state === "heard" && phrases.length ? (
        <Button size="sm" variant="outline" onClick={onSave}>
          {t("said.save")}
        </Button>
      ) : null}
    </div>
  );
}

interface PhrasesHandle {
  show(i: number): void;
  /** Marks what was found in the phrases from one up to another. */
  mark(found: FoundText | undefined, from: number, to: number): void;
}
interface PhrasesProps {
  ref: React.Ref<PhrasesHandle>;
  phrases: Said["phrases"];
  /** The one being said. */
  at: number;
  onPlay(i: number): void;
  t: T;
}
/** The phrases, one of which takes the focus: the arrows go through them. */
function Phrases({ ref, phrases, at, onPlay, t }: PhrasesProps) {
  const list = useRef<HTMLOListElement>(null);
  const [focused, setFocused] = useState(-1);
  /** Until when the text stays where the person scrolled it. */
  const left = useRef(0);
  const [away, setAway] = useState(false);
  const show = useCallback((i: number) => {
    left.current = 0;
    setAway(false);
    bring(list.current?.children[i]);
  }, []);
  const marks = useRef<FoundMarks>(undefined);
  useEffect(() => () => marks.current?.clear(), []);
  const mark = useCallback((found: FoundText | undefined, from: number, to: number) => {
    const its = list.current;
    if (!its) return;
    marks.current ??= new FoundMarks(its);
    marks.current.show(found, () => rangeBetween(its, its.children[from], its.children[to]));
  }, []);
  useImperativeHandle(ref, () => ({ show, mark }), [show, mark]);

  useEffect(() => {
    const now = list.current?.children[at];
    if (!now) return;
    if (Date.now() >= left.current) {
      setAway(false);
      if (!inSight(now)) bring(now);
    } else setAway(!inSight(now));
  }, [at]);
  useEffect(() => {
    const element = list.current;
    const scrolled = () => {
      left.current = Date.now() + LEFT_ALONE;
    };
    // over the text only: the page's own scrolling makes no such event
    element?.addEventListener("wheel", scrolled, { passive: true });
    element?.addEventListener("touchmove", scrolled, { passive: true });
    return () => {
      element?.removeEventListener("wheel", scrolled);
      element?.removeEventListener("touchmove", scrolled);
    };
  }, []);

  const last = phrases.length - 1;
  const here = Math.min(focused >= 0 ? focused : Math.max(0, at), last);
  const onKeyDown = (e: KeyboardEvent) => {
    const to = { ArrowDown: here + 1, ArrowUp: here - 1, Home: 0, End: last }[e.key];
    if (to === undefined || e.ctrlKey || e.metaKey || e.altKey) return;
    e.preventDefault();
    left.current = Date.now() + LEFT_ALONE;
    const i = Math.max(0, Math.min(last, to));
    setFocused(i);
    const button = list.current?.children[i]?.querySelector("button");
    button?.focus({ preventScroll: true });
    if (button && !inSight(button)) bring(button);
  };
  return (
    <>
      <ol ref={list} className="flex flex-col" onKeyDown={onKeyDown}>
        {phrases.map(({ start, text }, i) => (
          <Phrase
            // two may begin at once, and they only grow at their end
            key={i}
            i={i}
            start={start}
            text={text}
            now={i === at}
            stop={i === here}
            onPlay={onPlay}
            onFocus={setFocused}
          />
        ))}
      </ol>
      {away ? (
        <div className="sticky bottom-2 flex justify-center">
          <Button size="sm" variant="secondary" onClick={() => show(at)}>
            {t("said.follow")}
          </Button>
        </div>
      ) : null}
    </>
  );
}

interface PhraseProps {
  i: number;
  start: number;
  text: string;
  now: boolean;
  /** Tab stops at it. */
  stop: boolean;
  onPlay(i: number): void;
  onFocus(i: number): void;
}
const Phrase = memo(function Phrase({ i, start, text, now, stop, onPlay, onFocus }: PhraseProps) {
  return (
    // what is far out of sight is not laid out: a day of meetings has thousands
    <li style={{ contentVisibility: "auto", containIntrinsicSize: "auto 2rem" }}>
      <button
        type="button"
        tabIndex={stop ? 0 : -1}
        aria-current={now || undefined}
        className={`flex w-full items-baseline gap-3 rounded-md px-2 py-1 text-start text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset ${now ? "bg-accent" : "hover:bg-accent/50"}`}
        onClick={() => onPlay(i)}
        onFocus={() => onFocus(i)}
      >
        <span
          data-aside
          className={`w-12 shrink-0 text-end text-xs tabular-nums ${now ? "font-semibold" : "text-muted-foreground"}`}
        >
          {clock(start)}
        </span>
        <span className="min-w-0 break-words">{text}</span>
      </button>
    </li>
  );
});

/** What scrolls around an element. */
function scrollerOf(element: Element): Element {
  for (let its = element.parentElement; its; its = its.parentElement)
    if (its.scrollHeight > its.clientHeight && /auto|scroll/.test(getComputedStyle(its).overflowY))
      return its;
  return document.documentElement;
}
/** The player above the text, which hides what is under it. */
const coverOf = (element: Element) =>
  element.closest("section")?.previousElementSibling?.getBoundingClientRect().bottom ?? 0;
/** Where what is seen of a scrolled area ends; the document's own element may have no height. */
const bottomOf = (scroller: Element) =>
  scroller === document.documentElement
    ? innerHeight
    : Math.min(scroller.getBoundingClientRect().bottom, innerHeight);
function inSight(element: Element): boolean {
  const { top, bottom } = element.getBoundingClientRect();
  return top >= coverOf(element) && bottom <= bottomOf(scrollerOf(element));
}
/** Scrolls an element to the upper third of what is seen of the text. */
function bring(element: Element | undefined | null): void {
  if (!element) return;
  const scroller = scrollerOf(element);
  const bottom = bottomOf(scroller);
  const cover = coverOf(element);
  const top = element.getBoundingClientRect().top - cover - Math.max(0, bottom - cover) / 3;
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  scroller.scrollBy({ top, behavior: still ? "auto" : "smooth" });
}

export function activate(renderer: ClientRenderer): void {
  renderer.component?.(PLAYER, RecordingPlayer);
}

export function start(context: ClientContext): void {
  page = context;
}
