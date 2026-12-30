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
import type { OfferedCommand, Variable } from "../src/api.js";
import { TEXTS } from "../src/texts.js";
import { TITLE } from "./styles.js";

interface Model {
  labels?: Record<string, string>;
  projects?: { uri: string; name: string }[] | null;
  project?: string | null;
  variables?: Variable[] | null;
  /** The grant: the folder ("" for none) and the commands. */
  folder?: string | null;
  commands?: string[] | null;
  offered?: OfferedCommand[] | null;
  /** Whether this member may change the grant. */
  grants?: boolean | null;
  error?: string | null;
  stale?: number | null;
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
  const granted = { folder: m.folder ?? "", commands: m.commands ?? [] };
  const [typed, setTyped] = useState({ name: "", value: "", secret: false });
  const [edited, setEdited] = useState<{ of: string; folder: string; commands: string[] }>();
  const grant = edited?.of === project ? edited : granted;
  const edit = (more: Partial<typeof granted>) => setEdited({ ...grant, ...more, of: project });
  const has = ({ id }: OfferedCommand) => Number(granted.commands.includes(id));
  const grantedFirst = (a: OfferedCommand, b: OfferedCommand) => has(b) - has(a);
  const secret = useId();
  const folder = useId();

  // something moved (the runtime marks the view stale): read it again, as this member
  useEffect(() => {
    if (m.stale) runOn(client, surfaceId, "show", {});
  }, [m.stale, client, surfaceId]);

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
