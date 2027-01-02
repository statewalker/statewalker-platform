// PROTOTYPE: the settings dialog, the page's drawing of the workbench's `settings` view object
// (@statewalker/system.workbench views.ts): a modal with the settings every fragment registered, by group.
//
//   - the left: a search over every group (title, description, key), then the groups as a list,
//     each with its icon, in two parts: the options everyone sets, and the features fragments add;
//     the "settings" menu's items (a fragment's own page: the S3 storages) end it;
//   - the right: one group at a time, or what the search found, group by group; and the scope:
//     User (the profile, every runtime of the user's) or Workspace (this runtime);
//   - each setting: its title and description, its control at the end of the row; a reset button
//     when the scope sets it, and a note when the other scope sets it too;
//   - a group that names a view object (Files › Mounts) shows that object's surface.
//
// Below 768 px wide the list and a group are two screens, with a button back.
//
// Search, scope and the group shown are this page's own: only what is set goes to the object.
// Escape or the close button runs the object's `close`, which closes it for every connection.
//
// Source: the scopes and the reset are after Theia's preferences view, the pages after
// Obsidian's settings, in shadcn/ui on Tailwind. No folder scope and no JSON editing.

import {
  Button,
  cn,
  Dialog,
  DialogContent,
  DialogTitle,
  Icon,
  Input,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Tabs,
  TabsList,
  TabsTrigger,
} from "@statewalker/core.ui.view-shadcn";
import { THEME_SETTING } from "@statewalker/system.workbench/api";
import { type ComponentProps, SurfaceCtx, ViewsSurface } from "@statewalker/webrun-views-react";
import { useContext, useEffect, useState } from "react";
import { useLevel } from "./member.js";
import { cameHere } from "./place-settings.js";
import { PAGE, runOn, useLook, useModel, useT } from "./workbench.js";

// biome-ignore lint/suspicious/noExplicitAny: a view object's data model is any JSON
type Json = any;
type Scope = "user" | "workspace";
const str = (v: unknown) => (v === undefined || v === null ? "" : String(v));
const SCOPES: { id: Scope; label: string }[] = [
  { id: "user", label: "For me" },
  { id: "workspace", label: "For everyone here" },
];
const scopeLabel = (t: ReturnType<typeof useT>, scope: Scope) =>
  t(`settings.scope.${scope}`, SCOPES.find((s) => s.id === scope)?.label ?? scope);

/** What a scope's tab shows: its own value, else the one it inherits. */
const valueIn = (s: Json, scope: Scope) =>
  (scope === "workspace" ? (s.workspace ?? s.user) : s.user) ?? s.default;

const matches = (s: Json, q: string) =>
  !q ||
  [s.title, s.description, s.key, ...(s.keywords ?? [])].some((t) =>
    str(t).toLowerCase().includes(q),
  );

/** The parts of the list, in its order. */
const SECTIONS = [
  { id: "options", label: "Options" },
  { id: "features", label: "Features" },
] as const;

const sectionOf = (g: Json): string => g.section ?? "features";

/** The group shown last, shown again when the settings open again on this page. */
let last: string | undefined;

export function SettingsDialog(p: ComponentProps) {
  const { on, groups } = useModel(p.client, p.surfaceId);
  // an application that just moved to this page was asked to from this dialog, which came along
  const [came] = useState(cameHere);
  const over = came && !!groups && !on;
  useEffect(() => {
    if (over) runOn(p.client, p.surfaceId, "leave", {});
  }, [over, p.client, p.surfaceId]);
  if (over) return null;
  // opened on another page, by this member or another
  return groups && (!on || on.includes(PAGE)) ? <OpenSettings {...p} /> : null;
}

