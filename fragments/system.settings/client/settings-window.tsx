// The settings window, Theia's preferences layout: a search box on top, the categories as a tree
// on the left (a category, then its sections), and on the right every category in turn, each its
// own view (when it contributes one) and its sections (the pages naming it) as forms. A click in
// the tree scrolls to its category or section; scrolling marks the category in view. A search
// keeps only the settings that match, across every category.
import {
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
} from "@statewalker/ui.view.shadcn";
import {
  Component,
  type ComponentType,
  createContext,
  type ErrorInfo,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  CategorySecrets,
  Settings,
  SettingsCategory,
  SettingsField,
  SettingsMatch,
  SettingsPage,
  SettingsState,
  SettingValue,
} from "../src/index.js";
import { SettingControl } from "./controls.js";
import { SecretsCard, useSecrets } from "./secrets.js";

/**
 * What a category's own view gets (the `reference` of its `settings-categories` extension): its
 * category, the search typed in the window (filter what it shows by it), and its fragment's texts
 * in the interface language (`text(key, fallback, params?)`, its contributor's namespace).
 */
export interface SettingsCategoryProps {
  readonly category: {
    readonly id: string;
    readonly fragment: string;
    readonly title: string;
  };
  readonly search: string;
  readonly text: (
    key: string,
    fallback: string,
    params?: Readonly<Record<string, unknown>>,
  ) => string;
  /**
   * The contributing fragment's secrets (system.profile's `secrets` point): set, clear and list
   * the names it declares (its families' members included), never read a value, never another
   * fragment's. Present when the host gave system.settings its `secrets`.
   */
  readonly secrets?: CategorySecrets;
}

/** The id of the pseudo-category holding the fragments' secrets. */
const SECRETS = "#secrets";

/** The model's state as it changes (a new object each time: a language change re-renders). */
function useSettingsState(settings: Settings): SettingsState {
  const [state, setState] = useState<SettingsState>(() => settings.state());
  useEffect(() => settings.observe((next) => setState({ ...next })), [settings]);
  return state;
}

/**
 * The surface a window shows in, prefixing its DOM ids: the view and the dialog may both be
 * mounted, and ids (anchors, `htmlFor`, `aria-describedby`) must not clash between them.
 */
const Surface = createContext<"view" | "dialog">("view");

/** A DOM id for a category's or a section's anchor, in `surface`. */
const anchorOf = (surface: string, kind: "category" | "section", id: string) =>
  `settings-${surface}-${kind}-${id.replace(/[^A-Za-z0-9_-]/g, "_")}`;

/** `anchorOf` for the surface the component renders in. */
function useAnchor(): (kind: "category" | "section", id: string) => string {
  const surface = useContext(Surface);
  return (kind, id) => anchorOf(surface, kind, id);
}

