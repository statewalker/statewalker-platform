// The Storages settings category's view (system.settings' `settings-categories`, reference
// `S3ConnectionsView`): the S3 connections with their state, and a form to add or edit one. It
// writes the settings (the list) and the vault (each connection's secret) through the category's
// `secrets` prop, the fragment's own write-only scope (else the host's). A secret key is never
// shown back: editing leaves the field empty, "leave empty to keep".
import type { SettingsCategoryProps } from "@statewalker/system.settings/client";
import { Button, Card, CardContent, Input, Label } from "@statewalker/ui.view.shadcn";
import { type FormEvent, useEffect, useState } from "react";
import {
  addConnection,
  ConnectionError,
  type ConnectionInput,
  removeConnection,
  type S3ConnectionSettings,
  updateConnection,
} from "./connections.js";
import type { S3SecretScope } from "./host.js";
import { t, useLanguage } from "./i18n.js";
import { onFormRequest } from "./requests.js";
import { connectionStatus, s3Server } from "./server.js";
import { type ConnectionState, s3State } from "./state.js";

type Draft = Required<Omit<ConnectionInput, "id" | "pathStyle">> & {
  pathStyle: boolean;
  id?: string;
};

const EMPTY: Draft = {
  title: "",
  endpoint: "",
  region: "us-east-1",
  bucket: "",
  prefix: "",
  pathStyle: true,
  accessKeyId: "",
  secretAccessKey: "",
};

function draftOf(connection: S3ConnectionSettings): Draft {
  return {
    id: connection.id,
    title: connection.title,
    endpoint: connection.endpoint,
    region: connection.region,
    bucket: connection.bucket,
    prefix: connection.prefix ?? "",
    pathStyle: connection.pathStyle,
    accessKeyId: connection.accessKeyId,
    secretAccessKey: "",
  };
}

