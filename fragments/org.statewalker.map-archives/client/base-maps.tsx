// `BaseMaps`: the regions that are on this server, and the map where another is chosen: a place found by
// its name, or an area drawn. Everything is asked with commands, as the page's member.

import type { ClientContext } from "@statewalker/core.sdk/client";
import { FRAGMENT, fragmentAddresses, useModel } from "@statewalker/core.shell.browser";
import { Button, Icon, Input, Progress } from "@statewalker/core.ui.view-shadcn";
import { CancelJob } from "@statewalker/system.jobs/api";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import {
  type Area,
  type Box,
  DETAIL,
  DownloadRegion,
  type Drawn,
  FindArea,
  HEIGHTS_DETAIL,
  HEIGHTS_SOURCES,
  ID,
  ListRegions,
  type Planned,
  PlanRegion,
  type Region,
  RemoveRegion,
  WORLD,
  WORLD_DETAIL,
  WORLD_HEIGHTS_DETAIL,
} from "../src/api.js";
import { LABELS, type Label } from "../src/labels.js";
import type { Choosing } from "./choosing.js";
import { drawsSimply, flavorOf, languageOf, onDrawing, onLook } from "./look.js";

const DETAILS = [6, 10, 12, 14, 15] as const;
/** The same of the heights. */
const HIGH = [4, 8, 10, 12] as const;
/** How long one types before what is typed is looked for, in ms. */
const PAUSE = 200;

/** The map, by what this browser draws with. */
async function chooserIn(page: ClientContext, element: HTMLElement, drawn: Drawn) {
  const look = [flavorOf(), languageOf()] as const;
  if (drawsSimply()) {
    const { SimpleChooser } = await import("./simple-chooser.js");
    return new SimpleChooser(page, element, drawn, ...look);
  }
  const { Chooser } = await import("./chooser.js");
  return Chooser.in(page, element, drawn, ...look);
}

const messageOf = (e: unknown) => String((e as Error)?.message ?? e);

/** `12,345,678` bytes as `12.3 MB`, in the page's language. */
export function sizeOf(bytes: number, language: string): string {
  const [value, unit] =
    bytes >= 1e9
      ? [bytes / 1e9, "gigabyte"]
      : bytes >= 1e6
        ? [bytes / 1e6, "megabyte"]
        : [bytes / 1e3, "kilobyte"];
  return new Intl.NumberFormat(language, {
    style: "unit",
    unit: unit as string,
    maximumFractionDigits: (value as number) < 10 ? 1 : 0,
  }).format(value as number);
}

interface Chosen {
  /** By its name, or by its box alone. */
  area?: string;
  box: Box;
  detail: number;
  heights?: boolean;
}
/** What is usual for an area. */
const detailFor = (area: string | undefined, heights?: boolean) =>
  area === WORLD
    ? heights
      ? WORLD_HEIGHTS_DETAIL
      : WORLD_DETAIL
    : heights
      ? HEIGHTS_DETAIL
      : DETAIL;

