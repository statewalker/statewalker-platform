// The workbench's chrome around the dock: the menu bar, the activity bar, the status bar, the
// command palette, and the hosts of the dialogs and notifications fragments raise. Each renders
// the React-free model (../src), so every fragment's contributions look the same.
import {
  Button,
  CommandDialog,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
  CommandShortcut,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
  Input,
  Label,
  Menubar,
  MenubarContent,
  MenubarMenu,
  MenubarTrigger,
  toast,
} from "@statewalker/ui.view.shadcn";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";
import {
  type ActivityItem,
  type DialogRequest,
  formatChord,
  type NotificationRequest,
  type WhenContext,
  type Workbench,
} from "../src/index.js";
import { Icon } from "./icons.js";
import { dropdownMenuFamily, MenuEntries, menubarFamily } from "./menus.js";

/** The menu bar: one menu per submenu contributed to `menubar`. */
export function MenuBar({ workbench, context }: { workbench: Workbench; context: WhenContext }) {
  const run = (command: string) => void workbench.execute(command);
  return (
    <Menubar className="h-8 rounded-none border-0 border-b bg-muted px-1 py-0 text-[13px] shadow-none">
      {workbench.menu("menubar", context).map((node) =>
        node.kind === "submenu" ? (
          <MenubarMenu key={node.key}>
            <MenubarTrigger className="px-2 py-0.5 font-normal">{node.title}</MenubarTrigger>
            <MenubarContent>
              <MenuEntries nodes={node.children} family={menubarFamily} run={run} />
            </MenubarContent>
          </MenubarMenu>
        ) : null,
      )}
    </Menubar>
  );
}

/**
 * The activity bar: entries opening a view or running a command, each its icon with its title
 * as tooltip; the entry of the active view (or of a view open in a side zone) is highlighted.
 */
export function ActivityBar({ workbench }: { workbench: Workbench }) {
  const active = workbench.layout().active;
  const items = workbench.activitybar();
  const button =
    "relative flex size-12 items-center justify-center text-muted-foreground hover:text-foreground data-[active]:text-foreground data-[active]:before:absolute data-[active]:before:inset-y-2 data-[active]:before:left-0 data-[active]:before:w-0.5 data-[active]:before:bg-primary data-[state=open]:text-foreground";
  const render = (item: ActivityItem) => {
    const icon = (
      <Icon name={item.icon} fallback={item.title.slice(0, 1).toUpperCase()} className="size-6" />
    );
    if (item.menu !== undefined) {
      // A menu entry (Theia's Manage gear): its menu's entries in a dropdown beside the bar.
      return (
        <DropdownMenu key={item.id}>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label={item.title}
              title={item.title}
              data-activity-menu={item.menu}
              className={button}
            >
              {icon}
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent side="right" align="end" className="min-w-56">
            <MenuEntries
              nodes={workbench.menu(item.menu)}
              family={dropdownMenuFamily}
              run={(command) => void workbench.execute(command)}
            />
          </DropdownMenuContent>
        </DropdownMenu>
      );
    }
    const zone = item.view === undefined ? undefined : workbench.zoneOf(item.view);
    const selected = item.view !== undefined && (active === item.view || zone === "left");
    return (
      <button
        key={item.id}
        type="button"
        aria-label={item.title}
        aria-pressed={item.view !== undefined ? selected : undefined}
        title={item.title}
        data-active={selected || undefined}
        className={button}
        onClick={() => {
          if (item.view) {
            workbench.open(item.view);
            workbench.setActive(item.view);
          } else if (item.command) void workbench.execute(item.command);
        }}
      >
        {icon}
      </button>
    );
  };
  return (
    <nav
      data-testid="activitybar"
      aria-label={workbench.text("activitybar.label", "Activity bar")}
      className="flex w-12 shrink-0 flex-col items-center border-r bg-muted py-1"
    >
      {items.filter((item) => item.position !== "bottom").map(render)}
      <div className="mt-auto flex flex-col items-center">
        {items.filter((item) => item.position === "bottom").map(render)}
      </div>
    </nav>
  );
}

/**
 * The status bar, in the brand's primary colour: items on the left and the right, each its
 * icon and text, a click running an item's command.
 */