function OpenSettings({ client, surfaceId }: ComponentProps) {
  const model = useModel(client, surfaceId);
  const mirror = useContext(SurfaceCtx)?.mirror;
  const t = useT();
  const [query, setQuery] = useState("");
  const [chosenScope, setScope] = useState<Scope>();
  const [chosen, setChosen] = useState(last);
  // on a narrow page: the group is on show, not the list
  const [opened, setOpened] = useState(false);
  // the group a command asked for, once, on the page it asked on
  const at = model.at as { group: string; n: number; page?: string } | null | undefined;
  const asks = at && (!at.page || at.page === PAGE) ? at : undefined;
  useEffect(() => {
    if (!asks?.group) return;
    last = asks.group;
    setChosen(asks.group);
    setQuery("");
    setOpened(true);
  }, [asks?.n, asks?.group]);
  const close = () => runOn(client, surfaceId, "leave", { page: PAGE });

  const all: Json[] = model.groups ?? [];
  const { look, chosen: mine } = useLook(client);
  // how the page looks to them is each member's own, where "user" is the owner's
  const settings: Json[] = (model.settings ?? []).map((s: Json) =>
    s.key === THEME_SETTING && look.theme !== undefined
      ? { ...s, user: mine.theme ?? null, default: look.theme }
      : s,
  );
  // a group is a page when it has something to show: a parent of others alone is not
  const groups = all.filter((g) => g.view || settings.some((s) => s.group === g.id));
  const groupOf = (id: string) => all.find((g) => g.id === id) ?? { id, title: id };
  // one nobody declares is only the start of an id (org.statewalker)
  const isNamed = (g: Json) => !!g.source || !!g.icon || !!g.section || groups.includes(g);
  const path = (g: Json): string =>
    g.parent && isNamed(groupOf(g.parent))
      ? `${path(groupOf(g.parent))} › ${g.title}`
      : str(g.title);
  // a group with no icon has its parent's
  const iconOf = (g: Json): string => g.icon ?? (g.parent ? iconOf(groupOf(g.parent)) : "settings");
  // The list is flat: a group names its parent when its own title and icon do not tell it apart
  // (what agents may do with Git, beside Git's own settings).
  const parentOf = (g: Json): string | undefined =>
    g.parent &&
    isNamed(groupOf(g.parent)) &&
    (!g.icon || groups.some((o) => o.id !== g.id && o.title === g.title))
      ? path(groupOf(g.parent))
      : undefined;
  const q = query.trim().toLowerCase();
  const found = settings.filter((s) => matches(s, q));
  // a group showing a view (the mounts) is found by its title
  const hits = groups.filter((g) => found.some((s) => s.group === g.id) || matches(g, q));
  // the pages of their own, which the search finds too
  const pages: Json[] = model.pages ?? [];
  const pageHits = q ? pages.filter((p) => matches(p, q)) : [];
  // a group with no icon of its own is a part of its parent's page, not an entry of the list (what
  // agents may do with each fragment, under Agent policy)
  const pageOf = (g: Json): Json => {
    const parent = g.icon ? undefined : all.find((o) => o.id === g.parent);
    return parent && isNamed(parent) ? pageOf(parent) : g;
  };
  const roots = new Set(groups.map(pageOf));
  const listed = all.filter((g) => roots.has(g));
  const asked = all.find((g) => g.id === chosen);
  // the first one in the list as it is shown
  const inOrder = SECTIONS.flatMap(({ id }) => listed.filter((g) => sectionOf(g) === id));
  const current = asked
    ? pageOf(asked)
    : (listed.find((g) => g.id === "appearance") ?? inOrder[0] ?? listed[0]);
  // the options (how it looks, what is told) are a person's own, a feature's settings everyone's
  const scope: Scope =
    chosenScope ?? (!q && current && sectionOf(current) === "options" ? "user" : "workspace");
  const shown = q ? hits : groups.filter((g) => pageOf(g) === current);

  const show = (id: string) => {
    last = id;
    setChosen(id);
    setQuery("");
    setOpened(true);
  };
  // a setting read from the user's own alone is set there, whichever part is shown
  const scopeOf = (s: Json): Scope => (s.scope === "user" ? "user" : scope);
  const set = (s: Json, value: unknown) =>
    runOn(client, surfaceId, "set", { key: s.key, value, scope: scopeOf(s) });
  const onPage = q ? found : settings.filter((s) => shown.some((g) => g.id === s.group));
  const level = useLevel(client);
  /** Whether what is shown differs between the user and the workspace. */
  const scoped = onPage.some((s) => s.scope !== "user");

  const openPage = (page: Json) => {
    runOn(client, surfaceId, "run", { command: page.command });
    close();
  };

  const entry =
    "flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-start text-sm outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-11";
  const icon = "size-4 text-muted-foreground";

  // shadcn's Dialog: Escape and a click outside close it (Radix's dismissable layer, which a
  // dialog above it, the vault's, takes first), its close button, focus kept inside
  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent
        aria-describedby={undefined}
        className="flex h-[min(44rem,90dvh)] w-full max-w-5xl gap-0 overflow-hidden p-0 max-md:flex-col sm:max-w-5xl"
      >
        <div
          className={cn(
            "sw-bar flex w-60 shrink-0 flex-col gap-3 p-3 max-md:w-full",
            q ? "max-md:pb-0" : opened ? "max-md:hidden" : "max-md:min-h-0 max-md:flex-1",
          )}
        >
          <DialogTitle className="px-2 pt-1 text-base font-semibold md:sr-only">
            {t("settings.title", "Settings")}
          </DialogTitle>
          <div className="relative">
            <Icon
              name="search"
              className="pointer-events-none absolute top-1/2 inset-s-2.5 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              autoFocus
              aria-label={t("settings.search", "Search settings")}
              placeholder={t("settings.search", "Search settings")}
              className="ps-8"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== "Enter" || !q) return;
                if (hits[0]) show(hits[0].id);
                else if (pageHits[0]) openPage(pageHits[0]);
              }}
            />
          </div>
          <nav
            aria-label={t("settings.groups", "Settings groups")}
            className={cn("flex min-h-0 flex-1 flex-col gap-4 overflow-auto", q && "max-md:hidden")}
          >
            {SECTIONS.map((section) => {
              const own = listed.filter((g) => sectionOf(g) === section.id);
              const ending = section.id === "features" ? pages : [];
              if (!own.length && !ending.length) return null;
              const title = `settings-${section.id}`;
              return (
                <section key={section.id} aria-labelledby={title}>
                  <h2 id={title} className="px-2 pb-1 text-xs font-medium text-muted-foreground">
                    {t(`settings.${section.id}`, section.label)}
                  </h2>
                  {own.map((g) => {
                    const active = !q && g.id === current?.id;
                    return (
                      <button
                        key={g.id}
                        type="button"
                        aria-current={active ? "page" : undefined}
                        className={cn(entry, active && "bg-accent font-medium")}
                        onClick={() => show(g.id)}
                      >
                        <Icon plain name={iconOf(g)} className={icon} />
                        <span className="truncate">
                          {g.title}
                          {parentOf(g) ? (
                            <span className="text-muted-foreground"> · {parentOf(g)}</span>
                          ) : null}
                        </span>
                      </button>
                    );
                  })}
                  {ending.map((page) => (
                    <button
                      key={page.command}
                      type="button"
                      className={entry}
                      onClick={() => openPage(page)}
                    >
                      <Icon plain name={page.icon ?? "app-window"} className={icon} />
                      <span className="truncate">{page.title}</span>
                    </button>
                  ))}
                </section>
              );
            })}
          </nav>
        </div>
        <div
          className={cn("flex min-h-0 min-w-0 flex-1 flex-col", !opened && !q && "max-md:hidden")}
        >
          <div className="flex items-center gap-2 py-2.5 ps-6 pe-12 max-md:flex-wrap max-md:ps-2">
            <Button
              variant="ghost"
              size="icon"
              className={cn("md:hidden", q && "hidden")}
              aria-label={t("settings.all", "All settings")}
              onClick={() => {
                setOpened(false);
                setQuery("");
              }}
            >
              <Icon name="chevron-right" className="-scale-x-100 rtl:scale-x-100" />
            </Button>
            {q ? (
              <p className="flex-1 text-sm text-muted-foreground max-md:ps-2" aria-live="polite">
                {t("settings.found", "{count} found", { count: found.length + pageHits.length })}
              </p>
            ) : (
              <h3 className="flex-1 truncate text-lg font-semibold max-md:basis-3/5">
                {current ? path(current) : null}
              </h3>
            )}
            {onPage.length && !scoped ? (
              <p className="text-sm text-muted-foreground max-md:order-last max-md:ms-2">
                {!q && current?.everyone
                  ? level === "admin"
                    ? t("settings.byYou", "You set this for everyone here")
                    : t("settings.byOwner", "The owner sets this for everyone here")
                  : t("settings.ownOnly", "Your own settings")}
              </p>
            ) : (
              <Tabs
                value={scope}
                onValueChange={(v) => setScope(v as Scope)}
                className="max-md:order-last max-md:ms-2"
              >
                <TabsList aria-label={t("settings.scope", "Scope")}>
                  {SCOPES.map((s) => (
                    <TabsTrigger key={s.id} value={s.id} aria-controls="settings-shown">
                      {scopeLabel(t, s.id)}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
            )}
          </div>
          {scoped ? (
            <p className="px-6 pb-1 text-sm text-muted-foreground max-md:px-4">
              {scope === "user"
                ? t("settings.scope.user.hint", "Yours alone, in every workspace of yours.")
                : t("settings.scope.workspace.hint", "For all who work in this workspace.")}
            </p>
          ) : null}
          <div
            key={q ? "found" : current?.id}
            id="settings-shown"
            role="tabpanel"
            aria-label={current && !q ? path(current) : t("settings.title", "Settings")}
            className="min-h-0 flex-1 overflow-auto px-6 pb-6 max-md:px-4"
          >
            {shown.length || pageHits.length ? null : (
              <p className="py-10 text-center text-sm text-muted-foreground">
                {t("settings.none", "No settings found")}
              </p>
            )}
            {pageHits.map((page) => (
              <h3 key={page.command} className="-ms-2">
                <button
                  type="button"
                  className={cn(entry, "w-auto font-semibold")}
                  onClick={() => openPage(page)}
                >
                  <Icon plain name={page.icon ?? "app-window"} className={icon} />
                  {page.title}
                </button>
              </h3>
            ))}
            {shown.map((g) => (
              <section key={g.id} data-group={g.id} className={q ? "pb-4" : undefined}>
                {q ? (
                  <h3 className="-ms-2">
                    <button
                      type="button"
                      className={cn(entry, "w-auto font-semibold")}
                      onClick={() => show(g.id)}
                    >
                      <Icon plain name={iconOf(g)} className={icon} />
                      {path(g)}
                    </button>
                  </h3>
                ) : g !== current ? (
                  <h4 className="pt-6 pb-1 text-base font-semibold">{g.title}</h4>
                ) : null}
                {!q && g.description ? (
                  <p className="pb-2 text-sm text-muted-foreground">{g.description}</p>
                ) : null}
                {(q ? found : settings)
                  .filter((s) => s.group === g.id)
                  .map((s) => (
                    <SettingRow
                      key={s.key}
                      s={s}
                      scope={scopeOf(s)}
                      set={(value) => set(s, value)}
                    />
                  ))}
                {!q && g.view && mirror && client.surface(g.view.id) ? (
                  <div className="mt-3" data-settings-view={g.view.id}>
                    <ViewsSurface mirror={mirror} surfaceId={g.view.id} />
                  </div>
                ) : null}
              </section>
            ))}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function SettingRow({ s, scope, set }: { s: Json; scope: Scope; set(value: unknown): void }) {
  const t = useT();
  const modified = s[scope] !== null;
  const other = scope === "user" ? "workspace" : "user";
  const note =
    s.scope === "user" || s[other] === null
      ? null
      : scope === "user"
        ? t("settings.overridden", "Set for everyone here too: that wins")
        : t("settings.alsoUser", "You have your own too, which this one replaces here");
  return (
    <div
      data-setting={s.key}
      data-modified={modified ? "true" : undefined}
      className="flex items-center gap-x-4 gap-y-2 py-3 max-sm:flex-wrap"
    >
      <div className="min-w-0 flex-1 max-sm:min-w-48">
        <p className="text-sm font-medium" title={s.key}>
          {s.title}
        </p>
        {s.description ? <p className="text-sm text-muted-foreground">{s.description}</p> : null}
        {s.lacks ? <p className="text-sm">{s.lacks}</p> : null}
        {note ? <p className="text-xs text-muted-foreground italic">{note}</p> : null}
      </div>
      {modified ? (
        <Button
          variant="ghost"
          size="icon"
          className="size-7 text-muted-foreground"
          aria-label={t("settings.reset", "Reset {title}", { title: s.title })}
          title={t("settings.resetIn", "Reset ({scope})", { scope: scopeLabel(t, scope) })}
          onClick={() => set(null)}
        >
          <Icon name="rotate-ccw" className="size-3.5" />
        </Button>
      ) : null}
      <SettingControl s={s} value={valueIn(s, scope)} set={set} />
    </div>
  );
}

function SettingControl({ s, value, set }: { s: Json; value: unknown; set(value: unknown): void }) {
  const [draft, setDraft] = useState(str(value));
  useEffect(() => setDraft(str(value)), [value]);
  if (s.type === "boolean")
    return (
      <Switch checked={value === true} onCheckedChange={(on) => set(on)} aria-label={s.title} />
    );
  if (s.type === "choice")
    return (
      <Select value={str(value)} onValueChange={(v) => set(v)}>
        <SelectTrigger aria-label={s.title} className="w-56 max-w-full">
          <SelectValue
            placeholder={(s.choices ?? []).find((c: Json) => String(c.value) === "")?.label}
          />
        </SelectTrigger>
        <SelectContent>
          {(s.choices ?? []).map((c: Json) => (
            <SelectItem key={c.value} value={String(c.value)}>
              {c.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  return (
    <Input
      aria-label={s.title}
      className="w-64 max-w-full"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== str(value) && set(draft)}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
      }}
    />
  );
}
