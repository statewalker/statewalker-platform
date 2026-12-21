// The debug session as the page sees it (statewalker/statewalker-platform#483): the debugger
// view's model, read, and its actions, sent. The server's view object holds the session (the
// cursor, the pick, the breakpoints, the watches: src/debug-view.ts). This object only reads its
// model and names its actions as the process debugger prototype's session does, so the
// prototype's components draw it unchanged.

import {
  alive,
  type DebugBreakpoint,
  hitAt,
  type Instance,
  type Run,
  type Snapshot,
} from "../../src/debug-run.js";
import { snapshotOf, snapshotsFor } from "./model.js";

/** The debugger view's model, as its load writes it. */
export interface DebugModel {
  title?: string;
  status?: string;
  run?: Run;
  live?: boolean;
  cursor?: number;
  following?: boolean;
  running?: boolean;
  stopReason?: string;
  pinned?: string;
  selectedPath?: string[];
  breakpoints?: DebugBreakpoint[];
  watches?: string[];
  watchValues?: { expression: string; value?: unknown; error?: string }[];
  /** The proposals the engine holds, while the live run is paused. */
  held?: { id: number; instance: string; event: string; source: string }[];
}

export type Act = (name: string, input?: object) => void;

/** What the components read, as the prototype's `useMulti` gives it. */
export interface DebugState {
  run: Run;
  cursor: number;
  running: boolean;
  stopReason: string;
  pinned?: string;
  selectedPath?: string[];
  breakpoints: DebugBreakpoint[];
  watches: string[];
}

/** Whether a key event belongs to the debugger at `root`: the focus is inside it, and not in a
 * text field (its keys stay the field's). */
export function inDebugger(e: KeyboardEvent, root: { readonly current: Element | null }) {
  const target = e.target as Element | null;
  if (!target || !root.current?.contains(target)) return false;
  return !target.closest?.("input, textarea, select, [contenteditable]");
}

export class DebugSession {
  readonly state: DebugState;

  constructor(
    readonly model: DebugModel & { run: Run },
    private readonly send: Act,
    /** The debugger's root element: its keys act only with the focus inside it. */
    readonly root: { readonly current: Element | null } = { current: null },
  ) {
    this.state = {
      run: model.run,
      cursor: model.cursor ?? -1,
      running: Boolean(model.running),
      stopReason: model.stopReason ?? "",
      ...(model.pinned ? { pinned: model.pinned } : {}),
      ...(model.selectedPath?.length ? { selectedPath: model.selectedPath } : {}),
      breakpoints: model.breakpoints ?? [],
      watches: model.watches ?? [],
    };
  }

  get run(): Run {
    return this.state.run;
  }
  /** A live run at its live edge: Run control drives it. */
  get live(): boolean {
    return Boolean(this.model.live);
  }
  snapshot(i = this.state.cursor): Snapshot {
    return snapshotOf(this.run, i);
  }
  /** The instance the bottom panels show. */
  focus(): string {
    const { pinned, cursor } = this.state;
    return (
      pinned ?? (cursor < 0 ? this.run.root : (this.run.steps[cursor]?.instance ?? this.run.root))
    );
  }
  alive(inst: Instance, i = this.state.cursor) {
    return alive(this.run, inst, i);
  }
  /** The breakpoint step `i` hits (conditions aside: the server evaluates them). */
  hitAt(i: number) {
    return hitAt(this.run, snapshotsFor(this.run), this.state.breakpoints, i);
  }
  watchValue(expression: string, index: number): { value?: unknown; error?: string } {
    const found =
      this.model.watchValues?.[index]?.expression === expression
        ? this.model.watchValues[index]
        : this.model.watchValues?.find((w) => w.expression === expression);
    return found ?? { error: "not evaluated yet" };
  }
  findBreakpoint(kind: DebugBreakpoint["kind"], def: string, target: string) {
    return this.state.breakpoints.find(
      (b) => b.kind === kind && b.def === def && b.target === target,
    );
  }

  // ── actions: the server moves the session ──
  stepInto = () => this.send("stepInto");
  stepOver = () => this.send("stepOver");
  stepOut = () => this.send("stepOut");
  stepBack = () => this.send("stepBack");
  jumpTo = (step: number) => this.send("jumpTo", { step });
  restart = () => this.send("restart");
  continue = () => this.send("continue");
  pause = () => this.send("pause");
  pin = (instance: string | undefined) => this.send("pin", instance ? { instance } : {});
  select = (instance: string, path?: string[]) =>
    this.send("select", { instance, path: path ?? [] });
  toggleBreakpoint = (kind: DebugBreakpoint["kind"], def: string, target: string) =>
    this.send("toggleBreakpoint", { kind, def, target });
  updateBreakpoint = (id: string, patch: { condition?: string; enabled?: boolean }) =>
    this.send("updateBreakpoint", { id, ...patch });
  removeBreakpoint = (id: string) => this.send("removeBreakpoint", { id });
  addWatch = (expression: string) => this.send("addWatch", { expression });
  removeWatch = (index: number) => this.send("removeWatch", { index });
  force = (instance: string, event: string) => this.send("force", { instance, event });
  release = (instance: string) => this.send("release", { instance });
  processUi = () => this.send("processUi");
}
