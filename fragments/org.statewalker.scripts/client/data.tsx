// The Data view's panel (statewalker/statewalker-root#1148): the tables that a project's scripts
// keep, a query and its rows, and their blobs, each to download or delete. It draws the view's data
// model and runs its actions, as the Scripts panel does.

import { fromBase64 } from "@statewalker/core.sdk";
import type { ClientContext } from "@statewalker/core.sdk/client";
import { runOn, useModel, useViewState } from "@statewalker/core.shell.browser";
import {
  Alert,
  AlertDescription,
  Button,
  cn,
  Icon,
  NativeSelect,
  NativeSelectOption,
  Textarea,
} from "@statewalker/core.ui.view-shadcn";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { useEffect, useState } from "react";
import { type BlobInfo, ReadBlob, type Rows, type Table } from "../src/api.js";
import { TEXTS } from "../src/texts.js";
import { useFollowing } from "./following.js";
import { ROW, TEXT, TITLE } from "./styles.js";

interface Model {
  labels?: Record<string, string>;
  projects?: { uri: string; name: string }[] | null;
  project?: string | null;
  tables?: Table[] | null;
  blobs?: BlobInfo[] | null;
  answer?: Rows | null;
  error?: string | null;
  stale?: number | null;
  /** The project the member works in, and the one they did when this was read. */
  current?: string | null;
  seen?: string | null;
}

/** The page's context, once the page shows its runtime. */
let page: ClientContext | undefined;
export const usePage = (context: ClientContext) => {
  page = context;
};

async function download(project: string, key: string) {
  if (!page) return;
  const { name, base64 } = (await page.run(ReadBlob.id, { project, key })) as {
    name: string;
    base64: string;
  };
  const href = URL.createObjectURL(new Blob([fromBase64(base64)]));
  Object.assign(document.createElement("a"), { href, download: name }).click();
  URL.revokeObjectURL(href);
}

const sizeOf = (bytes: number) =>
  bytes < 1000
    ? `${bytes} B`
    : bytes < 1_000_000
      ? `${(bytes / 1000).toFixed(1)} kB`
      : `${(bytes / 1_000_000).toFixed(1)} MB`;
const cell = (value: unknown) =>
  value === null || value === undefined
    ? "NULL"
    : typeof value === "object"
      ? JSON.stringify(value)
      : String(value);