export function SettingsWindow({
  settings,
  surface,
}: {
  settings: Settings;
  /** Where it shows: in the workbench's view, or in the dialog. */
  surface: "view" | "dialog";
}) {
  const state = useSettingsState(settings);
  const secrets = useSecrets(settings.secrets);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<string>();
  const pane = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  /** Where to scroll once the next render is on screen. */
  const pending = useRef<string | undefined>(undefined);

  // `state` drives the re-render: the categories follow the pages and the language.
  const tree = useMemo(() => settings.tree(), [settings, state]);
  const matches = useMemo(() => settings.search(query), [settings, state, query]);
  const searching = query.trim() !== "";
  const secretFragments = secrets?.fragments ?? [];
  const shown = new Set(matches.map((m) => m.category.id));

  const scrollTo = useCallback((anchor: string) => {
    const target = pane.current?.querySelector<HTMLElement>(`#${anchor}`);
    // The pane is the anchors' offset parent (`relative`).
    if (target && pane.current) pane.current.scrollTop = target.offsetTop;
  }, []);

  // A request to reveal a category or a search (the commands, the gear's menu): applied once.
  const applied = useRef(0);
  useEffect(
    () =>
      settings.observeReveal((reveal) => {
        if (!reveal || reveal.seq <= applied.current) return;
        applied.current = reveal.seq;
        settings.consumeReveal(reveal.seq);
        setQuery(reveal.query ?? "");
        if (reveal.category) {
          setSelected(reveal.category);
          pending.current = anchorOf(surface, "category", reveal.category);
        }
      }),
    [settings],
  );
  useLayoutEffect(() => {
    if (pending.current) {
      scrollTo(pending.current);
      pending.current = undefined;
    }
  });

  /** The category whose section is at the top of the pane. */
  function onScroll() {
    const root = pane.current;
    if (!root) return;
    let current: string | undefined;
    for (const element of root.querySelectorAll<HTMLElement>("[data-category-section]")) {
      if (element.offsetTop <= root.scrollTop + 8) {
        current = element.dataset.categorySection;
      }
    }
    if (current && current !== selected) setSelected(current);
  }

  const empty = state.pages.length === 0 && secretFragments.length === 0;
  const count = matches.reduce((n, m) => n + m.pages.reduce((k, p) => k + p.fields.length, 0), 0);
  const byId = new Map(matches.map((m) => [m.category.id, m]));

  return (
    <Surface.Provider value={surface}>
      <div
        data-testid="settings-view"
        data-surface={surface}
        className="settings-window flex h-full min-h-0 flex-col bg-background text-foreground"
      >
        <div className="flex items-center gap-3 border-b px-4 py-2">
          <Input
            ref={search}
            data-testid="settings-search"
            type="search"
            autoFocus={surface === "dialog"}
            aria-label={settings.text("view.search", "Search settings")}
            placeholder={settings.text("view.search", "Search settings")}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape" && query !== "") {
                event.stopPropagation();
                event.preventDefault();
                setQuery("");
              }
            }}
            className="h-8 max-w-xl pointer-coarse:h-11"
          />
          {searching && (
            <span
              data-testid="settings-count"
              className="whitespace-nowrap text-xs text-muted-foreground"
            >
              {settings.text("view.results", "{count} settings found", { count })}
            </span>
          )}
        </div>
        {/* Side by side; in a narrow window (a phone in portrait) the list above the form. */}
        <div className="settings-body">
          <nav
            data-testid="settings-tree"
            aria-label={settings.text("view.categories", "Categories")}
            className="settings-categories overflow-auto py-2 text-sm"
          >
            <ul className="m-0 list-none p-0">
              {tree.map((category) => (
                <TreeNode
                  key={category.id}
                  category={category}
                  depth={0}
                  shown={shown}
                  searching={searching}
                  matches={byId}
                  selected={selected}
                  onSelect={(id, anchor) => {
                    setSelected(id);
                    scrollTo(anchor);
                  }}
                />
              ))}
              {!searching && secretFragments.length > 0 && (
                <li>
                  <TreeButton
                    depth={0}
                    label={settings.text("view.secrets.title", "Secrets")}
                    icon="🔑"
                    selected={selected === SECRETS}
                    onClick={() => {
                      setSelected(SECRETS);
                      scrollTo(anchorOf(surface, "category", SECRETS));
                    }}
                  />
                </li>
              )}
            </ul>
          </nav>
          <div
            ref={pane}
            data-testid="settings-pane"
            onScroll={onScroll}
            className="settings-form relative overflow-auto py-4"
          >
            <div className="flex max-w-3xl flex-col gap-6 pb-[40vh]">
              {empty && (
                <p className="m-0 text-sm text-muted-foreground">
                  {settings.text("view.empty", "No fragment has settings.")}
                </p>
              )}
              {searching && matches.length === 0 && (
                <p data-testid="settings-no-results" className="m-0 text-sm text-muted-foreground">
                  {settings.text("view.no-results", "No settings match “{query}”.", {
                    query: query.trim(),
                  })}
                </p>
              )}
              {matches.map((match) => (
                <CategorySection
                  key={match.category.id}
                  settings={settings}
                  match={match}
                  state={state}
                  search={query.trim()}
                  searching={searching}
                />
              ))}
              {!searching && settings.secrets && secretFragments.length > 0 && secrets && (
                <section
                  id={anchorOf(surface, "category", SECRETS)}
                  data-category-section={SECRETS}
                  className="flex flex-col gap-4"
                >
                  {secretFragments.map((entry) => (
                    <SecretsCard
                      key={`secrets:${entry.fragment}`}
                      entry={entry}
                      status={secrets.status}
                      scope={settings.secrets?.of(entry.fragment) as never}
                      text={settings.text}
                    />
                  ))}
                </section>
              )}
            </div>
          </div>
        </div>
      </div>
    </Surface.Provider>
  );
}

