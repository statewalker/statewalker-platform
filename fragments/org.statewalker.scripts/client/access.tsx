// The panel of a project's variables and grant (statewalker/statewalker-root#1152). It draws the
// view's data model and runs its actions, as the Scripts panel does. A value typed here stays in the
// page until it is set: the state kept of a view would hold a secret.

import { runOn, useModel } from "@statewalker/core.shell.browser";
import {
  Alert,
  AlertDescription,
  Button,
  Checkbox,
  Icon,
  Input,
  NativeSelect,
  NativeSelectOption,
} from "@statewalker/core.ui.view-shadcn";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { useEffect, useId, useState } from "react";
import type { NamedSource, OfferedCommand, Variable } from "../src/api.js";
import { TEXTS } from "../src/texts.js";
import { useFollowing } from "./following.js";
import { TITLE } from "./styles.js";

interface Model {
  labels?: Record<string, string>;
  projects?: { uri: string; name: string }[] | null;
  project?: string | null;
  variables?: Variable[] | null;
  sources?: NamedSource[] | null;
  /** The grant: the folder ("" for none) and the commands. */
  folder?: string | null;
  commands?: string[] | null;
  offered?: OfferedCommand[] | null;
  /** What it says of the owner's model, none of it where they may not ask; and what was used. */
  ai?: { tokens?: number; visitor?: number; says?: string } | null;
  /** Whether this member may change the grant. */
  grants?: boolean | null;
  error?: string | null;
  stale?: number | null;
  /** The project the member works in, and the one they did when this was read. */
  current?: string | null;
  seen?: string | null;
}

/** The grant as it is typed. */
interface Grant {
  folder: string;
  commands: string[];
  asks: boolean;
  tokens: string;
  visitor: string;
}

const FIELD = "h-7 min-w-28 flex-1 rounded-none font-mono text-xs";

