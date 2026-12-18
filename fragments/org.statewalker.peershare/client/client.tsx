// The PeerShare fragment's client half (statewalker/statewalker-platform#326; sandclaw's
// peershare.share-react and peershare.app): two components of webrun-views-react's tree, drawn with
// the shadcn kit. PeerShareSharer: the member's name, sharing on or off, the Services with their
// health, the Guests with Invite and Revoke, and the local proxy. PeerShareGuest: an Invite joined,
// then each shared Service in an isolated session origin of its own. The mesh runs here, in the
// page (client/page.ts); the runtime keeps only the Sharer's name and Services.

import type { ClientContext, ClientRenderer } from "@statewalker/core.kernel/client";
import { runOn, useModel } from "@statewalker/core.workbench.view-shadcn";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Checkbox,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Icon,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from "@statewalker/ui.view.shadcn";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { type ReactNode, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import {
  GUEST_VIEW_PREFIX,
  ID,
  PEERSHARE_GUEST,
  PEERSHARE_SHARER,
  type ServiceKind,
  SHARER_VIEW_PREFIX,
  type SharedService,
  ShowGuest,
} from "../src/api.js";
import { browserMesh } from "./mesh/browser.js";
import type { ServiceHealth } from "./mesh/types.js";
import {
  GuestPage,
  type MeshFactory,
  type MeshSettings,
  pendingInvite,
  SharerPage,
  takeInvite,
} from "./page.js";
import { loadProxySettings, proxySupported } from "./proxy.js";
import {
  listenForSockets,
  openServiceSession,
  type SessionFrame,
  sessionOrigins,
  sessionTemplate,
} from "./session.js";

type Labels = Record<string, string>;
/** A label, its `{name}` parameters filled in. */
const say = (labels: Labels, key: string, params: Record<string, string> = {}) =>
  (labels[key] ?? key).replace(/\{(\w+)\}/g, (_, p: string) => params[p] ?? "");

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);

/** The page Invites open by default: this page as anyone opens it, without the runtime it names
 * (a Guest's page opens the Guest's own) and without its fragment. */
export function invitePageOf(page: URL): string {
  const url = new URL(page.href);
  url.searchParams.delete("runtime");
  url.hash = "";
  return url.href;
}

/** A browser dials a plain `ws://` relay only from a page on the loopback (development). */
const makeMesh: MeshFactory = (user, settings) =>
  browserMesh({
    user,
    relayAddrs: settings.relayAddrs,
    invitePage: settings.invitePage || invitePageOf(new URL(location.href)),
    dev: LOOPBACK.has(location.hostname),
  });

/** One Sharer and one Guest per view id (per member) in this page, as long as the page lives. */
const sharers = new Map<string, SharerPage>();
const guests = new Map<string, GuestPage>();

const sharerOf = (id: string) => {
  let page = sharers.get(id);
  if (!page) {
    page = new SharerPage(id, makeMesh, window, loadProxySettings(window));
    sharers.set(id, page);
  }
  return page;
};

const guestOf = (id: string) => {
  let page = guests.get(id);
  if (!page) {
    const origins = sessionOrigins(new URL(location.href), sessionTemplate());
    page = new GuestPage(id, makeMesh, (_serviceId, handler) => {
      if (!origins) return Promise.reject(new Error("no-sessions"));
      return openServiceSession(origins, handler);
    });
    guests.set(id, page);
  }
  return page;
};

const meshOf = (model: Record<string, unknown>): MeshSettings => {
  const mesh = (model.mesh ?? {}) as Partial<MeshSettings>;
  return { relayAddrs: mesh.relayAddrs ?? [], invitePage: mesh.invitePage ?? "" };
};

function Status({ text }: { text: string }) {
  return text ? (
    <p role="alert" className="text-sm text-destructive">
      {text}
    </p>
  ) : null;
}