function Answer({ rows, none }: { rows: Rows; none: string }) {
  const columns = rows.columns ?? [];
  const all = rows.rows ?? [];
  if (!all.length) return <p className="px-2 pb-1 text-muted-foreground">{none}</p>;
  return (
    <div className="max-h-80 shrink-0 overflow-auto border-b">
      <table className="font-mono">
        <thead>
          <tr>
            {columns.map((c) => (
              <th
                key={c}
                scope="col"
                className="sticky top-0 bg-background px-2 py-1 text-start font-medium"
              >
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {all.map((row, i) => (
            <tr key={i} className="border-t">
              {columns.map((c) => (
                <td
                  key={c}
                  className={cn(
                    "max-w-80 truncate px-2 py-0.5 align-top",
                    (row[c] === null || row[c] === undefined) && "text-muted-foreground",
                  )}
                  title={cell(row[c])}
                >
                  {cell(row[c])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function DataPanel({ client, surfaceId }: ComponentProps) {
  const m = useModel(client, surfaceId) as Model;
  const say = (key: keyof typeof TEXTS, params: Record<string, unknown> = {}) =>
    (m.labels?.[key] ?? TEXTS[key]).replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? ""));
  const act = (action: string, input: Record<string, unknown> = {}) =>
    runOn(client, surfaceId, action, input);
  // what is not there yet, and an empty list, may come as null
  const project = m.project ?? "";
  const projects = m.projects ?? [];
  const tables = m.tables ?? [];
  const blobs = m.blobs ?? [];
  const [texts, setTexts] = useViewState<Record<string, string>>(surfaceId, "sql", {});
  const sql = texts[project] ?? "";
  const [failed, setFailed] = useState("");
  const [picked, setFrom] = useState("");
  const others = projects.filter(({ uri }) => uri !== project);
  const from = (others.find(({ uri }) => uri === picked) ?? others[0])?.uri ?? "";

  // something moved (the runtime marks the view stale): read it again, as this member
  useEffect(() => {
    if (m.stale) runOn(client, surfaceId, "show", {});
  }, [m.stale, client, surfaceId]);
  useFollowing(client, surfaceId, m);

  const open = (table: string) => {
    const text = `select * from "${table.replaceAll('"', '""')}" limit 100`;
    setTexts({ ...texts, [project]: text });
    act("query", { sql: text });
  };
  const error = m.error || failed;

  return (
    <div className="flex h-full flex-col overflow-auto text-xs">
      {error ? (
        <Alert variant="destructive" className="rounded-none border-x-0">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}
      {projects.length > 1 ? (
        <NativeSelect
          size="sm"
          className="m-1"
          aria-label={say("view.project")}
          value={project}
          onChange={(e) => act("show", { project: e.target.value })}
        >
          {projects.map(({ uri, name }) => (
            <NativeSelectOption key={uri} value={uri}>
              {name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      ) : null}
      {project ? (
        <>
          <h3 className={TITLE}>{say("data.tables")}</h3>
          {tables.length ? (
            <ul aria-label={say("data.tables")}>
              {tables.map(({ name, columns, rows }) => (
                <li key={name}>
                  <button type="button" className={ROW} onClick={() => open(name)}>
                    <span className="font-mono">{name}</span>
                    <span className="min-w-0 flex-1 truncate text-muted-foreground">
                      {(columns ?? []).join(", ")}
                    </span>
                    <span className="text-muted-foreground">
                      {say("data.rows", { count: rows })}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-2 pb-1 text-muted-foreground">{say("data.notables")}</p>
          )}
          <h3 className={TITLE}>{say("data.sql")}</h3>
          <Textarea
            rows={3}
            aria-label={say("data.sql")}
            className={cn(TEXT, "mx-2 min-h-0 w-auto shrink-0 rounded-none text-xs")}
            placeholder={say("data.sql.hint")}
            spellCheck={false}
            value={sql}
            onChange={(e) => setTexts({ ...texts, [project]: e.target.value })}
          />
          <div className="flex gap-1 px-2 py-1">
            <Button size="xs" disabled={!sql.trim()} onClick={() => act("query", { sql })}>
              <Icon name="play" plain />
              {say("data.run")}
            </Button>
            <Button
              size="xs"
              variant="outline"
              disabled={!sql.trim()}
              onClick={() => act("change", { sql })}
            >
              {say("data.change")}
            </Button>
          </div>
          {m.answer ? <Answer rows={m.answer} none={say("data.norows")} /> : null}
          {m.answer?.more ? (
            <p className="px-2 pb-1 text-muted-foreground">
              {say("data.more", { count: m.answer.more })}
            </p>
          ) : null}
          <h3 className={TITLE}>{say("data.blobs")}</h3>
          {blobs.length ? (
            <ul aria-label={say("data.blobs")}>
              {blobs.map(({ key, size }) => (
                <li key={key} className="flex items-center gap-1 border-b px-2">
                  <span className="min-w-0 flex-1 truncate font-mono" title={key}>
                    {key}
                  </span>
                  <span className="text-muted-foreground">{sizeOf(size)}</span>
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label={`${say("data.download")}: ${key}`}
                    title={say("data.download")}
                    onClick={() => {
                      setFailed("");
                      download(project, key).catch((e: Error) => setFailed(e.message));
                    }}
                  >
                    <Icon name="download" plain />
                  </Button>
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label={`${say("data.delete")}: ${key}`}
                    title={say("data.delete")}
                    onClick={() => act("delete", { key })}
                  >
                    <Icon name="trash-2" plain />
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-2 pb-1 text-muted-foreground">{say("data.noblobs")}</p>
          )}
          {tables.length || blobs.length ? (
            <div className="px-2 py-2">
              <Button size="xs" variant="outline" onClick={() => act("erase")}>
                {say("data.erase")}
              </Button>
            </div>
          ) : others.length ? (
            <div className="flex flex-wrap items-center gap-1 px-2 py-2">
              <span aria-hidden="true">{say("data.from")}</span>
              <NativeSelect
                size="sm"
                aria-label={say("data.from")}
                value={from}
                onChange={(e) => setFrom(e.target.value)}
              >
                {others.map(({ uri, name }) => (
                  <NativeSelectOption key={uri} value={uri}>
                    {name}
                  </NativeSelectOption>
                ))}
              </NativeSelect>
              <Button size="xs" variant="outline" onClick={() => act("copy", { from })}>
                {say("data.copy")}
              </Button>
            </div>
          ) : null}
        </>
      ) : (
        <p className="px-2 py-1.5 text-muted-foreground">{say("view.noproject")}</p>
      )}
    </div>
  );
}