export default function BaseMaps({
  client,
  surfaceId,
  page,
}: ComponentProps & { page: ClientContext }) {
  const model = useModel(client, surfaceId) as {
    labels?: Record<Label, string>;
    drawn?: Drawn;
    turn?: number;
  };
  const { drawn, turn } = model ?? {};
  const t = (key: Label, params: Record<string, string> = {}) =>
    Object.entries(params).reduce(
      (text, [name, value]) => text.replace(`{${name}}`, value),
      model?.labels?.[key] ?? LABELS[key],
    );
  const language = languageOf();
  const id = useId();
  const run = useCallback(
    <T,>(command: { id: string }, args: object = {}) => page.run(command.id, args) as Promise<T>,
    [page],
  );

  const [listed, setListed] = useState<{ regions: Region[]; add: boolean; remove: boolean }>();
  const [problem, setProblem] = useState("");
  useEffect(() => {
    // each turn is another answer
    if (turn === undefined) return;
    let over = false;
    run<typeof listed>(ListRegions).then(
      (answer) => !over && setListed(answer),
      (e) => !over && setProblem(messageOf(e)),
    );
    return () => {
      over = true;
    };
  }, [run, turn]);

  // ---- the map
  const host = useRef<HTMLDivElement>(null);
  const [chooser, setChooser] = useState<Choosing>();
  const rev = drawn?.rev;
  const first = useRef<Drawn>(undefined);
  first.current = drawn;
  const known = rev !== undefined;
  const simple = useSyncExternalStore(onDrawing, drawsSimply);
  useEffect(() => {
    const element = host.current;
    if (!element || !known || !first.current) return;
    let over = false;
    let made: Choosing | undefined;
    chooserIn(page, element, first.current).then(
      (its) => {
        if (over) return its.dispose();
        made = its;
        setChooser(its);
      },
      // the names still do
      (e) => console.warn("The map:", e),
    );
    const sized = new ResizeObserver(() => made?.resize());
    sized.observe(element);
    return () => {
      over = true;
      sized.disconnect();
      made?.dispose();
      setChooser(undefined);
    };
  }, [page, known, simple]);
  const styled = useRef(rev);
  useEffect(() => {
    if (!chooser || !drawn) return;
    const again = () => void chooser.restyle(drawn, flavorOf(), languageOf()).catch(console.warn);
    if (styled.current !== drawn.rev) again();
    styled.current = drawn.rev;
    return onLook(again);
  }, [chooser, drawn]);
  useEffect(() => {
    if (chooser && listed) chooser.here(listed.regions);
  }, [chooser, listed]);

  // ---- a place by its name
  const [text, setText] = useState("");
  const [found, setFound] = useState<Area[]>([]);
  useEffect(() => {
    if (!text.trim()) return setFound([]);
    let over = false;
    const timer = setTimeout(() => {
      run<{ areas: Area[] }>(FindArea, { text, rows: 6 }).then(
        ({ areas }) => !over && setFound(areas),
        (e) => !over && setProblem(messageOf(e)),
      );
    }, PAUSE);
    return () => {
      over = true;
      clearTimeout(timer);
    };
  }, [run, text]);

  // ---- what is chosen, and how large it is
  const [chosen, setChosen] = useState<Chosen>();
  const [plan, setPlan] = useState<Planned>();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [drawing, setDrawing] = useState(false);
  const wanted = useCallback(({ area, ...its }: Chosen) => (area ? { area, ...its } : its), []);
  const choose = (next: Chosen, go: boolean) => {
    setChosen(next);
    setName(next.area ?? "");
    chooser?.choose(next.box, go);
  };
  useEffect(() => {
    setPlan(undefined);
    setProblem("");
    if (!chosen) return;
    let over = false;
    run<Planned>(PlanRegion, wanted(chosen)).then(
      (answer) => {
        if (over) return;
        setPlan(answer);
        setName((now) => now || answer.name);
      },
      (e) => !over && setProblem(messageOf(e)),
    );
    return () => {
      over = true;
    };
  }, [run, chosen, wanted]);

  // one who looks for heights goes on with them
  const high = chosen?.heights ? { heights: true } : {};
  const take = (area: Area) => {
    setText("");
    setFound([]);
    const label = area.kind === "world" ? WORLD : area.name;
    choose(
      { ...high, area: label, box: area.box, detail: detailFor(label, chosen?.heights) },
      true,
    );
    if (area.kind === "world") setName(area.name);
  };
  const draw = async () => {
    setDrawing(true);
    const box = await chooser?.draw();
    setDrawing(false);
    if (box) choose({ ...high, box, detail: chosen?.detail ?? DETAIL }, false);
    else chooser?.choose(chosen?.box);
  };
  const download = async () => {
    if (!chosen) return;
    setBusy(true);
    try {
      await run(DownloadRegion, { ...wanted(chosen), name: name.trim() || undefined });
      setChosen(undefined);
      chooser?.choose(undefined);
    } catch (e) {
      setProblem(messageOf(e));
    }
    setBusy(false);
  };
  const tell = (e: unknown) => setProblem(messageOf(e));
  const detailOf = ({ detail, heights }: Pick<Region, "detail" | "heights">) =>
    heights
      ? t("high", { detail: t(`heights.${HIGH.find((d) => d >= detail) ?? 12}`) })
      : t(`detail.${DETAILS.find((d) => d >= detail) ?? 15}`);
  const size = (bytes: number) => sizeOf(bytes, language);
  const day = (made: string) =>
    made && new Date(`${made}T12:00:00`).toLocaleDateString(language, { dateStyle: "medium" });

  return (
    <div className="@container sw-fill min-h-0 flex-1 overflow-auto">
      <div className="flex min-h-full flex-col @3xl:h-full @3xl:flex-row">
        <section
          aria-label={t("map")}
          className="relative h-80 shrink-0 overflow-hidden @3xl:h-full @3xl:flex-1"
        >
          <div ref={host} className="absolute inset-0" />
          {listed?.add && (
            <div className="absolute start-3 top-3 w-96 max-w-[calc(100%-1.5rem)]">
              <div className="flex flex-wrap gap-2">
                <Input
                  type="search"
                  value={text}
                  aria-label={t("find")}
                  placeholder={t("find")}
                  className="w-auto min-w-56 flex-1 bg-background shadow-sm"
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => {
                    const [best] = found;
                    if (e.key === "Enter" && best) take(best);
                    if (e.key === "Escape") setText("");
                  }}
                />
                <Button
                  variant="outline"
                  className="shrink-0 bg-background shadow-sm"
                  aria-pressed={drawing}
                  disabled={!chooser}
                  onClick={() => void draw()}
                >
                  {t(drawing ? "drawing" : "draw")}
                </Button>
              </div>
              {found.length > 0 && (
                <ul className="mt-1 overflow-hidden rounded-md border bg-background shadow-md">
                  {found.map((area) => (
                    <li key={`${area.kind}/${area.name}/${area.in}/${area.box}`}>
                      <button
                        type="button"
                        className="flex w-full items-baseline gap-2 px-3 py-1.5 text-start text-sm hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
                        onClick={() => take(area)}
                      >
                        <span>{area.name}</span>
                        <span className="truncate text-muted-foreground text-xs">
                          {area.kind === "region" ? t("area", { country: area.in ?? "" }) : area.in}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
          {drawn && drawn.regions > 0 && (
            <p className="pointer-events-none absolute end-0 bottom-0 bg-background/80 px-1.5 py-0.5 text-[11px]">
              {drawn.credits}
            </p>
          )}
        </section>

        <div className="flex min-w-0 flex-col gap-4 p-4 @3xl:w-96 @3xl:overflow-auto @3xl:border-s">
          <p className="text-muted-foreground text-sm">{t("intro")}</p>
          {problem && (
            <p role="alert" className="text-destructive text-sm">
              {problem}
            </p>
          )}
          {listed && !listed.add && <p className="text-sm">{t("visitor")}</p>}

          {chosen && (
            <form
              className="flex flex-col gap-3 border-y py-4"
              onSubmit={(e) => {
                e.preventDefault();
                void download();
              }}
            >
              <div className="flex flex-col gap-1 text-sm">
                <label htmlFor={`${id}-name`}>{t("name")}</label>
                <Input
                  id={`${id}-name`}
                  value={name}
                  maxLength={200}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="flex flex-col gap-1 text-sm">
                <label htmlFor={`${id}-kind`}>{t("kind")}</label>
                <select
                  id={`${id}-kind`}
                  className="h-9 rounded-md border bg-background px-2 text-sm"
                  value={chosen.heights ? "heights" : "streets"}
                  onChange={(e) => {
                    const { heights: _, ...its } = chosen;
                    const high = e.target.value === "heights";
                    setChosen({
                      ...its,
                      detail: detailFor(its.area, high),
                      ...(high && { heights: true }),
                    });
                  }}
                >
                  <option value="streets">{t("streets")}</option>
                  <option value="heights">{t("heights")}</option>
                </select>
              </div>
              <div className="flex flex-col gap-1 text-sm">
                <label htmlFor={`${id}-detail`}>{t("detail")}</label>
                <select
                  id={`${id}-detail`}
                  className="h-9 rounded-md border bg-background px-2 text-sm"
                  value={chosen.detail}
                  onChange={(e) => setChosen({ ...chosen, detail: Number(e.target.value) })}
                >
                  {chosen.heights
                    ? HIGH.map((detail) => (
                        <option key={detail} value={detail}>
                          {t(`heights.${detail}`)}
                        </option>
                      ))
                    : DETAILS.map((detail) => (
                        <option key={detail} value={detail}>
                          {t(`detail.${detail}`)}
                        </option>
                      ))}
                </select>
              </div>
              <p className="text-sm" aria-live="polite">
                {plan
                  ? t("size", {
                      size: size(plan.bytes),
                      tiles: plan.tiles.toLocaleString(language),
                      made: day(plan.made),
                      from: plan.from,
                    })
                  : !problem && t("measuring")}
              </p>
              {plan?.here && <p className="text-sm">{t("here", { name: plan.here })}</p>}
              <div className="flex gap-2">
                <Button type="submit" disabled={!plan || !!plan.here || busy}>
                  {t("download")}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setChosen(undefined);
                    chooser?.choose(undefined);
                  }}
                >
                  {t("cancel")}
                </Button>
              </div>
            </form>
          )}

          {listed && !listed.regions.length && !chosen && listed.add && (
            <div className="flex flex-col items-start gap-3">
              <p className="text-sm">{t("none")}</p>
              <Button
                variant="outline"
                onClick={() =>
                  take({ name: "World", kind: "world", box: [-180, -85.0511, 180, 85.0511] })
                }
              >
                {t("world")}
              </Button>
            </div>
          )}

          <ul className="flex flex-col divide-y">
            {listed?.regions.map((region) => (
              <li key={region.id} className="flex items-center gap-2 py-2">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-sm">{region.name}</p>
                  {region.state === "loading" ? (
                    <>
                      <p className="text-muted-foreground text-xs">
                        {region.done === undefined
                          ? t("waiting")
                          : t("loading", {
                              done: String(Math.floor(region.done * 100)),
                              size: size(region.bytes),
                            })}
                      </p>
                      <Progress className="mt-1" value={(region.done ?? 0) * 100} />
                    </>
                  ) : (
                    <p className="text-muted-foreground text-xs">
                      {t("region", {
                        size: size(region.bytes),
                        detail: detailOf(region),
                        made: day(region.made),
                      })}
                    </p>
                  )}
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`${t("show")}: ${region.name}`}
                  title={t("show")}
                  onClick={() => chooser?.look(region.box)}
                >
                  <Icon name="search" />
                </Button>
                {region.state === "loading" && region.job && (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`${t("cancel")}: ${region.name}`}
                    title={t("cancel")}
                    onClick={() => void run(CancelJob, { job: region.job }).catch(tell)}
                  >
                    <Icon name="x" />
                  </Button>
                )}
                {region.state === "ready" && listed.remove && (
                  <Button
                    variant="ghost"
                    size="icon"
                    aria-label={`${t("remove")}: ${region.name}`}
                    title={t("remove")}
                    onClick={() => void run(RemoveRegion, { id: region.id }).catch(tell)}
                  >
                    <Icon name="trash-2" />
                  </Button>
                )}
              </li>
            ))}
          </ul>
          {drawn?.relief && (
            <Sources key={drawn.relief.rev} page={page} title={t("sources")} tell={tell} />
          )}
        </div>
      </div>
    </div>
  );
}

/** One of those who measured the heights, as their list says it. */
interface Measured {
  source: string;
  name: string;
  producer: string;
  license: string;
  website?: string;
}
/** All of them, with their licenses, read from this server when somebody wants to see them. */
function Sources({
  page,
  title,
  tell,
}: {
  page: ClientContext;
  title: string;
  tell(problem: unknown): void;
}) {
  const [all, setAll] = useState<Measured[]>();
  const read = () => {
    const url = `${FRAGMENT}://${ID}/${HEIGHTS_SOURCES}`;
    fragmentAddresses(page)({ url, type: "json" }).then(
      ({ data }) => setAll(Array.isArray(data) ? data : []),
      tell,
    );
  };
  return (
    <details className="text-sm" onToggle={(e) => e.currentTarget.open && !all && read()}>
      <summary className="cursor-pointer">{title}</summary>
      <ul className="mt-2 flex flex-col gap-2 text-xs">
        {all?.map(({ source, name, producer, license, website }) => (
          <li key={source}>
            {website?.startsWith("https://") ? (
              <a href={website} target="_blank" rel="noreferrer" className="underline">
                {name}
              </a>
            ) : (
              name
            )}
            <br />
            <span className="text-muted-foreground">
              {producer} · {license}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}