function Section({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-2 space-y-0">
        <div className="flex flex-col gap-1">
          <CardTitle className="text-base">{title}</CardTitle>
          {description ? <CardDescription>{description}</CardDescription> : null}
        </div>
        {action}
      </CardHeader>
      <CardContent className="flex flex-col gap-3">{children}</CardContent>
    </Card>
  );
}

/** A Service's health as a badge, and what to do about it. */
function Health({ health, labels }: { health?: ServiceHealth; labels: Labels }) {
  if (!health) return null;
  const variant =
    health.health === "ok"
      ? "secondary"
      : health.health === "down"
        ? "destructive"
        : ("outline" as const);
  return (
    <div className="flex flex-col gap-1">
      <Badge variant={variant} data-testid="service-health">
        {say(labels, `health.${health.health}`)}
      </Badge>
      {health.cause ? (
        <span className="text-xs text-muted-foreground">
          {say(labels, `cause.${health.cause}`)}
        </span>
      ) : null}
      {(health.warnings ?? []).map((w) => (
        <span key={w} className="text-xs text-muted-foreground">
          {say(labels, `warning.${w}`)}
        </span>
      ))}
    </div>
  );
}

interface Draft {
  id?: string;
  name: string;
  kind: ServiceKind;
  target: string;
  isDefault: boolean;
}