function TreeButton({
  depth,
  label,
  icon,
  count,
  selected,
  onClick,
  section,
}: {
  depth: number;
  label: string;
  icon?: ReactNode;
  count?: number;
  selected: boolean;
  onClick: () => void;
  section?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-selected={selected || undefined}
      aria-current={selected || undefined}
      style={{ paddingLeft: `${0.75 + depth * 0.875}rem` }}
      className={`flex w-full items-center gap-2 border-l-2 border-transparent py-1 pr-2 pointer-coarse:min-h-11 text-left hover:bg-accent data-[selected]:border-primary data-[selected]:bg-accent data-[selected]:font-medium ${
        section ? "text-muted-foreground" : ""
      }`}
    >
      {icon !== undefined && (
        <span aria-hidden="true" className="w-4 text-center text-xs">
          {icon}
        </span>
      )}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {count !== undefined && (
        <span className="rounded bg-muted px-1 text-xs text-muted-foreground">{count}</span>
      )}
    </button>
  );
}

/** A category in the tree, its sections under it, then its children. */
function TreeNode({
  category,
  depth,
  shown,
  searching,
  matches,
  selected,
  onSelect,
}: {
  category: SettingsCategory;
  depth: number;
  shown: ReadonlySet<string>;
  searching: boolean;
  matches: ReadonlyMap<string, SettingsMatch>;
  selected: string | undefined;
  onSelect: (id: string, anchor: string) => void;
}) {
  const idOf = useAnchor();
  const visible = (c: SettingsCategory): boolean => shown.has(c.id) || c.children.some(visible);
  if (!visible(category)) return null;
  const match = matches.get(category.id);
  const count = searching
    ? (match?.pages.reduce((n, p) => n + p.fields.length, 0) ?? 0)
    : undefined;
  const sections = category.implicit ? [] : (match?.pages.map((p) => p.page) ?? []);
  return (
    <li data-tree-category={category.id}>
      <TreeButton
        depth={depth}
        label={category.title}
        count={count}
        selected={selected === category.id}
        onClick={() => onSelect(category.id, idOf("category", category.id))}
      />
      {(sections.length > 0 || category.children.length > 0) && (
        <ul className="m-0 list-none p-0">
          {sections.map((page) => (
            <li key={page.fragment}>
              <TreeButton
                depth={depth + 1}
                label={page.title}
                selected={false}
                section
                onClick={() =>
                  onSelect(category.id, idOf("section", `${category.id}:${page.fragment}`))
                }
              />
            </li>
          ))}
          {category.children.map((child) => (
            <TreeNode
              key={child.id}
              category={child}
              depth={depth + 1}
              shown={shown}
              searching={searching}
              matches={matches}
              selected={selected}
              onSelect={onSelect}
            />
          ))}
        </ul>
      )}
    </li>
  );
}

/**
 * A category on the right: its title, description and "Reset all" (unless it is a page's own
 * category, whose card says it all), its view, then its sections.
 */
function CategorySection({
  settings,
  match,
  state,
  search,
  searching,
}: {
  settings: Settings;
  match: SettingsMatch;
  state: SettingsState;
  search: string;
  searching: boolean;
}) {
  const idOf = useAnchor();
  const { category } = match;
  const hasValues = category.pages.length > 0;
  const showView = category.hasView && (!searching || match.matched);
  if (!showView && match.pages.length === 0 && category.implicit) return null;
  return (
    <section
      id={idOf("category", category.id)}
      data-testid="settings-category"
      data-category={category.id}
      data-category-section={category.id}
      className="flex flex-col gap-4"
    >
      {!category.implicit && (
        <header className="flex items-start justify-between gap-4 border-b pb-2">
          <div className="flex min-w-0 flex-col gap-1">
            <h2 className="m-0 text-lg font-semibold">{category.title}</h2>
            {category.description && (
              <p className="m-0 text-sm text-muted-foreground">{category.description}</p>
            )}
          </div>
          {hasValues && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="settings-reset-all"
              onClick={() => settings.resetCategory(category.id)}
            >
              {settings.text("view.reset-all", "Reset all")}
            </Button>
          )}
        </header>
      )}
      {showView && <CategoryView settings={settings} category={category} search={search} />}
      {match.pages.map(({ page, fields }) => (
        <SettingsPageCard
          key={page.fragment}
          anchor={idOf("section", `${category.id}:${page.fragment}`)}
          page={page}
          fields={fields}
          values={state.values[page.fragment] ?? {}}
          modified={state.modified[page.fragment] ?? []}
          settings={settings}
        />
      ))}
    </section>
  );
}