export function AccessPanel({ client, surfaceId }: ComponentProps) {
  const m = useModel(client, surfaceId) as Model;
  const say = (key: keyof typeof TEXTS) => m.labels?.[key] ?? TEXTS[key];
  const act = (action: string, input: Record<string, unknown> = {}) =>
    runOn(client, surfaceId, action, input);
  // what is not there yet, and an empty list, may come as null
  const project = m.project ?? "";
  const projects = m.projects ?? [];
  const variables = m.variables ?? [];
  const offered = m.offered ?? [];
  const granted: Grant = {
    folder: m.folder ?? "",
    commands: m.commands ?? [],
    asks: !!m.ai?.tokens,
    tokens: String(m.ai?.tokens ?? 100_000),
    visitor: String(m.ai?.visitor ?? ""),
  };
  const [typed, setTyped] = useState({ name: "", value: "", secret: false });
  const [edited, setEdited] = useState<Grant & { of: string }>();
  const grant = edited?.of === project ? edited : granted;
  const edit = (more: Partial<Grant>) => setEdited({ ...grant, ...more, of: project });
  const has = ({ id }: OfferedCommand) => Number(granted.commands.includes(id));
  const grantedFirst = (a: OfferedCommand, b: OfferedCommand) => has(b) - has(a);
  const secret = useId();
  const folder = useId();
  const model = useId();

  // something moved (the runtime marks the view stale): read it again, as this member
  useEffect(() => {
    if (m.stale) runOn(client, surfaceId, "show", {});
  }, [m.stale, client, surfaceId]);
  useFollowing(client, surfaceId, m);

  return (
    <div className="flex h-full flex-col overflow-auto text-xs">
      {m.error ? (
        <Alert variant="destructive" className="rounded-none border-x-0">
          <AlertDescription>{m.error}</AlertDescription>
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
          <h3 className={TITLE}>{say("access.variables")}</h3>
          {variables.length ? (
            <ul aria-label={say("access.variables")}>
              {variables.map((v) => (
                <li key={v.name} className="flex items-center gap-2 border-b px-2">
                  <span className="font-mono">{v.name}</span>
                  <span className="min-w-0 flex-1 truncate text-muted-foreground" title={v.value}>
                    {v.secret ? say("access.issecret") : v.value}
                  </span>
                  <Button
                    size="icon-xs"
                    variant="ghost"
                    aria-label={`${say("access.remove")}: ${v.name}`}
                    title={say("access.remove")}
                    onClick={() => act("remove", { name: v.name })}
                  >
                    <Icon name="trash-2" plain />
                  </Button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-2 pb-1 text-muted-foreground">{say("access.novariables")}</p>
          )}
          <form
            className="flex flex-wrap items-center gap-1 px-2 py-1"
            onSubmit={(e) => {
              e.preventDefault();
              act("set", typed);
              setTyped({ name: "", value: "", secret: false });
            }}
          >
            <Input
              className={FIELD}
              aria-label={say("access.name")}
              placeholder="API_KEY"
              pattern="[A-Z][A-Z0-9_]*"
              maxLength={64}
              value={typed.name}
              onChange={(e) =>
                setTyped({ ...typed, name: e.target.value.toUpperCase().replace(/[\s-]/g, "_") })
              }
            />
            <Input
              className={FIELD}
              aria-label={say("access.value")}
              placeholder={say("access.value")}
              type={typed.secret ? "password" : "text"}
              autoComplete="off"
              value={typed.value}
              onChange={(e) => setTyped({ ...typed, value: e.target.value })}
            />
            <Button
              size="xs"
              type="submit"
              variant="outline"
              disabled={!typed.name || !typed.value}
            >
              {say("access.set")}
            </Button>
            {/* a secret goes to the owner's vault */}
            {m.grants ? (
              <label htmlFor={secret} className="flex basis-full items-center gap-2">
                <Checkbox
                  id={secret}
                  checked={typed.secret}
                  onCheckedChange={(on) => setTyped({ ...typed, secret: on === true })}
                />
                {say("access.secret")}
              </label>
            ) : null}
          </form>
          <Sources
            key={project}
            sources={m.sources ?? []}
            connects={!!m.grants}
            say={say}
            act={act}
          />
          <h3 className={TITLE}>{say("access.grant")}</h3>
          <p className="px-2 pb-1 text-muted-foreground">{say("access.reads")}</p>
          <div className="flex items-center gap-2 px-2 pb-1">
            <label htmlFor={folder}>{say("access.folder")}</label>
            <Input
              id={folder}
              className={FIELD}
              placeholder={say("access.folder.hint")}
              disabled={!m.grants}
              value={grant.folder}
              onChange={(e) => edit({ folder: e.target.value })}
            />
          </div>
          <h4 className="px-2 pb-1">{say("access.commands")}</h4>
          {offered.length ? (
            <ul
              aria-label={say("access.commands")}
              className="max-h-64 shrink-0 overflow-auto border-y py-1"
            >
              {[...offered].sort(grantedFirst).map(({ id, title }) => (
                <li key={id}>
                  <label
                    htmlFor={`${folder}${id}`}
                    title={id}
                    className="flex items-center gap-2 px-2 py-0.5"
                  >
                    <Checkbox
                      id={`${folder}${id}`}
                      checked={grant.commands.includes(id)}
                      disabled={!m.grants}
                      onCheckedChange={(on) =>
                        edit({
                          commands: [
                            ...grant.commands.filter((c) => c !== id),
                            ...(on === true ? [id] : []),
                          ],
                        })
                      }
                    />
                    <span className="min-w-0 truncate">{title}</span>
                    <span className="min-w-0 flex-1 truncate text-end font-mono text-muted-foreground">
                      {id}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-2 pb-1 text-muted-foreground">{say("access.nocommands")}</p>
          )}
          <label htmlFor={model} className="flex items-center gap-2 px-2 pt-2 pb-1">
            <Checkbox
              id={model}
              checked={grant.asks}
              disabled={!m.grants}
              onCheckedChange={(on) => edit({ asks: on === true })}
            />
            {say("access.ai")}
          </label>
          {grant.asks
            ? (["tokens", "visitor"] as const).map((of) => (
                <div key={of} className="flex flex-wrap items-center gap-2 px-2 pb-1">
                  <label htmlFor={`${model}${of}`}>{say(`access.ai.${of}`)}</label>
                  <Input
                    id={`${model}${of}`}
                    className={FIELD}
                    inputMode="numeric"
                    placeholder={of === "visitor" ? say("access.ai.novisitor") : undefined}
                    disabled={!m.grants}
                    value={grant[of]}
                    onChange={(e) => edit({ [of]: e.target.value.replace(/\D/g, "") })}
                  />
                </div>
              ))
            : null}
          {m.ai?.says ? <p className="px-2 pb-1 text-muted-foreground">{m.ai.says}</p> : null}
          {m.grants ? (
            <div className="px-2 py-1">
              <Button
                size="xs"
                disabled={!edited || edited.of !== project}
                onClick={() => {
                  act("grant", {
                    folder: grant.folder.trim(),
                    // one that is not offered any more would be refused
                    commands: grant.commands.filter((id) => offered.some((c) => c.id === id)),
                    ...(grant.asks && {
                      ai: {
                        tokens: Number(grant.tokens),
                        ...(grant.visitor && { visitor: Number(grant.visitor) }),
                      },
                    }),
                  });
                  setEdited(undefined);
                }}
              >
                {say("access.save")}
              </Button>
            </div>
          ) : null}
          <p role="note" className="px-2 py-1 text-muted-foreground">
            {say("access.writers")}
          </p>
        </>
      ) : (
        <p className="px-2 py-1.5 text-muted-foreground">{say("view.noproject")}</p>
      )}
    </div>
  );
}

const NEW = {
  name: "",
  kind: "service" as NamedSource["kind"],
  protocol: "libsql",
  address: "",
  header: "",
  key: "",
  writes: false,
};
const KINDS = ["service", "database", "folder"] as const;
const PROTOCOLS = { libsql: "libSQL (Turso)", d1: "Cloudflare D1", postgres: "Postgres (Neon)" };
/** The address that a source of this kind, or protocol, is like. */
const LIKE: Record<string, string> = {
  service: "https://api.example.org/v1",
  folder: "resource://workspace/folder",
  libsql: "libsql://name.turso.io",
  d1: "https://api.cloudflare.com/client/v4/accounts/…/d1/database/…",
};

/** The project's data sources, and for an administrator the form that connects one. */
function Sources({
  sources,
  connects,
  say,
  act,
}: {
  sources: NamedSource[];
  connects: boolean;
  say: (key: keyof typeof TEXTS) => string;
  act: (action: string, input: Record<string, unknown>) => unknown;
}) {
  const [typed, setTyped] = useState(NEW);
  const type = (more: Partial<typeof NEW>) => setTyped({ ...typed, ...more });
  const writes = useId();
  const { name, kind, protocol } = typed;
  const postgres = kind === "database" && protocol === "postgres";
  return (
    <>
      <h3 className={TITLE}>{say("access.sources")}</h3>
      {sources.length ? (
        <ul aria-label={say("access.sources")}>
          {sources.map((it) => (
            <li key={it.name} className="flex items-center gap-2 border-b px-2">
              <span className="font-mono">{it.name}</span>
              <span className="shrink-0">{say(`access.kind.${it.kind}`)}</span>
              <span className="min-w-0 flex-1 truncate text-muted-foreground">
                {it.connected ? whereOf(it) : say("access.unconnected")}
              </span>
              {connects ? (
                <Button
                  size="icon-xs"
                  variant="ghost"
                  aria-label={`${say("access.remove")}: ${it.name}`}
                  title={say("access.remove")}
                  onClick={() => act("disconnect", { name: it.name })}
                >
                  <Icon name="trash-2" plain />
                </Button>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-2 pb-1 text-muted-foreground">{say("access.nosources")}</p>
      )}
      {connects ? (
        <form
          aria-label={say("access.sources")}
          className="flex flex-wrap items-center gap-1 px-2 py-1"
          onSubmit={(e) => {
            e.preventDefault();
            act("connect", {
              ...typed,
              // what the kind chosen has no field for
              address: postgres ? "" : typed.address,
              header: kind === "service" ? typed.header : "",
              key: kind === "folder" ? "" : typed.key,
            });
            setTyped(NEW);
          }}
        >
          <Input
            className={FIELD}
            aria-label={say("access.source")}
            placeholder="weather"
            pattern="[a-z][A-Za-z0-9_]*"
            maxLength={64}
            value={name}
            onChange={(e) => type({ name: e.target.value })}
          />
          <NativeSelect
            size="sm"
            aria-label={say("access.kind")}
            value={kind}
            onChange={(e) => type({ kind: e.target.value as typeof kind })}
          >
            {KINDS.map((k) => (
              <NativeSelectOption key={k} value={k}>
                {say(`access.kind.${k}`)}
              </NativeSelectOption>
            ))}
          </NativeSelect>
          {kind === "database" ? (
            <NativeSelect
              size="sm"
              aria-label={say("access.protocol")}
              value={protocol}
              onChange={(e) => type({ protocol: e.target.value })}
            >
              {Object.entries(PROTOCOLS).map(([id, title]) => (
                <NativeSelectOption key={id} value={id}>
                  {title}
                </NativeSelectOption>
              ))}
            </NativeSelect>
          ) : null}
          {postgres ? null : (
            <Input
              className={`${FIELD} basis-full`}
              aria-label={say("access.address")}
              placeholder={LIKE[kind === "database" ? protocol : kind]}
              value={typed.address}
              onChange={(e) => type({ address: e.target.value })}
            />
          )}
          {kind === "folder" ? null : (
            <Input
              className={FIELD}
              aria-label={say(postgres ? "access.connection" : "access.key")}
              placeholder={say(postgres ? "access.connection" : "access.key")}
              type="password"
              autoComplete="off"
              value={typed.key}
              onChange={(e) => type({ key: e.target.value })}
            />
          )}
          {kind === "service" ? (
            <Input
              className={FIELD}
              aria-label={say("access.header")}
              placeholder="Authorization: Bearer"
              pattern="[-A-Za-z0-9]+"
              value={typed.header}
              onChange={(e) => type({ header: e.target.value })}
            />
          ) : null}
          <Button
            size="xs"
            type="submit"
            variant="outline"
            disabled={!name || !(postgres ? typed.key : typed.address)}
          >
            {say("access.connect")}
          </Button>
          {kind === "database" ? null : (
            <label htmlFor={writes} className="flex basis-full items-center gap-2">
              <Checkbox
                id={writes}
                checked={typed.writes}
                onCheckedChange={(on) => type({ writes: on === true })}
              />
              {say("access.writes")}
            </label>
          )}
        </form>
      ) : null}
    </>
  );
}

/** Where a source is, for those who are told. */
const whereOf = ({ to }: NamedSource) =>
  to?.kind === "folder" ? to.uri : (to?.url ?? (to?.kind === "database" ? to.protocol : ""));
