// PROTOTYPE: the settings dialog, the page's drawing of the workbench's `settings` view object
// (fragments/system.workbench/views.ts): a modal with the settings every fragment registered, by group.
//
//   - the left: the groups as a tree; a click scrolls to the group, the group on top is marked;
//   - the top: a search (title, description, key) that keeps only the groups with matches, and
//     the scope: User (the profile, every runtime of the user's) or Workspace (this runtime);
//   - each setting: "Group: Title", its description, a control per type; a bar at the left when
//     the scope sets it, with a reset button; a note when another scope sets it too;
//   - a group that names a view object (Files › Mounts) shows that object's surface;
//   - the "settings" menu's items (a fragment's own page: the S3 storages) under the tree.
//
// Search, scope and the group on top are this page's own: only what is set goes to the object.
// Escape or the close button runs the object's `close`, which closes it for every connection.
//
// Source: after Theia's preferences view (packages/preferences: the tree, the search, the scope
// tabs, the modified bar and its reset), in shadcn/ui on Tailwind. Simplified: no folder scope,
// no "Commonly Used" group, no JSON editing.

import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { type ComponentProps, ViewsSurface } from "./shared-views-react/index.ts";
import { SurfaceCtx } from "./shared-views-react/node.tsx";
import { Icon } from "./ui/icons.tsx";
import { Input } from "./ui/input.tsx";
import { cn } from "./ui/utils.ts";
import { runOn, useModel, useT } from "./workbench.tsx";

// biome-ignore lint/suspicious/noExplicitAny: a view object's data model is any JSON
type Json = any;
type Scope = "user" | "workspace";
const str = (v: unknown) => (v === undefined || v === null ? "" : String(v));
const SCOPES: { id: Scope; label: string }[] = [
  { id: "user", label: "User" },
  { id: "workspace", label: "Workspace" },
];
const scopeLabel = (t: ReturnType<typeof useT>, scope: Scope) =>
  t(`settings.scope.${scope}`, SCOPES.find((s) => s.id === scope)?.label ?? scope);

/** What a scope's tab shows: its own value, else the one it inherits. */
const valueIn = (s: Json, scope: Scope) =>
  (scope === "workspace" ? (s.workspace ?? s.user) : s.user) ?? s.default;

const matches = (s: Json, q: string) =>
  !q || [s.title, s.description, s.key].some((t) => str(t).toLowerCase().includes(q));