/** A page as a section: its settings (those a search kept), and "Reset to defaults". */
function SettingsPageCard({
  anchor,
  page,
  fields,
  values,
  modified,
  settings,
}: {
  anchor: string;
  page: SettingsPage;
  fields: readonly SettingsField[];
  values: Readonly<Record<string, SettingValue>>;
  modified: readonly string[];
  settings: Settings;
}) {
  const scoped = settings.of(page.fragment);
  const surface = useContext(Surface);
  return (
    <Card id={anchor} data-testid="settings-page" data-fragment={page.fragment}>
      <CardHeader>
        <CardTitle role="heading" aria-level={3}>
          {page.title}
        </CardTitle>
        {page.description && <CardDescription>{page.description}</CardDescription>}
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {fields.map((field) => (
          <SettingControl
            key={field.key}
            id={`setting-${surface}-${page.fragment}-${field.key}`}
            field={field}
            value={values[field.key]}
            modified={modified.includes(field.key)}
            scoped={scoped}
            text={settings.text}
          />
        ))}
        <div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              // The settings shown: hidden ones keep their values.
              for (const field of page.fields) scoped.reset(field.key);
            }}
          >
            {settings.text("view.reset", "Reset to defaults")}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

/** A category's own view, resolved through the host, inside an error boundary. */
function CategoryView({
  settings,
  category,
  search,
}: {
  settings: Settings;
  category: SettingsCategory;
  search: string;
}) {
  // One scope per category: a view may keep it in its effects' dependencies.
  const scope = useMemo(() => settings.categorySecrets(category.id), [settings, category.id]);
  const [loaded, setLoaded] = useState<
    { view: ComponentType<SettingsCategoryProps> } | { error: string } | undefined
  >();
  useEffect(() => {
    let live = true;
    setLoaded(undefined);
    settings.view(category.id).then(
      (view) => {
        if (!live) return;
        setLoaded(
          typeof view === "function"
            ? { view: view as ComponentType<SettingsCategoryProps> }
            : { error: "the host resolves no component for it" },
        );
      },
      (error: unknown) => {
        if (live) setLoaded({ error: error instanceof Error ? error.message : String(error) });
      },
    );
    return () => {
      live = false;
    };
  }, [settings, category.id]);
  const failed = (reason: string) => (
    <p role="alert" className="m-0 text-sm text-destructive">
      {settings.text("view.category-failed", "This category cannot be shown: {reason}", { reason })}
    </p>
  );
  if (!loaded) {
    return (
      <p className="m-0 text-sm text-muted-foreground">
        {settings.text("view.loading", "Loading…")}
      </p>
    );
  }
  if ("error" in loaded) return failed(loaded.error);
  const View = loaded.view;
  return (
    <div data-testid="settings-category-view" data-category={category.id}>
      <Boundary fallback={failed}>
        <View
          category={{ id: category.id, fragment: category.fragment, title: category.title }}
          search={search}
          text={(key, fallback, params) =>
            settings.textIn(category.fragment, key, fallback, params)
          }
          {...(scope ? { secrets: scope } : {})}
        />
      </Boundary>
    </div>
  );
}

class Boundary extends Component<
  { fallback: (reason: string) => ReactNode; children: ReactNode },
  { error?: string }
> {
  override state: { error?: string } = {};
  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
  override componentDidCatch(error: unknown, info: ErrorInfo) {
    console.error("[system.settings] a category view threw:", error, info.componentStack);
  }
  override render() {
    return this.state.error === undefined
      ? this.props.children
      : this.props.fallback(this.state.error);
  }
}
