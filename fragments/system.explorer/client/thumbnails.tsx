// Small pictures of files (statewalker/statewalker-root#1073's previews), as a file panel shows them:
// an image scaled down by the browser, any other kind drawn by the client half that offered to
// (`ClientRenderer.thumbnail`, a PDF's first page). Files are written by anyone: only those in
// sight are read, two at a time, each within a time limit; one that gives none keeps its icon. A
// picture is kept until its file changes, so scrolling back reads nothing again.

import type { DrawThumbnail } from "@statewalker/core.sdk/client";
import { pageThumbnails } from "@statewalker/core.shell.browser";
import type { Preview } from "@statewalker/system.files/api";
import { useEffect, useRef, useState } from "react";
import { readContent } from "./content.js";

/** The largest picture, in pixels: it fills its card's width on a screen of two pixels a point, and
 * what is higher than the card is cut off. */
const SIZE = { width: 400, height: 600 };
/** A picture smaller than this both ways (an icon) is shown as it is, not enlarged to its card (pixels). */
const SMALL = 120;
/** How many are drawn at once. */
const AT_ONCE = 2;
/** How long one may take, reading its file included (ms). */
const LIMIT = 10_000;
/** The most pictures kept. */
const KEPT = 500;

/** The pictures drawn, by file and version, the last used at the end; undefined: it has none. */
const kept = new Map<string, Blob | undefined>();
const waiting: (() => Promise<void>)[] = [];
let drawing = 0;

/** Draws the next ones, the last asked for first: it is what the person scrolled to. */
function next(): void {
  while (drawing < AT_ONCE) {
    const draw = waiting.pop();
    if (!draw) return;
    drawing++;
    void draw().finally(() => {
      drawing--;
      next();
    });
  }
}

const drawImage =
  (type: string): DrawThumbnail =>
  async (bytes, { width, height, signal }) => {
    const image = await createImageBitmap(new Blob([bytes.slice()], { type }));
    try {
      const scale = Math.min(1, width / image.width, height / image.height);
      const canvas = new OffscreenCanvas(
        Math.max(1, Math.round(image.width * scale)),
        Math.max(1, Math.round(image.height * scale)),
      );
      const context = canvas.getContext("2d");
      if (!context || signal.aborted) return undefined;
      context.imageSmoothingQuality = "high";
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      return await canvas.convertToBlob();
    } finally {
      image.close();
    }
  };

/** A picture of the file, or undefined. */
export async function draw({ uri, mime }: Preview): Promise<Blob | undefined> {
  const drawer = pageThumbnails.of(mime) ?? (mime.startsWith("image/") && drawImage(mime));
  if (!drawer) return undefined;
  const stop = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<undefined>((resolve) => {
    timer = setTimeout(() => {
      stop.abort();
      resolve(undefined);
    }, LIMIT);
  });
  const drawn = async () => {
    const bytes = await readContent(uri);
    return bytes?.length && !stop.signal.aborted
      ? drawer(bytes, { ...SIZE, signal: stop.signal })
      : undefined;
  };
  try {
    return await Promise.race([drawn(), late]);
  } catch {
    return undefined;
  } finally {
    clearTimeout(timer);
  }
}

/** The picture of `preview`, once `wanted`: drawn, or kept from before. */
function usePicture(preview: Preview | undefined, version: string, wanted: boolean) {
  const [url, setUrl] = useState<string>();
  const { uri, mime } = preview ?? {};
  useEffect(() => {
    if (!uri || !mime || !wanted) return;
    let live = true;
    let made: string | undefined;
    const key = `${version} ${uri}`;
    const show = (picture: Blob | undefined) => {
      if (!live || !picture) return;
      made = URL.createObjectURL(picture);
      setUrl(made);
    };
    const keep = (picture: Blob | undefined) => {
      kept.delete(key);
      kept.set(key, picture);
      for (const old of kept.keys()) {
        if (kept.size <= KEPT) break;
        kept.delete(old);
      }
      show(picture);
    };
    const job = async () => {
      if (live) keep(kept.has(key) ? kept.get(key) : await draw({ uri, mime }));
    };
    if (kept.has(key)) keep(kept.get(key));
    else {
      waiting.push(job);
      next();
    }
    return () => {
      live = false;
      const at = waiting.indexOf(job);
      if (at >= 0) waiting.splice(at, 1);
      if (made) URL.revokeObjectURL(made);
      setUrl(undefined);
    };
  }, [uri, mime, version, wanted]);
  return url;
}

/** A file's card, of one size whatever the file: its picture once it is in sight, filling the card
 * from the top, else `children`, its icon. */
export function Thumbnail(p: {
  preview: Preview | undefined;
  /** Another one: the file changed. */
  version: string;
  children: React.ReactNode;
}) {
  const box = useRef<HTMLSpanElement>(null);
  const [inSight, setInSight] = useState(false);
  const [small, setSmall] = useState(false);
  useEffect(() => {
    if (!box.current) return;
    const observer = new IntersectionObserver((seen) =>
      setInSight(seen.at(-1)?.isIntersecting ?? false),
    );
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);
  const url = usePicture(p.preview, p.version, inSight);
  return (
    <span
      ref={box}
      className="flex h-28 w-full items-center justify-center overflow-hidden rounded-md border border-border/60 bg-muted/40"
    >
      {url ? (
        <img
          src={url}
          alt=""
          draggable={false}
          className={small ? "max-h-full max-w-full" : "size-full object-cover object-top"}
          onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) =>
            setSmall(Math.max(naturalWidth, naturalHeight) < SMALL)
          }
        />
      ) : (
        p.children
      )}
    </span>
  );
}