export function StatusBar({ workbench, context }: { workbench: Workbench; context: WhenContext }) {
  const items = workbench.statusbar(context);
  const side = (alignment: "left" | "right") =>
    items
      .filter((item) => item.alignment === alignment)
      .map((item) => {
        const body = (
          <>
            {item.icon !== undefined && <Icon name={item.icon} className="size-3.5" />}
            {item.text}
          </>
        );
        return item.command ? (
          <button
            key={item.id}
            type="button"
            title={item.tooltip}
            className="flex h-full items-center gap-1 px-2 hover:bg-primary-foreground/15"
            onClick={() => item.command && void workbench.execute(item.command)}
          >
            {body}
          </button>
        ) : (
          <span key={item.id} title={item.tooltip} className="flex items-center gap-1 px-2">
            {body}
          </span>
        );
      });
  return (
    <footer
      data-testid="statusbar"
      className="flex h-6 shrink-0 items-center bg-primary text-xs text-primary-foreground"
    >
      <div className="flex h-full items-center">{side("left")}</div>
      <div className="ml-auto flex h-full items-center">{side("right")}</div>
    </footer>
  );
}

/** The command palette: every command on the bus by its label, run on select. */
export function Palette({
  workbench,
  open,
  onOpenChange,
}: {
  workbench: Workbench;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <CommandDialog open={open} onOpenChange={onOpenChange}>
      <CommandInput placeholder={workbench.text("palette.placeholder", "Type a command…")} />
      <CommandList>
        <CommandEmpty>{workbench.text("palette.empty", "No commands found.")}</CommandEmpty>
        {open &&
          workbench.palette().map((entry) => (
            <CommandItem
              key={entry.command}
              value={entry.command}
              keywords={[entry.title]}
              title={entry.description}
              onSelect={() => {
                onOpenChange(false);
                void workbench.execute(entry.command);
              }}
            >
              {entry.title}
              {entry.keybinding && (
                <CommandShortcut>{formatChord(entry.keybinding)}</CommandShortcut>
              )}
            </CommandItem>
          ))}
      </CommandList>
    </CommandDialog>
  );
}

/** The oldest dialog waiting for an answer; closing it answers with no action. */
export function DialogHost({
  workbench,
  dialogs,
}: {
  workbench: Workbench;
  dialogs: readonly DialogRequest[];
}) {
  const request = dialogs[0];
  if (!request) return null;
  return <RequestDialog key={request.request} workbench={workbench} request={request} />;
}

/** The part of `value` a rename selects: the name without its extension. */
function selectName(input: HTMLInputElement) {
  const dot = input.value.lastIndexOf(".");
  input.setSelectionRange(0, dot > 0 ? dot : input.value.length);
}

