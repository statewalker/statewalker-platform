// The layers of a map beside it: what is drawn, in which colors and what they mean, and what is added;
// and the card of a shape that somebody pressed on. What a layer's shapes are is asked as the page's
// member, who may not read each of the files.

import type { ClientContext } from "@statewalker/core.sdk/client";
import {
  Button,
  cn,
  Icon,
  Input,
  NativeSelect,
  NativeSelectOption,
} from "@statewalker/core.ui.view-shadcn";
import {
  DescribeLayer,
  type Description,
  FindShapes,
  type Found,
  isLayer,
  isShapes,
  type Listed,
  SHAPES,
} from "@statewalker/fragment.geo-layers/api";
import { FindFiles } from "@statewalker/system.files/api";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Layer, MapContent, PutLayer } from "../src/api.js";
import type { Label } from "../src/labels.js";
import type { LayerModel } from "../src/views.js";
import { COLORS, colorOf, legendOf, type Row, type Shape, type ToDraw } from "./layers.js";

type Texts = (key: Label, params?: Record<string, string>) => string;
const nameOf = (uri: string) => decodeURIComponent(uri.split("/").at(-1) ?? uri);
const calledOf = (layer: Layer) => {
  const name = nameOf(layer.file);
  const own = isShapes(name) ? name.slice(0, -SHAPES.length) : name.replace(/\.\w+$/, "");
  return layer.name || own || layer.file;
};
const said = (e: unknown) => String((e as Error)?.message ?? e);

export interface Described extends ToDraw {
  /** What its shapes are, as this member may know them. */
  about?: Description;
  problem: string;
}

/** The layers as they are drawn, each with what its shapes say: asked again when they changed. */
export function useLayers(
  page: Pick<ClientContext, "run">,
  map: MapContent | null | undefined,
  models: readonly LayerModel[] | undefined,
): Described[] {
  const [known, setKnown] = useState<Record<string, { about?: Description; problem?: string }>>({});
  const asked = useRef(new Map<string, string>());
  // a page's model is changed in place: what it says now is what is compared
  const key = JSON.stringify([map?.layers ?? [], models ?? []]);
  const all = useMemo(() => {
    const [layers, models] = JSON.parse(key) as [Layer[], LayerModel[]];
    return layers.map((layer) => ({ layer, model: models.find(({ id }) => id === layer.id) }));
  }, [key]);
  useEffect(() => {
    for (const { layer, model } of all) {
      if (!model?.tiles && !model?.asks) continue;
      const what = JSON.stringify([model.uri, model.rev, layer.by, layer.params, model.tiles]);
      if (asked.current.get(layer.id) === what) continue;
      asked.current.set(layer.id, what);
      const tell = (its: { about?: Description; problem?: string }) => {
        // what is answered late is of another property or an older change
        if (asked.current.get(layer.id) === what) setKnown((was) => ({ ...was, [layer.id]: its }));
      };
      const args = {
        file: model.uri,
        ...(layer.by && { property: layer.by }),
        ...(layer.params && { params: layer.params }),
      };
      page.run(DescribeLayer.id, args).then(
        (about) => tell({ about: about as Description }),
        (e) => tell({ problem: said(e) }),
      );
    }
  }, [all, page]);
  return useMemo(
    () =>
      all.map(({ layer, model }) => {
        const { about, problem = "" } = known[layer.id] ?? {};
        const values = about?.values?.property === layer.by ? about?.values : undefined;
        return {
          ...{ layer, model, values },
          // a reason of its own is told to who may know it
          problem: (model?.asks && problem) || model?.problem || problem,
          ...(about && model?.tiles && { about }),
        };
      }),
    [all, known],
  );
}

const number = (v: number) =>
  v.toLocaleString(document.documentElement.lang || undefined, { maximumSignificantDigits: 4 });

function Legend({ rows, numbers, t }: { rows: Row[]; numbers: boolean; t: Texts }) {
  return (
    <ul className="flex flex-col gap-0.5 ps-9 text-xs">
      {rows.map(({ value, from, color }, i) => {
        const next = rows[i + 1]?.from;
        const text = !numbers
          ? value === undefined
            ? t("others")
            : typeof value === "boolean"
              ? t(value ? "yes" : "no")
              : String(value)
          : next === undefined
            ? `≥ ${number(from as number)}`
            : `${number(from as number)} – ${number(next)}`;
        return (
          <li key={`${value}/${from}`} className="flex items-center gap-2">
            <span
              aria-hidden
              className="size-3 shrink-0 rounded-sm border border-black/10"
              style={{ background: color }}
            />
            <span className="truncate">{text}</span>
          </li>
        );
      })}
    </ul>
  );
}

