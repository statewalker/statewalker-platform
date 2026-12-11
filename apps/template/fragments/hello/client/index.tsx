// The client half of the hello fragment: the hello view and the handler of its `greet` command,
// which asks the server half to count the greeting. React, the shadcn primitives and the client
// API come from the shell's import map, never bundled here.
import { commands, l10n, servers, translator } from "@statewalker/client.core";
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Input,
} from "@statewalker/ui.view.shadcn";
import { type FormEvent, useEffect, useState, useSyncExternalStore } from "react";

const HELLO = "org.statewalker.hello";
const GREET = `${HELLO}/greet`;
/** This fragment's texts in the interface language (its bundles in fragment.client.jsonc). */
const t = translator(HELLO);
/** The server half (`/fragments/org.statewalker.hello/…`), where the launch configuration runs it. */
const server = servers.of(HELLO);

/** The last greeting and the count, shared by the view and the command. */
let state: { readonly message?: string; readonly count: number } = { count: 0 };
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
function set(next: typeof state) {
  state = next;
  for (const listener of [...listeners]) listener();
}

/** A server half's answer, or an error naming its status. */
async function call(path: string, init?: RequestInit): Promise<unknown> {
  const res = await server.fetch(path, init);
  const body = await res.text();
  if (!res.ok) throw new Error(`hello server half: ${res.status} ${body || res.statusText}`.trim());
  return body ? JSON.parse(body) : undefined;
}

/** How many greetings this page sent: a count read before the last of them is stale. */
let greetings = 0;

/**
 * The count the server half keeps, read once the view opens. An answer that arrives after a
 * greeting was sent is older than that greeting's own count, so it is dropped.
 */
async function load(): Promise<void> {
  if (!server.available()) return;
  const sent = greetings;
  const answer = (await call("greetings")) as { count: number };
  if (greetings === sent) set({ ...state, count: answer.count });
}

/**
 * The `greet` command: the server half counts the greeting and answers the message; without one
 * (launch configuration `none`), this page counts. No name greets the world: the menu's entry runs
 * it without input.
 */
export async function greet({ name = "World" }: { name?: string } = {}): Promise<{
  message: string;
  count: number;
}> {
  greetings += 1;
  const answer = server.available()
    ? ((await call("greetings", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name }),
      })) as { message: string; count: number })
    : { message: `Hello, ${name}!`, count: state.count + 1 };
  set(answer);
  return answer;
}

/** Re-render when the interface language (or a bundle) changes. */
function useLanguage(): string {
  const [locale, setLocale] = useState(() => l10n.locale());
  useEffect(() => l10n.observe((s) => setLocale(s.locale)), []);
  return locale;
}

/** The hello view: a name, a button running `greet` on the command bus, and the answer. */
export function HelloView() {
  const { message, count } = useSyncExternalStore(subscribe, () => state);
  const locale = useLanguage();
  const [name, setName] = useState("");
  const [error, setError] = useState<string>();
  useEffect(() => {
    load().catch((failure: unknown) => setError(String(failure)));
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    try {
      await commands.call(GREET, { name: name.trim() });
      setError(undefined);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  }

  return (
    <Card data-testid="hello-view" className="m-4" lang={locale}>
      <CardHeader>
        <CardTitle>{t("view.title", {}, "Hello")}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <form onSubmit={submit} className="flex flex-wrap gap-2">
          <Input
            className="min-w-0 flex-1"
            aria-label={t("view.field", {}, "Name")}
            placeholder={t("view.placeholder", {}, "Who should be greeted?")}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <Button type="submit" disabled={name.trim() === ""}>
            {t("view.greet", {}, "Greet")}
          </Button>
        </form>
        {message && (
          <p data-testid="hello-message" className="m-0 text-lg font-medium">
            {message}
          </p>
        )}
        <p data-testid="hello-count" className="m-0 text-sm text-muted-foreground">
          {server.available()
            ? t("view.count", { count }, "Greetings counted by the server half: {count}")
            : t("view.local", {}, "No server half in this launch configuration.")}
        </p>
        {error && (
          <p role="alert" className="m-0 text-sm text-destructive">
            {error}
          </p>
        )}
      </CardContent>
    </Card>
  );
}