/** The Share a service / Edit form, in a dialog. */
function ServiceForm({
  draft,
  labels,
  onSave,
  onCancel,
}: {
  draft: Draft;
  labels: Labels;
  onSave(d: Draft): void;
  onCancel(): void;
}) {
  const [d, setD] = useState(draft);
  const ids = useId();
  return (
    <Dialog open onOpenChange={(open) => (open ? null : onCancel())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            {draft.id ? say(labels, "services.edit") : say(labels, "services.add")}
          </DialogTitle>
        </DialogHeader>
        <form
          className="flex flex-col gap-3"
          onSubmit={(e) => {
            e.preventDefault();
            onSave(d);
          }}
        >
          <Label htmlFor={`${ids}-name`}>{say(labels, "services.name")}</Label>
          <Input
            id={`${ids}-name`}
            value={d.name}
            onChange={(e) => setD({ ...d, name: e.target.value })}
          />
          <Label>{say(labels, "services.kind")}</Label>
          <Select
            value={d.kind}
            onValueChange={(kind) => setD({ ...d, kind: kind as ServiceKind })}
          >
            <SelectTrigger aria-label={say(labels, "services.kind")}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="bridged">{say(labels, "services.kind.bridged")}</SelectItem>
              <SelectItem value="direct">{say(labels, "services.kind.direct")}</SelectItem>
            </SelectContent>
          </Select>
          <Label htmlFor={`${ids}-target`}>{say(labels, "services.address")}</Label>
          <Input
            id={`${ids}-target`}
            value={d.target}
            placeholder={d.kind === "bridged" ? "http://localhost:5173" : "https://example.org"}
            onChange={(e) => setD({ ...d, target: e.target.value })}
          />
          <div className="flex items-center gap-2">
            <Checkbox
              id={`${ids}-default`}
              checked={d.isDefault}
              onCheckedChange={(v) => setD({ ...d, isDefault: v === true })}
            />
            <Label htmlFor={`${ids}-default`}>{say(labels, "services.default")}</Label>
          </div>
          <p className="text-xs text-muted-foreground">{say(labels, "services.default.hint")}</p>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onCancel}>
              {say(labels, "services.cancel")}
            </Button>
            <Button type="submit">{say(labels, "services.save")}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function ServiceRow({
  service,
  health,
  labels,
  run,
  onEdit,
  onProbe,
}: {
  service: SharedService;
  health?: ServiceHealth;
  labels: Labels;
  run(name: string, context?: object): void;
  onEdit(): void;
  onProbe(): void;
}) {
  const [confirm, setConfirm] = useState(false);
  const id = useId();
  return (
    // one layout for every row (#349): its details, then its actions below them at the left,
    // whether or not it has Make default
    <li className="flex flex-col gap-2 border-b py-2 last:border-b-0">
      <div className="flex min-w-0 flex-col gap-1">
        <span className="flex items-center gap-2 font-medium">
          {service.name}
          {service.isDefault ? (
            <Badge variant="outline">{say(labels, "services.default")}</Badge>
          ) : null}
        </span>
        <span className="truncate text-xs text-muted-foreground">{service.target}</span>
        <Health health={health} labels={labels} />
      </div>
      <div className="flex flex-wrap items-center gap-2" data-testid="service-actions">
        <Checkbox
          id={id}
          checked={service.enabled}
          onCheckedChange={(v) => run("toggle", { id: service.id, enabled: v === true })}
        />
        <Label htmlFor={id} className="text-sm">
          {say(labels, "services.shown")}
        </Label>
        {service.isDefault ? null : (
          <Button size="sm" variant="ghost" onClick={() => run("default", { id: service.id })}>
            {say(labels, "services.make-default")}
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={onProbe}>
          <Icon name="refresh-cw" plain />
          {say(labels, "services.test")}
        </Button>
        <Button
          size="icon"
          variant="ghost"
          aria-label={`${say(labels, "services.edit")} ${service.name}`}
          onClick={onEdit}
        >
          <Icon name="pencil" plain />
        </Button>
        <Button
          size="icon"
          variant="ghost"
          aria-label={`${say(labels, "services.remove")} ${service.name}`}
          onClick={() => setConfirm(true)}
        >
          <Icon name="trash-2" plain />
        </Button>
        <AlertDialog open={confirm} onOpenChange={setConfirm}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                {say(labels, "services.remove")} «{service.name}»
              </AlertDialogTitle>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{say(labels, "services.cancel")}</AlertDialogCancel>
              <AlertDialogAction onClick={() => run("remove", { id: service.id })}>
                {say(labels, "services.remove")}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </li>
  );
}

/** The Sharer: its name, sharing, the Services, the Guests and the local proxy. */
export function PeerShareSharer({ client, surfaceId }: ComponentProps) {
  const model = useModel(client, surfaceId);
  const labels = (model.labels ?? {}) as Labels;
  const services = (model.services ?? []) as SharedService[];
  const page = sharerOf(surfaceId);
  const state = useSyncExternalStore(page.subscribe, page.getSnapshot);
  const run = (name: string, context: object = {}) => runOn(client, surfaceId, name, context);
  const [name, setName] = useState(String(model.name ?? ""));
  const [form, setForm] = useState<Draft | undefined>();
  const [proxy, setProxy] = useState(state.proxy);
  const [copied, setCopied] = useState(false);
  const ids = useId();
  const settings = JSON.stringify(meshOf(model));

  useEffect(() => setName(String(model.name ?? "")), [model.name]);
  // What the runtime gives the page: redrawn only when it changes, not on the page's own changes.
  const given = JSON.stringify([services, model.name ?? "", settings]);
  useEffect(() => {
    page.update(services, String(model.name ?? ""), JSON.parse(settings));
    // Sharing starts when the view first opens, as PeerShare's page did; Stop is the Sharer's.
    if (page.ready && !started.has(surfaceId)) {
      started.add(surfaceId);
      void page.start();
    }
  }, [given]);

  const sharing = state.sharing.sharing;
  return (
    <div className="flex flex-col gap-4 p-2" data-testid="peershare-sharer">
      <Section
        title={say(labels, "sharer.title")}
        description={say(labels, "sharer.tab")}
        action={
          sharing ? (
            <Button variant="outline" onClick={() => void page.stop()}>
              {say(labels, "sharer.stop")}
            </Button>
          ) : (
            <Button disabled={!page.ready || state.starting} onClick={() => void page.start()}>
              {say(labels, "sharer.start")}
            </Button>
          )
        }
      >
        <Badge variant={sharing ? "secondary" : "outline"} data-testid="sharing-state">
          {state.starting
            ? say(labels, "sharer.starting")
            : sharing
              ? say(labels, "sharer.on")
              : say(labels, "sharer.off")}
        </Badge>
        {page.ready ? null : (
          <p className="text-sm text-muted-foreground">{say(labels, "sharer.no-relay")}</p>
        )}
        <form
          className="flex items-end gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            run("set-name", { name });
          }}
        >
          <div className="flex flex-1 flex-col gap-1">
            <Label htmlFor={`${ids}-name`}>{say(labels, "sharer.name")}</Label>
            <Input id={`${ids}-name`} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <Button type="submit" variant="outline">
            {say(labels, "sharer.save")}
          </Button>
        </form>
        <p className="text-xs text-muted-foreground">{say(labels, "sharer.name.hint")}</p>
        <Status text={state.error} />
        <Status text={String(model.status ?? "")} />
      </Section>

      <Section
        title={say(labels, "services.title")}
        action={
          <Button
            size="sm"
            onClick={() =>
              setForm({ name: "", kind: "bridged", target: "", isDefault: services.length === 0 })
            }
          >
            {say(labels, "services.add")}
          </Button>
        }
      >
        {services.length === 0 ? (
          <p className="text-sm text-muted-foreground">{say(labels, "services.empty")}</p>
        ) : (
          <ul className="flex flex-col">
            {services.map((s) => (
              <ServiceRow
                key={s.id}
                service={s}
                health={state.health[s.id]}
                labels={labels}
                run={run}
                onEdit={() => setForm({ ...s })}
                onProbe={() => void page.probe(s.id)}
              />
            ))}
          </ul>
        )}
      </Section>

      <Section
        title={say(labels, "guests.title")}
        description={say(labels, "guests.revoke.hint")}
        action={
          <Button size="sm" disabled={!sharing} onClick={() => void page.invite()}>
            <Icon name="link" plain />
            {say(labels, "guests.invite")}
          </Button>
        }
      >
        {state.invite ? (
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${ids}-invite`}>{say(labels, "guests.invite.link")}</Label>
            <div className="flex gap-2">
              <Input
                id={`${ids}-invite`}
                readOnly
                value={state.invite.url}
                data-testid="invite-link"
              />
              <Button
                variant="outline"
                onClick={() => {
                  void navigator.clipboard?.writeText(state.invite?.url ?? "");
                  setCopied(true);
                }}
              >
                <Icon name="copy" plain />
                {copied ? say(labels, "guests.copied") : say(labels, "guests.copy")}
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">{say(labels, "guests.invite.once")}</p>
          </div>
        ) : null}
        {state.guests.length === 0 ? (
          <p className="text-sm text-muted-foreground">{say(labels, "guests.empty")}</p>
        ) : (
          <ul className="flex flex-col" data-testid="guests">
            {state.guests.map((g) => (
              <li key={g.peerId} className="flex items-center justify-between gap-2 py-1">
                <span className="flex items-center gap-2 text-sm">
                  {say(labels, "guests.guest", { id: g.peerId.slice(-6) })}
                  <Badge variant={g.status === "online" ? "secondary" : "outline"}>
                    {say(labels, `guests.${g.status}`)}
                  </Badge>
                </span>
                {g.status === "online" || g.status === "away" ? (
                  <Button size="sm" variant="ghost" onClick={() => page.revoke(g.peerId)}>
                    {say(labels, "guests.revoke")}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Section>

      <Section title={say(labels, "proxy.title")} description={say(labels, "proxy.hint")}>
        {proxySupported(navigator.userAgent) ? null : (
          <p className="text-sm text-muted-foreground">{say(labels, "proxy.unsupported")}</p>
        )}
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            page.saveProxy(proxy);
          }}
        >
          <Label htmlFor={`${ids}-proxy`}>{say(labels, "proxy.address")}</Label>
          <Input
            id={`${ids}-proxy`}
            value={proxy.url}
            onChange={(e) => setProxy({ ...proxy, url: e.target.value })}
          />
          <Label htmlFor={`${ids}-key`}>{say(labels, "proxy.key")}</Label>
          <Input
            id={`${ids}-key`}
            type="password"
            value={proxy.key}
            onChange={(e) => setProxy({ ...proxy, key: e.target.value })}
          />
          <div className="flex items-center gap-2">
            <Button type="submit" variant="outline">
              {say(labels, "proxy.save")}
            </Button>
            <Button type="button" variant="ghost" onClick={() => void page.checkProxy()}>
              {say(labels, "proxy.check")}
            </Button>
            <Badge
              variant={state.proxyStatus === "ok" ? "secondary" : "outline"}
              data-testid="proxy-status"
            >
              {say(labels, `proxy.${state.proxyStatus}`)}
            </Badge>
          </div>
        </form>
        <p className="text-xs text-muted-foreground">{say(labels, "proxy.command")}</p>
        <code className="break-all rounded bg-muted px-2 py-1 text-xs">{proxyCommand()}</code>
      </Section>
      {form ? (
        <ServiceForm
          draft={form}
          labels={labels}
          onCancel={() => setForm(undefined)}
          onSave={(d) => {
            const { id, ...draft } = d;
            run(id ? "edit" : "add", id ? { id, ...draft } : draft);
            setForm(undefined);
          }}
        />
      ) : null}
    </div>
  );
}

/** PeerShare's published launcher of the local proxy (httpeers-share's Bridge as a command), told
 * to let this page in: by default it admits only PeerShare's own page and the loopback. */
const proxyCommand = () => {
  const command = "curl -fsSL https://peershare.httpeers.net/proxy/peershare-proxy.sh | sh";
  return LOOPBACK.has(location.hostname) ? command : `${command} -s -- --origin ${location.origin}`;
};

/** Views whose sharing this page started once: a Stop stays a Stop when the view redraws. */
const started = new Set<string>();

/** One shared Service, in its session origin's frame. */
function ServiceFrame({ url, title }: { url?: string; title: string }) {
  return url ? (
    <iframe
      src={url}
      title={title}
      className="h-[70vh] w-full rounded-md border"
      data-testid="service-frame"
    />
  ) : null;
}

/** The Guest: an Invite joined, then each shared Service in a session origin of its own. */
export function PeerShareGuest({ client, surfaceId }: ComponentProps) {
  const model = useModel(client, surfaceId);
  const labels = (model.labels ?? {}) as Labels;
  const page = guestOf(surfaceId);
  const state = useSyncExternalStore(page.subscribe, page.getSnapshot);
  const [link, setLink] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [tab, setTab] = useState<string | undefined>();
  const frames = useRef<HTMLDivElement>(null);
  const settings = JSON.stringify(meshOf(model));

  useEffect(() => {
    if (!model.labels) return;
    page.update(JSON.parse(settings));
    const invite = pendingInvite();
    if (invite) void page.join(invite);
    else if (!entered.has(surfaceId)) void page.resume();
    entered.add(surfaceId);
  }, [settings, model.labels]);

  const services = state.services.filter((s) => !s.paused);
  const shown = tab ?? services.find((s) => s.isDefault)?.id ?? services[0]?.id;
  useEffect(() => {
    if (shown && state.guest.stage === "joined") page.open(shown);
  }, [shown, state.guest.stage]);

  // Live connections: the shim in each session frame asks for sockets here.
  useEffect(() => {
    const byWindow = () => {
      const map = new Map<MessageEventSource, SessionFrame>();
      for (const iframe of frames.current?.querySelectorAll("iframe") ?? []) {
        const serviceId = Object.keys(state.sessions).find(
          (id) => new URL(state.sessions[id] as string).origin === new URL(iframe.src).origin,
        );
        if (serviceId && iframe.contentWindow)
          map.set(iframe.contentWindow, { serviceId, origin: new URL(iframe.src).origin });
      }
      return map;
    };
    return listenForSockets(byWindow, (id, path, protocols) => page.socket(id, path, protocols));
  }, [state.sessions]);

  const { guest } = state;
  const who = guest.sharerName || say(labels, "guest.someone");
  const error = state.error === "no-sessions" ? say(labels, "guest.no-sessions") : state.error;
  return (
    <div className="flex flex-col gap-4 p-2" data-testid="peershare-guest">
      {guest.stage === "joined" || guest.stage === "machine-offline" ? (
        <Section
          title={say(labels, "guest.joined", { name: who })}
          description={
            guest.stage === "machine-offline"
              ? say(labels, "guest.machine-offline", { name: who })
              : undefined
          }
          action={
            <Button variant="outline" size="sm" onClick={() => setConfirm(true)}>
              {say(labels, "guest.close")}
            </Button>
          }
        >
          {services.length === 0 ? (
            <p className="text-sm text-muted-foreground">{say(labels, "guest.empty")}</p>
          ) : (
            <Tabs value={shown} onValueChange={setTab}>
              <TabsList>
                {services.map((s) => (
                  <TabsTrigger key={s.id} value={s.id}>
                    {s.name}
                  </TabsTrigger>
                ))}
              </TabsList>
              <div ref={frames}>
                {services.map((s) => (
                  <TabsContent key={s.id} value={s.id} forceMount hidden={s.id !== shown}>
                    {state.sessions[s.id] ? (
                      <ServiceFrame url={state.sessions[s.id]} title={s.name} />
                    ) : (
                      <p className="text-sm text-muted-foreground">
                        {say(labels, "guest.opening")}
                      </p>
                    )}
                  </TabsContent>
                ))}
              </div>
            </Tabs>
          )}
          <AlertDialog open={confirm} onOpenChange={setConfirm}>
            <AlertDialogContent>
              <AlertDialogHeader>
                <AlertDialogTitle>{say(labels, "guest.close.confirm")}</AlertDialogTitle>
                <AlertDialogDescription>{say(labels, "guest.close.hint")}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>{say(labels, "guest.close.keep")}</AlertDialogCancel>
                <AlertDialogAction onClick={() => void page.close()}>
                  {say(labels, "guest.close")}
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </Section>
      ) : (
        <Section title={say(labels, "guest.title")} description={say(labels, "guest.no-link")}>
          {guest.stage === "no-link" ? null : (
            <p role="status" className="text-sm" data-testid="guest-stage">
              {say(labels, `guest.${guest.stage}`, { name: who })}
            </p>
          )}
          {guest.connecting ? (
            <p role="status" className="text-sm text-muted-foreground">
              {say(labels, `guest.connecting.${guest.connecting}`)}
            </p>
          ) : null}
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (link.trim()) void page.join(link.trim());
            }}
          >
            <div className="flex flex-1 flex-col gap-1">
              <Label htmlFor={`${surfaceId}-link`}>{say(labels, "guest.link")}</Label>
              <Input
                id={`${surfaceId}-link`}
                value={link}
                onChange={(e) => setLink(e.target.value)}
              />
            </div>
            <Button type="submit" disabled={state.busy}>
              {state.busy ? say(labels, "guest.joining") : say(labels, "guest.join")}
            </Button>
          </form>
        </Section>
      )}
      <Status text={error} />
    </div>
  );
}

/** Guest views that resumed once in this page. */
const entered = new Set<string>();

export function activate(renderer: ClientRenderer): void {
  renderer.component?.(PEERSHARE_SHARER, PeerShareSharer);
  renderer.component?.(PEERSHARE_GUEST, PeerShareGuest);
  renderer.surface?.({
    match: (id) => id.startsWith(SHARER_VIEW_PREFIX),
    title: (_id, model) => String((model as { title?: string } | undefined)?.title ?? "PeerShare"),
    icon: "globe",
    zone: "main",
  });
  renderer.surface?.({
    match: (id) => id.startsWith(GUEST_VIEW_PREFIX),
    title: (_id, model) =>
      String((model as { title?: string } | undefined)?.title ?? "PeerShare Invite"),
    icon: "link",
    zone: "main",
  });
}

/** A page opened on an Invite (`#join=…`) opens the Guest view, which joins it. */
export async function start(context: ClientContext): Promise<void> {
  if (takeInvite(window)) await context.run(ShowGuest.id, {});
}

export { ID };