export function SettingsDialog({ client, surfaceId }: ComponentProps) {
  const model = useModel(client, surfaceId);
  const mirror = useContext(SurfaceCtx)?.mirror;
  const t = useT();
  const [query, setQuery] = useState("");
  const [scope, setScope] = useState<Scope>("workspace");
  const [top, setTop] = useState<string>();
  const main = useRef<HTMLDivElement>(null);
  const close = () => runOn(client, surfaceId, "close");

  const groups: Json[] = model.groups ?? [];
  const q = query.trim().toLowerCase();
  const found: Json[] = (model.settings ?? []).filter((s: Json) => matches(s, q));
  // a group shows when it or a group under it has a setting found
  const count = useMemo(() => {
    const n: Record<string, number> = {};
    const up = (group: string) => {
      for (let g = group; g; g = g.includes(".") ? g.slice(0, g.lastIndexOf(".")) : "")
        n[g] = (n[g] ?? 0) + 1;
    };
    for (const s of found) up(s.group);
    // a group showing a view (the mounts) counts as one, found by its title
    for (const g of groups) if (g.view && matches(g, q)) up(g.id);
    return n;
  }, [found, groups, q]);
  const shown = groups.filter((g) => count[g.id]);
  const titleOf = (id: string) => groups.find((g) => g.id === id)?.title ?? id;
  const path = (g: Json): string[] => [...(g.parent ? path(groupOf(g.parent)) : []), g.title];
  const groupOf = (id: string) => groups.find((g) => g.id === id) ?? { id, title: id };
  const depth = (g: Json) => g.id.split(".").length - 1;

  // the group on top of the list is the tree's marked one
  const onScroll = () => {
    const box = main.current;
    if (!box) return;
    const sections = [...box.querySelectorAll<HTMLElement>("[data-group]")];
    const at = sections.find((el) => el.offsetTop + el.offsetHeight > box.scrollTop + 8);
    setTop(at?.dataset.group);
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: the marked group follows the search
  useEffect(onScroll, [q, shown.length]);
  const reveal = (id: string) => {
    const box = main.current;
    const el = box?.querySelector<HTMLElement>(`[data-group="${CSS.escape(id)}"]`);
    if (box && el) box.scrollTo({ top: el.offsetTop, behavior: "smooth" });
    setTop(id);
  };

  // Escape closes it wherever the focus is (a reset button, gone once pressed, leaves it on the
  // body), unless a dialog above it took the key
  // biome-ignore lint/correctness/useExhaustiveDependencies: close only names the surface
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) close();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [surfaceId]);

  const set = (key: string, value: unknown) =>
    runOn(client, surfaceId, "set", { key, value, scope });

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 animate-in fade-in-0">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("settings.title", "Settings")}
        className="flex h-[min(44rem,90dvh)] w-full max-w-5xl flex-col overflow-hidden rounded-lg border bg-background shadow-lg outline-none animate-in zoom-in-95"
      >
        <div className="flex items-center gap-3 border-b px-4 py-3">
          <h2 className="text-lg leading-none font-semibold">{t("settings.title", "Settings")}</h2>
          <div className="relative ml-4 flex-1">
            <Icon
              name="search"
              className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              autoFocus
              aria-label={t("settings.search", "Search settings")}
              placeholder={t("settings.search", "Search settings")}
              className="pl-8"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <span className="text-xs text-muted-foreground max-sm:hidden" aria-live="polite">
            {q ? t("settings.found", "{count} found", { count: found.length }) : null}
          </span>
          <button
            type="button"
            aria-label={t("settings.close", "Close")}
            className="rounded-sm p-1 text-muted-foreground opacity-70 hover:bg-accent hover:opacity-100"
            onClick={close}
          >
            <Icon name="x" className="size-4" />
          </button>
        </div>
        <div
          className="flex border-b px-4"
          role="tablist"
          aria-label={t("settings.scope", "Scope")}
        >
          {SCOPES.map((s) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={scope === s.id}
              className={cn(
                "-mb-px border-b-2 px-3 py-2 text-sm font-medium",
                scope === s.id
                  ? "border-primary text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
              onClick={() => setScope(s.id)}
            >
              {scopeLabel(t, s.id)}
            </button>
          ))}
        </div>
        <div className="flex min-h-0 flex-1">
          <nav
            aria-label={t("settings.groups", "Settings groups")}
            className="flex w-56 shrink-0 flex-col gap-0.5 overflow-auto border-r p-2 max-md:hidden"
          >
            {shown.map((g) => (
              <button
                key={g.id}
                type="button"
                aria-current={top === g.id ? "true" : undefined}
                className={cn(
                  "flex items-center rounded-sm py-1 pr-2 text-left text-sm hover:bg-accent",
                  depth(g) === 0 && "font-medium",
                  top === g.id && "bg-accent text-accent-foreground",
                )}
                style={{ paddingLeft: `${0.5 + depth(g) * 0.875}rem` }}
                onClick={() => reveal(g.id)}
              >
                <span className="flex-1 truncate">{g.title}</span>
                {q ? <span className="text-xs text-muted-foreground">{count[g.id]}</span> : null}
              </button>
            ))}
            {(model.pages ?? []).length ? (
              <div className="mt-auto flex flex-col gap-0.5 border-t pt-2">
                {model.pages.map((page: Json) => (
                  <button
                    key={page.command}
                    type="button"
                    className="rounded-sm px-2 py-1 text-left text-sm text-primary hover:bg-accent"
                    onClick={() => {
                      runOn(client, surfaceId, "run", { command: page.command });
                      close();
                    }}
                  >
                    {page.title}
                  </button>
                ))}
              </div>
            ) : null}
          </nav>
          <div
            ref={main}
            className="relative min-w-0 flex-1 overflow-auto px-6 pb-6"
            onScroll={onScroll}
          >
            {shown.length ? null : (
              <p className="py-10 text-center text-sm text-muted-foreground">
                {t("settings.none", "No settings found")}
              </p>
            )}
            {shown.map((g) => {
              const own = found.filter((s) => s.group === g.id);
              return (
                <section key={g.id} data-group={g.id} className="pt-5">
                  <h3
                    className={cn(
                      "font-semibold",
                      depth(g) === 0 ? "text-lg" : "text-base text-foreground/90",
                    )}
                  >
                    {path(g).join(" › ")}
                  </h3>
                  {g.description ? (
                    <p className="text-sm text-muted-foreground">{g.description}</p>
                  ) : null}
                  {own.map((s) => (
                    <SettingRow
                      key={s.key}
                      s={s}
                      scope={scope}
                      group={titleOf(s.group)}
                      set={(value) => set(s.key, value)}
                    />
                  ))}
                  {g.view && mirror && client.surface(g.view.id) ? (
                    <div className="mt-3" data-settings-view={g.view.id}>
                      <ViewsSurface mirror={mirror} surfaceId={g.view.id} />
                    </div>
                  ) : null}
                </section>
              );
            })}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function SettingRow({
  s,
  scope,
  group,
  set,
}: {
  s: Json;
  scope: Scope;
  group: string;
  set(value: unknown): void;
}) {
  const t = useT();
  const modified = s[scope] !== null;
  const other = scope === "user" ? "workspace" : "user";
  const note =
    s[other] === null
      ? null
      : scope === "user"
        ? t("settings.overridden", "Workspace sets it too: there it wins")
        : t("settings.alsoUser", "Also set in User");
  return (
    <div
      data-setting={s.key}
      data-modified={modified ? "true" : undefined}
      className={cn(
        "group/setting relative mt-2 -ml-3 border-l-2 py-2 pl-3",
        modified ? "border-primary" : "border-transparent hover:border-border",
      )}
    >
      <div className="flex items-center gap-2">
        <p className="text-sm">
          <span className="text-muted-foreground">{group}: </span>
          <span className="font-semibold">{s.title}</span>
        </p>
        {modified ? (
          <button
            type="button"
            aria-label={t("settings.reset", "Reset {title}", { title: s.title })}
            title={t("settings.resetIn", "Reset ({scope})", { scope: scopeLabel(t, scope) })}
            className="rounded-sm p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
            onClick={() => set(null)}
          >
            <Icon name="rotate-ccw" className="size-3.5" />
          </button>
        ) : null}
        {note ? <span className="text-xs text-muted-foreground italic">({note})</span> : null}
      </div>
      {s.description && s.type !== "boolean" ? (
        <p className="mb-1.5 text-sm text-muted-foreground">{s.description}</p>
      ) : null}
      <SettingControl s={s} value={valueIn(s, scope)} set={set} />
      <p className="mt-1 font-mono text-[11px] text-muted-foreground/70">{s.key}</p>
    </div>
  );
}

function SettingControl({ s, value, set }: { s: Json; value: unknown; set(value: unknown): void }) {
  const [draft, setDraft] = useState(str(value));
  useEffect(() => setDraft(str(value)), [value]);
  if (s.type === "boolean")
    return (
      <label className="flex w-fit cursor-pointer items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="size-4 accent-primary"
          checked={value === true}
          onChange={() => set(value !== true)}
          aria-label={s.title}
        />
        {s.description ?? s.title}
      </label>
    );
  if (s.type === "choice")
    return (
      <select
        aria-label={s.title}
        value={str(value)}
        onChange={(e) => set(e.target.value)}
        className="h-9 w-64 max-w-full rounded-md border bg-background px-3 text-sm shadow-xs"
      >
        {(s.choices ?? []).map((c: Json) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
      </select>
    );
  return (
    <Input
      aria-label={s.title}
      className="w-96 max-w-full"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== str(value) && set(draft)}
      onKeyDown={(e) => {
        if (e.key === "Enter") (e.target as HTMLInputElement).blur();
      }}
    />
  );
}