function RequestDialog({ workbench, request }: { workbench: Workbench; request: DialogRequest }) {
  const [value, setValue] = useState(request.input?.value ?? "");
  const choices = request.choices;
  const [choice, setChoice] = useState(choices?.[0]?.id);
  const inputId = useId();
  const primary = request.actions.find((a) => a.primary) ?? request.actions[0];
  const answer = (action?: string) => {
    const answered = choices ? choice : request.input ? value : undefined;
    workbench.dialogs.answer(
      request.request,
      action === undefined
        ? {}
        : { action, ...(answered !== undefined ? { value: answered } : {}) },
    );
  };
  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (primary) answer(primary.id);
  };
  const primaryVariant = request.severity === "danger" ? "destructive" : "default";
  return (
    <Dialog open onOpenChange={(open) => !open && answer()}>
      <DialogContent
        data-testid="dialog"
        data-fragment={request.fragment}
        data-severity={request.severity}
      >
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{request.title}</DialogTitle>
            {request.message !== undefined && (
              <DialogDescription>{request.message}</DialogDescription>
            )}
          </DialogHeader>
          {request.input && !choices && (
            <div className="grid gap-2">
              <Label htmlFor={inputId}>{request.input.label}</Label>
              <Input
                id={inputId}
                autoFocus
                placeholder={request.input.placeholder}
                value={value}
                onFocus={(event) => selectName(event.currentTarget)}
                onChange={(event) => setValue(event.target.value)}
              />
            </div>
          )}
          {choices && (
            <div
              role="listbox"
              aria-label={request.input?.label ?? request.title}
              className="grid max-h-72 gap-1 overflow-auto"
            >
              {choices.map((c, index) => (
                <button
                  key={c.id}
                  type="button"
                  role="option"
                  aria-selected={c.id === choice}
                  className="grid rounded-md px-3 py-2 text-left text-sm hover:bg-accent aria-selected:bg-accent aria-selected:text-accent-foreground"
                  onClick={() => setChoice(c.id)}
                  onDoubleClick={() => {
                    setChoice(c.id);
                    if (primary)
                      workbench.dialogs.answer(request.request, {
                        action: primary.id,
                        value: c.id,
                      });
                  }}
                  onKeyDown={(event) => {
                    const next = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
                    if (next === 0) return;
                    event.preventDefault();
                    const to = choices[(index + next + choices.length) % choices.length];
                    if (!to) return;
                    setChoice(to.id);
                    const sibling = (
                      event.currentTarget.parentElement?.children as
                        | HTMLCollectionOf<HTMLElement>
                        | undefined
                    )?.[(index + next + choices.length) % choices.length];
                    sibling?.focus();
                  }}
                >
                  <span>{c.label}</span>
                  {c.description !== undefined && (
                    <span className="text-xs text-muted-foreground">{c.description}</span>
                  )}
                </button>
              ))}
            </div>
          )}
          <DialogFooter>
            {request.actions.map((action) =>
              action === primary ? (
                <Button key={action.id} type="submit" variant={primaryVariant}>
                  {action.label}
                </Button>
              ) : (
                <Button
                  key={action.id}
                  type="button"
                  variant="outline"
                  onClick={() => answer(action.id)}
                >
                  {action.label}
                </Button>
              ),
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

const toastId = (request: number) => `notification-${request}`;

/**
 * Shows each notification waiting for an answer as a Sonner toast, rendered by one component for
 * every fragment. A notification with actions stays until answered or dismissed; one without
 * closes by itself. Dismissing answers with no action; one answered elsewhere, or whose fragment
 * left, is taken down.
 */
export function NotificationHost({
  workbench,
  notifications,
}: {
  workbench: Workbench;
  notifications: readonly NotificationRequest[];
}) {
  /** The notifications shown, by request, as last rendered. */
  const shown = useRef(new Map<number, NotificationRequest>());
  useEffect(() => {
    const live = new Set(notifications.map((n) => n.request));
    for (const request of shown.current.keys()) {
      if (live.has(request)) continue;
      shown.current.delete(request);
      toast.dismiss(toastId(request));
    }
    for (const notification of notifications) {
      const before = shown.current.get(notification.request);
      if (before === notification) continue;
      shown.current.set(notification.request, notification);
      if (before) {
        // Its texts changed (the interface language): the same toast, re-rendered.
        toast.custom(() => <NotificationCard workbench={workbench} notification={notification} />, {
          id: toastId(notification.request),
        });
        continue;
      }
      const dismissed = () => workbench.notifications.answer(notification.request, {});
      toast.custom(() => <NotificationCard workbench={workbench} notification={notification} />, {
        id: toastId(notification.request),
        duration: notification.actions.length > 0 ? Number.POSITIVE_INFINITY : 6000,
        onDismiss: dismissed,
        onAutoClose: dismissed,
      });
    }
  }, [workbench, notifications]);
  return null;
}

const SEVERITY_ACCENT: Record<NotificationRequest["severity"], string> = {
  info: "border-l-primary",
  success: "border-l-primary",
  warning: "border-l-destructive",
  error: "border-l-destructive",
};

function NotificationCard({
  workbench,
  notification,
}: {
  workbench: Workbench;
  notification: NotificationRequest;
}) {
  const answer = (action?: string) => {
    workbench.notifications.answer(notification.request, action === undefined ? {} : { action });
    toast.dismiss(toastId(notification.request));
  };
  return (
    <div
      data-testid="notification"
      data-severity={notification.severity}
      data-fragment={notification.fragment}
      role={notification.severity === "error" ? "alert" : "status"}
      className={`flex w-[356px] items-start gap-3 rounded-md border border-l-4 bg-popover p-4 text-sm text-popover-foreground shadow-lg ${SEVERITY_ACCENT[notification.severity]}`}
    >
      <div className="grid flex-1 gap-1">
        <p className="m-0 font-medium">{notification.title}</p>
        {notification.message !== undefined && (
          <p className="m-0 text-muted-foreground">{notification.message}</p>
        )}
      </div>
      <div className="flex shrink-0 items-center gap-2">
        {notification.actions.map((action) => (
          <Button key={action.id} size="sm" variant="outline" onClick={() => answer(action.id)}>
            {action.label}
          </Button>
        ))}
        <Button
          size="sm"
          variant="ghost"
          aria-label={workbench.text("notification.dismiss", "Dismiss")}
          onClick={() => answer()}
        >
          ×
        </Button>
      </div>
    </div>
  );
}