function useConnectionStates(): readonly ConnectionState[] {
  const state = s3State();
  const [states, setStates] = useState(() => state.current());
  useEffect(() => {
    const stop = state.observe(() => setStates(state.current()));
    setStates(state.current());
    void state.refresh();
    return stop;
  }, [state]);
  return states;
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** The view; `secrets` is the category's scope (system.settings gives it). */
export function S3ConnectionsView(props: Partial<SettingsCategoryProps>) {
  useLanguage();
  const secrets = props.secrets as S3SecretScope | undefined;
  const states = useConnectionStates();
  const [form, setForm] = useState<{ mode: "add" | "edit"; draft: Draft } | undefined>();
  const [error, setError] = useState<{ text: string; field?: string } | undefined>();
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<string | undefined>();
  const [tests, setTests] = useState<Record<string, { ok: boolean; text: string } | "running">>({});

  useEffect(
    () =>
      onFormRequest((request) => {
        setError(undefined);
        const existing = s3State()
          .current()
          .find((s) => s.connection.id === request.id)?.connection;
        setForm(
          request.mode === "edit" && existing
            ? { mode: "edit", draft: draftOf(existing) }
            : { mode: "add", draft: { ...EMPTY } },
        );
      }),
    [],
  );

  const field = <K extends keyof Draft>(key: K, value: Draft[K]) =>
    setForm((current) => current && { ...current, draft: { ...current.draft, [key]: value } });

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (!form) return;
    setBusy(true);
    setError(undefined);
    try {
      if (form.mode === "add") await addConnection(form.draft, secrets);
      else await updateConnection({ ...form.draft, id: form.draft.id ?? "" }, secrets);
      setForm(undefined);
      await s3State().refresh();
    } catch (failure) {
      setError({
        text: message(failure),
        ...(failure instanceof ConnectionError && failure.field ? { field: failure.field } : {}),
      });
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    setBusy(true);
    setError(undefined);
    try {
      await removeConnection(id, secrets);
      setRemoving(undefined);
      await s3State().refresh();
    } catch (failure) {
      setError({ text: message(failure) });
    } finally {
      setBusy(false);
    }
  };

  const test = async (id: string) => {
    setTests((all) => ({ ...all, [id]: "running" }));
    const states = await s3State().refresh();
    const state = states.find((s) => s.connection.id === id);
    let result = { ok: state?.status === "ready", text: state?.reason ?? "" };
    const server = s3Server();
    if (!result.ok && state?.keyStored && server) {
      const answer = await connectionStatus(server, id).catch((e: unknown) => ({
        ok: false,
        error: message(e),
      }));
      if (answer.ok) result = { ok: true, text: "" };
    }
    setTests((all) => ({
      ...all,
      [id]: result.ok
        ? { ok: true, text: t("view.test-ok", {}, "Connected: the bucket answers.") }
        : { ok: false, text: result.text },
    }));
  };

  const input = (
    key: "title" | "endpoint" | "region" | "bucket" | "prefix" | "accessKeyId" | "secretAccessKey",
    label: string,
    extra: { placeholder?: string; type?: string; hint?: string } = {},
  ) => (
    <div className="grid content-start gap-1">
      <Label htmlFor={`s3-field-${key}`} className="text-xs">
        {label}
      </Label>
      <Input
        id={`s3-field-${key}`}
        data-testid={`s3-field-${key}`}
        type={extra.type ?? "text"}
        autoComplete={key === "secretAccessKey" ? "new-password" : "off"}
        value={form?.draft[key] ?? ""}
        placeholder={extra.placeholder}
        aria-invalid={error?.field === key}
        onChange={(event) => field(key, event.target.value)}
        className="h-8 text-sm"
      />
      {extra.hint ? <p className="text-muted-foreground text-xs">{extra.hint}</p> : null}
    </div>
  );

  return (
    <div className="s3-connections grid gap-3" data-testid="s3-connections">
      <div className="flex items-center justify-between gap-2">
        <p className="text-muted-foreground text-sm">
          {t(
            "view.intro",
            {},
            "Buckets of S3 and S3-compatible stores, mounted in the Explorer. Their keys stay in the vault.",
          )}
        </p>
        <Button
          size="sm"
          data-testid="s3-add"
          disabled={busy}
          onClick={() => {
            setError(undefined);
            setForm({ mode: "add", draft: { ...EMPTY } });
          }}
        >
          {t("view.add", {}, "Add Storage")}
        </Button>
      </div>

      {states.length === 0 && !form ? (
        <p className="text-muted-foreground text-sm italic" data-testid="s3-empty">
          {t("view.empty", {}, "No S3 storage yet.")}
        </p>
      ) : null}

      <ul className="grid list-none gap-2 p-0">
        {states.map(({ connection, status, reason }) => {
          const result = tests[connection.id];
          return (
            <li
              key={connection.id}
              data-testid="s3-connection"
              data-id={connection.id}
              data-status={status}
              className="border-border rounded-md border px-3 py-2"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span
                  aria-hidden
                  className={`inline-block size-2 rounded-full ${
                    status === "ready"
                      ? "bg-emerald-500"
                      : status === "checking"
                        ? "bg-amber-400"
                        : "bg-muted-foreground/50"
                  }`}
                />
                <span className="font-medium text-sm">{connection.title}</span>
                <span className="text-muted-foreground truncate text-xs">
                  {connection.bucket}
                  {connection.prefix ? `/${connection.prefix}` : ""} · {connection.endpoint}
                </span>
                <span className="text-xs" data-testid="s3-status">
                  {status === "ready"
                    ? t("view.status.ready", {}, "Mounted")
                    : status === "checking"
                      ? t("view.status.checking", {}, "Checking…")
                      : t("view.status.unavailable", {}, "Unavailable")}
                </span>
                <div className="ml-auto flex gap-1">
                  <Button
                    size="sm"
                    variant="outline"
                    data-testid="s3-test"
                    disabled={busy || result === "running"}
                    onClick={() => void test(connection.id)}
                  >
                    {t("view.test", {}, "Test Connection")}
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    data-testid="s3-edit"
                    disabled={busy}
                    onClick={() => {
                      setError(undefined);
                      setForm({ mode: "edit", draft: draftOf(connection) });
                    }}
                  >
                    {t("view.edit", {}, "Edit")}
                  </Button>
                  {removing === connection.id ? (
                    <>
                      <Button
                        size="sm"
                        variant="destructive"
                        data-testid="s3-remove-confirm"
                        disabled={busy}
                        onClick={() => void remove(connection.id)}
                      >
                        {t("view.remove-confirm", {}, "Remove")}
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => setRemoving(undefined)}>
                        {t("view.cancel", {}, "Cancel")}
                      </Button>
                    </>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      data-testid="s3-remove"
                      disabled={busy}
                      onClick={() => setRemoving(connection.id)}
                    >
                      {t("view.remove", {}, "Remove…")}
                    </Button>
                  )}
                </div>
              </div>
              {status !== "ready" && reason ? (
                <p className="text-muted-foreground mt-1 text-xs" data-testid="s3-reason">
                  {reason}
                </p>
              ) : null}
              {removing === connection.id ? (
                <p className="mt-1 text-xs">
                  {t(
                    "view.remove-question",
                    { title: connection.title },
                    "Remove “{title}” and its key from the vault? The bucket is left as it is.",
                  )}
                </p>
              ) : null}
              {result && result !== "running" ? (
                <p
                  className={`mt-1 text-xs ${result.ok ? "text-emerald-600" : "text-destructive"}`}
                  data-testid="s3-test-result"
                  data-ok={result.ok}
                >
                  {result.text}
                </p>
              ) : null}
            </li>
          );
        })}
      </ul>

      {form ? (
        <Card data-testid="s3-form" className="py-3">
          <CardContent className="px-4">
            <form className="grid gap-3" onSubmit={(event) => void save(event)}>
              <h3 className="font-medium text-sm">
                {form.mode === "add"
                  ? t("view.form.add", {}, "Add S3 Storage")
                  : t("view.form.edit", { title: form.draft.title }, "Edit “{title}”")}
              </h3>
              <div className="grid gap-3 sm:grid-cols-2">
                {input("title", t("view.field.title", {}, "Name"), {
                  placeholder: t("view.field.title.placeholder", {}, "Team bucket"),
                })}
                {input("endpoint", t("view.field.endpoint", {}, "Endpoint"), {
                  placeholder: "https://s3.us-east-1.amazonaws.com",
                })}
                {input("region", t("view.field.region", {}, "Region"))}
                {input("bucket", t("view.field.bucket", {}, "Bucket"))}
                {input("prefix", t("view.field.prefix", {}, "Folder in the bucket (optional)"), {
                  placeholder: "projects/2026",
                })}
                <div className="flex items-center gap-2 self-end pb-1">
                  <input
                    id="s3-field-pathStyle"
                    data-testid="s3-field-pathStyle"
                    type="checkbox"
                    checked={form.draft.pathStyle}
                    onChange={(event) => field("pathStyle", event.target.checked)}
                  />
                  <Label htmlFor="s3-field-pathStyle" className="text-xs">
                    {t("view.field.pathStyle", {}, "Path-style addresses (MinIO, RustFS)")}
                  </Label>
                </div>
                {input("accessKeyId", t("view.field.accessKeyId", {}, "Access key ID"))}
                {input(
                  "secretAccessKey",
                  t("view.field.secretAccessKey", {}, "Secret access key"),
                  {
                    type: "password",
                    ...(form.mode === "edit"
                      ? {
                          placeholder: t("view.field.secret.keep", {}, "Leave empty to keep"),
                          hint: t(
                            "view.field.secret.hint",
                            {},
                            "Kept in the vault, never shown again. Enter it again to change the endpoint, bucket, prefix or access key.",
                          ),
                        }
                      : {
                          hint: t(
                            "view.field.secret.new",
                            {},
                            "Kept in the vault, never shown again.",
                          ),
                        }),
                  },
                )}
              </div>
              {error ? (
                <p className="text-destructive text-xs" data-testid="s3-error" role="alert">
                  {error.text}
                </p>
              ) : null}
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  data-testid="s3-cancel"
                  onClick={() => {
                    setForm(undefined);
                    setError(undefined);
                  }}
                >
                  {t("view.cancel", {}, "Cancel")}
                </Button>
                <Button type="submit" size="sm" data-testid="s3-save" disabled={busy}>
                  {t("view.save", {}, "Save")}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      ) : null}
      {error && !form ? (
        <p className="text-destructive text-xs" data-testid="s3-error" role="alert">
          {error.text}
        </p>
      ) : null}
    </div>
  );
}