export function LayersPanel({
  page,
  uri,
  layers,
  all,
  locked,
  t,
  put,
  remove,
  show,
  close,
}: {
  page: Pick<ClientContext, "run">;
  uri: string;
  layers: readonly Layer[];
  all: readonly Described[];
  locked: boolean;
  t: Texts;
  put(its: PutLayer): void;
  remove(id: string): void;
  show(box: Description["box"]): void;
  close(): void;
}) {
  const [open, setOpen] = useState<string>();
  const [files, setFiles] = useState<string[]>();
  const [wrong, setWrong] = useState("");
  const used = all.map(({ model }) => model?.uri).join("\n");
  useEffect(() => {
    if (locked) return;
    page.run(FindFiles.id, {}).then(
      (found) => {
        const project = /^resource:\/\/[^/]+/.exec(uri)?.[0];
        const { projects } = found as { projects: { uri: string; paths: string[] }[] };
        // those beside the map first
        projects.sort((a, b) => Number(b.uri === project) - Number(a.uri === project));
        setFiles(
          projects.flatMap(({ uri, paths }) =>
            paths.filter(isLayer).map((path) => `${uri}/${path.replace(/^\//, "")}`),
          ),
        );
      },
      (e) => setWrong(said(e)),
    );
  }, [page, uri, locked]);
  const free = files?.filter((file) => !used.split("\n").includes(file));
  const project = /^resource:\/\/[^/]+\//.exec(uri)?.[0] ?? "";
  return (
    <section
      aria-label={t("layers")}
      className="absolute start-2 top-2 z-10 flex max-h-[calc(100%-3rem)] w-64 max-w-[calc(100%-1rem)] flex-col gap-2 overflow-auto rounded-md border bg-popover p-2 text-popover-foreground text-sm shadow-md"
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.defaultPrevented) return;
        e.preventDefault();
        close();
      }}
    >
      <div className="flex items-center gap-1 ps-1">
        <h3 className="flex-1 font-medium">{t("layers")}</h3>
        <Button
          size="icon"
          variant="ghost"
          className="size-7"
          aria-label={t("close")}
          onClick={close}
        >
          <Icon name="x" />
        </Button>
      </div>
      {!all.length && <p className="px-1 text-muted-foreground">{t("noLayers")}</p>}
      <ul className="flex flex-col gap-1">
        {all
          .map((its, index) => {
            const { layer, about, values, problem } = its;
            const name = calledOf(layer);
            const isOpen = open === layer.id;
            const made = its.model?.made;
            const fields = about?.fields.filter(({ type }) => type !== "other") ?? [];
            return (
              <li key={layer.id} className="flex flex-col gap-1">
                <div className="flex items-center gap-1">
                  <Button
                    size="icon"
                    variant="ghost"
                    className="size-7"
                    disabled={locked}
                    aria-pressed={!layer.hidden}
                    aria-label={t("shown", { name })}
                    title={t("shown", { name })}
                    onClick={() => put({ id: layer.id, hidden: !layer.hidden })}
                  >
                    <Icon name={layer.hidden ? "eye-off" : "eye"} />
                  </Button>
                  <button
                    type="button"
                    aria-expanded={isOpen}
                    className="flex min-w-0 flex-1 items-center gap-2 rounded-sm px-1 py-1 text-start hover:bg-muted focus-visible:outline-2 focus-visible:outline-ring"
                    onClick={() => setOpen(isOpen ? undefined : layer.id)}
                  >
                    {!layer.by && (!made || (layer.color && !made.pictures)) && (
                      <span
                        aria-hidden
                        className="size-3 shrink-0 rounded-sm border border-black/10"
                        style={{ background: colorOf(layers, layer.id) }}
                      />
                    )}
                    <span
                      className={cn("min-w-0 flex-1 truncate", layer.hidden && "opacity-60")}
                      title={name}
                    >
                      {name}
                    </span>
                    <Icon name={isOpen ? "chevron-down" : "chevron-right"} />
                  </button>
                </div>
                {problem && <p className="ps-9 text-muted-foreground text-xs">{problem}</p>}
                {layer.by && values && !layer.hidden && (
                  <>
                    <p className="truncate ps-9 font-medium text-xs">{layer.by}</p>
                    <Legend {...legendOf(values)} t={t} />
                  </>
                )}
                {isOpen && (
                  <div className="flex flex-col gap-2 rounded-md bg-muted/50 p-2">
                    {about?.tiles && (
                      <p className="text-muted-foreground text-xs">
                        {t(about.tiles.kind === "pictures" ? "pictures" : "tiles", {
                          from: String(about.tiles.from),
                          to: String(about.tiles.to),
                        })}
                      </p>
                    )}
                    {about && !about.tiles && (
                      <p className="text-muted-foreground text-xs">
                        {t("counted", { count: number(about.count) })}
                      </p>
                    )}
                    {!locked && (
                      <>
                        <Input
                          key={name}
                          aria-label={t("name")}
                          defaultValue={name}
                          maxLength={200}
                          className="h-8"
                          onBlur={(e) => {
                            const value = e.target.value.trim();
                            if (value !== name) put({ id: layer.id, name: value });
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") e.currentTarget.blur();
                          }}
                        />
                        {its.model?.names.map((param) => (
                          <div key={param} className="flex items-center gap-2 text-xs">
                            <span className="max-w-24 truncate" title={param}>
                              {param}
                            </span>
                            <Input
                              aria-label={param}
                              key={String(layer.params?.[param] ?? "")}
                              defaultValue={String(layer.params?.[param] ?? "")}
                              maxLength={1000}
                              className="h-8 min-w-0 flex-1"
                              onBlur={(e) => {
                                const { [param]: was = "", ...others } = layer.params ?? {};
                                const value = e.target.value.trim();
                                if (value === String(was)) return;
                                put({
                                  id: layer.id,
                                  params: { ...others, ...(value && { [param]: value }) },
                                });
                              }}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") e.currentTarget.blur();
                              }}
                            />
                          </div>
                        ))}
                        {!made && (
                          <NativeSelect
                            aria-label={t("by")}
                            value={layer.by ?? ""}
                            onChange={(e) => put({ id: layer.id, by: e.target.value })}
                          >
                            <NativeSelectOption value="">{t("oneColor")}</NativeSelectOption>
                            {layer.by && !fields.some((field) => field.name === layer.by) && (
                              <NativeSelectOption value={layer.by}>{layer.by}</NativeSelectOption>
                            )}
                            {fields.map((field) => (
                              <NativeSelectOption key={field.name} value={field.name}>
                                {t("byProperty", { name: field.name })}
                              </NativeSelectOption>
                            ))}
                          </NativeSelect>
                        )}
                        {!layer.by && !made?.pictures && (
                          <div className="flex flex-wrap gap-1">
                            {COLORS.map((color) => (
                              <button
                                key={color}
                                type="button"
                                aria-label={`${t("color")} ${color}`}
                                aria-pressed={
                                  (made ? layer.color : colorOf(layers, layer.id)) === color
                                }
                                className="size-5 rounded-full border-2 border-transparent outline-none ring-offset-1 focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-foreground"
                                style={{ background: color }}
                                onClick={() => put({ id: layer.id, color })}
                              />
                            ))}
                          </div>
                        )}
                        <label className="flex items-center gap-2 text-xs">
                          {t("opacity")}
                          <input
                            key={layer.opacity}
                            type="range"
                            min={0.1}
                            max={1}
                            step={0.1}
                            defaultValue={layer.opacity ?? 1}
                            className="min-w-0 flex-1 accent-primary"
                            onPointerUp={(e) =>
                              put({ id: layer.id, opacity: Number(e.currentTarget.value) })
                            }
                            onKeyUp={(e) => {
                              const opacity = Number(e.currentTarget.value);
                              if (opacity !== (layer.opacity ?? 1)) put({ id: layer.id, opacity });
                            }}
                          />
                        </label>
                      </>
                    )}
                    <div className="flex items-center gap-1">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={!about?.box}
                        onClick={() => show(about?.box)}
                      >
                        {t("showLayer")}
                      </Button>
                      {!locked && (
                        <>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="ms-auto size-8"
                            aria-label={t("higher")}
                            title={t("higher")}
                            disabled={index === all.length - 1}
                            onClick={() => put({ id: layer.id, index: index + 1 })}
                          >
                            <Icon name="arrow-up" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="size-8"
                            aria-label={t("lower")}
                            title={t("lower")}
                            disabled={!index}
                            onClick={() => put({ id: layer.id, index: index - 1 })}
                          >
                            <Icon name="arrow-down" />
                          </Button>
                          <Button
                            size="icon"
                            variant="ghost"
                            className="size-8"
                            aria-label={t("removeLayer")}
                            title={t("removeLayer")}
                            onClick={() => remove(layer.id)}
                          >
                            <Icon name="trash-2" />
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                )}
              </li>
            );
          })
          .reverse()}
      </ul>
      {!locked &&
        files &&
        (free?.length ? (
          <NativeSelect
            aria-label={t("addLayer")}
            value=""
            onChange={(e) => e.target.value && put({ file: e.target.value })}
          >
            <NativeSelectOption value="">{t("addLayer")}</NativeSelectOption>
            {free.map((file) => (
              <NativeSelectOption key={file} value={file}>
                {file.startsWith(project) ? file.slice(project.length) : file.slice(11)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        ) : (
          <p className="px-1 text-muted-foreground text-xs">{t("noFiles")}</p>
        ))}
      {wrong && <p className="px-1 text-xs">{wrong}</p>}
    </section>
  );
}

const shown = (value: unknown) =>
  typeof value === "object" && value !== null ? JSON.stringify(value) : String(value);

/** What the file says of a shape, in a corner of the map. */
export function ShapeCard({
  page,
  shape,
  of,
  t,
  close,
}: {
  page: Pick<ClientContext, "run">;
  shape: Shape;
  of: Described | undefined;
  t: Texts;
  close(): void;
}) {
  const [found, setFound] = useState<Found | null>();
  const [wrong, setWrong] = useState("");
  const [file, rev] = [of?.model?.uri, of?.model?.rev];
  const given = JSON.stringify(of?.layer.params ?? {});
  const { says } = shape;
  useEffect(() => {
    if (!file || says) return;
    let over = false;
    page.run(FindShapes.id, { file, ids: [shape.id], params: JSON.parse(given) }).then(
      (its) => !over && setFound((its as Listed).shapes[0] ?? null),
      (e) => !over && setWrong(said(e)),
    );
    return () => {
      over = true;
    };
    // `rev`: it may say something else since
  }, [page, file, rev, given, shape.id, says]);
  if (!of) return null;
  const properties = says?.properties ?? found?.properties ?? {};
  const entries = Object.entries(properties).filter(([, v]) => v !== null);
  const layer = calledOf(of.layer);
  const name = says ? String(says.properties.name ?? says.sourceLayer) : found?.name;
  return (
    <section
      aria-label={name ?? layer}
      className="absolute end-2 bottom-6 z-20 flex max-h-[50%] w-72 max-w-[calc(100%-1rem)] flex-col gap-2 overflow-auto rounded-md border bg-popover p-3 text-popover-foreground text-sm shadow-md"
    >
      <div className="flex items-start gap-1">
        <div className="min-w-0 flex-1">
          <p className="break-words font-medium">{name ?? layer}</p>
          {name && <p className="truncate text-muted-foreground text-xs">{layer}</p>}
        </div>
        <Button
          size="icon"
          variant="ghost"
          className="size-7"
          aria-label={t("close")}
          onClick={close}
        >
          <Icon name="x" />
        </Button>
      </div>
      {wrong && <p role="status">{wrong}</p>}
      {(found === null || ((found || says) && !entries.length)) && (
        <p className="text-muted-foreground">{t("nothing")}</p>
      )}
      {!!entries.length && (
        <dl className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-x-3 gap-y-1">
          {entries.map(([key, value]) => (
            <div key={key} className="contents">
              <dt className="break-words text-muted-foreground">{key}</dt>
              <dd className="whitespace-pre-wrap break-words">{shown(value)}</dd>
            </div>
          ))}
        </dl>
      )}
    </section>
  );
}
