// COPIED from statewalker-shared packages/shared-views/src/bindings/continuous.ts at 9dc9573 (NOTES.md §13).
// Binding a widget to a continuous field (a map's center and zoom), DOM-free, so any widget
// adapter (Leaflet, a canvas, a test double) gets the same policy:
//
// - `remote(v)`: the shared value changed. Applied to the widget (`apply`) unless the user is in a
//   gesture (then deferred until it ends) or the binding does not follow (then only remembered).
// - While `apply` runs, the widget's own events (`begin`/`move`/`end`) are ignored: applying a
//   value never writes it back (no echo loop). `quiet` does the same for other programmatic
//   changes of the widget.
// - `begin` / `move` / `end`: the user's gesture. Moves are written at most once per
//   `throttleMs` (the trailing one included); `end` writes the final value at once, unless the
//   widget is where the gesture began and nothing was written (a click).
// - At the end of a gesture that wrote something, the deferred remote value is dropped: the
//   user's final value is written last and supersedes it. If the final value equals the
//   gesture's last write but a different remote value was deferred (another client's write,
//   later in the hub's order), the final value is written again so that it still wins. A
//   gesture that wrote nothing applies the deferred value.
// - `setFollow(false)` unlinks the widget: it keeps a local view that is never published, and
//   nothing is written or applied. `setFollow(true)` jumps back to the shared value.
//
// Timing uses `Date.now` and `setTimeout`, so tests drive it with fake timers.

import { getPath } from "../a2ui/paths.ts";
import type { ClientStub } from "../wire/client-stub.ts";

export interface ContinuousBindingOptions<T> {
  /** Sends the user's value (to the hub). */
  write(value: T): void;
  /** Shows a value in the widget. */
  apply(value: T): void;
  /** Whether two values are the same (default: equal JSON). */
  equals?(a: T, b: T): boolean;
  /** The least time between two writes during a gesture, in ms (default 50). */
  throttleMs?: number;
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export class ContinuousBinding<T> {
  private following = true;
  private gesture = false;
  private sharedValue?: T;
  private deferredValue?: T;
  private localValue?: T;
  private written = 0;
  private applying = false;
  private lastWriteAt = Number.NEGATIVE_INFINITY;
  private lastWritten?: T;
  private trailing?: ReturnType<typeof setTimeout>;
  private wroteInGesture = false;
  /** The widget's value when the gesture began. */
  private startValue?: T;
  private readonly writeValue: (value: T) => void;
  private readonly applyToWidget: (value: T) => void;
  private readonly equals: (a: T, b: T) => boolean;
  private readonly throttleMs: number;

  constructor(options: ContinuousBindingOptions<T>) {
    this.writeValue = options.write;
    this.applyToWidget = options.apply;
    this.equals = options.equals ?? sameJson;
    this.throttleMs = options.throttleMs ?? 50;
  }

  /** Whether the widget follows the shared value (false: unlinked). */
  get follow(): boolean {
    return this.following;
  }

  /** Whether the user is in a gesture. */
  get inGesture(): boolean {
    return this.gesture;
  }

  /** The last shared value seen. */
  get shared(): T | undefined {
    return this.sharedValue;
  }

  /** The shared value held back until the user's gesture ends. */
  get deferred(): T | undefined {
    return this.deferredValue;
  }

  /** The widget's value, as far as the binding knows. */
  get local(): T | undefined {
    return this.localValue;
  }

  /** How many values were written. */
  get writes(): number {
    return this.written;
  }

  /** The shared value changed (the server's, or this client's own pending write). */
  remote(value: T): void {
    this.sharedValue = value;
    if (!this.following) return;
    if (this.gesture) {
      this.deferredValue = value;
      return;
    }
    this.applyValue(value);
  }

  /** The user starts a gesture. */
  begin(): void {
    if (this.applying) return;
    this.gesture = true;
    this.wroteInGesture = false;
    this.startValue = this.localValue;
  }

  /** The user moves the widget to `value`. */
  move(value: T): void {
    if (this.applying) return;
    this.localValue = value;
    if (!this.following) return;
    const wait = this.lastWriteAt + this.throttleMs - Date.now();
    if (wait <= 0) this.send(value);
    else if (this.trailing === undefined) {
      this.trailing = setTimeout(() => {
        this.trailing = undefined;
        if (this.localValue !== undefined && this.following) this.send(this.localValue);
      }, wait);
    }
  }

  /** The user's gesture ends at `value`. */
  end(value: T): void {
    if (this.applying) return;
    const wasGesture = this.gesture;
    this.gesture = false;
    this.localValue = value;
    this.cancelTrailing();
    if (!this.following) return;
    const deferred = this.deferredValue;
    this.deferredValue = undefined;
    const wrote = wasGesture && this.wroteInGesture;
    // Written unless it is what this gesture last wrote, or (when it wrote nothing) where the
    // widget was when the gesture began: a click that did not move writes nothing. A gesture that
    // wrote writes its final value again when a different remote value was deferred (another
    // client's, later in the hub's order than this gesture's last write): the final write wins.
    const base = wasGesture && !this.wroteInGesture ? this.startValue : this.lastWritten;
    if (
      base === undefined ||
      !this.equals(value, base) ||
      (wrote && deferred !== undefined && !this.equals(deferred, value))
    ) {
      this.send(value);
    }
    if (wasGesture && !this.wroteInGesture && deferred !== undefined) this.applyValue(deferred);
  }

  /** Links (true) or unlinks (false) the widget from the shared value; linking again shows the
   * shared value. */
  setFollow(follow: boolean): void {
    this.following = follow;
    this.deferredValue = undefined;
    this.cancelTrailing();
    if (follow && this.sharedValue !== undefined) this.applyValue(this.sharedValue);
  }

  /** Runs a programmatic change of the widget (a resize, ...) whose events must not write. */
  quiet(fn: () => void): void {
    const was = this.applying;
    this.applying = true;
    try {
      fn();
    } finally {
      this.applying = was;
    }
  }

  dispose(): void {
    this.cancelTrailing();
  }

  private applyValue(value: T): void {
    if (this.localValue !== undefined && this.equals(value, this.localValue)) return;
    this.localValue = value;
    this.quiet(() => this.applyToWidget(value));
  }

  private send(value: T): void {
    this.lastWriteAt = Date.now();
    this.lastWritten = value;
    this.wroteInGesture = true;
    this.written++;
    this.writeValue(value);
  }

  private cancelTrailing(): void {
    if (this.trailing !== undefined) clearTimeout(this.trailing);
    this.trailing = undefined;
  }
}

export type SurfaceBindingOptions<T> = Omit<ContinuousBindingOptions<T>, "write">;

export interface SurfaceBinding<T> {
  readonly binding: ContinuousBinding<T>;
  /** Stops following the surface and cancels a pending throttled write. */
  dispose(): void;
}

/** Binds a widget to the continuous field at `path` of a surface: the widget's gestures write
 * through `client.write` (one write in flight there, the newest waiting), and the value as shown
 * (the server's, with this client's pending writes over it) reaches the binding as `remote`,
 * which defers it during a gesture and never writes it back. */
export function bindSurfaceValue<T>(
  client: ClientStub,
  surfaceId: string,
  path: string,
  options: SurfaceBindingOptions<T>,
): SurfaceBinding<T> {
  const binding = new ContinuousBinding<T>({
    ...options,
    write: (value) => {
      void client.write(surfaceId, path, value);
    },
  });
  const equals = options.equals ?? sameJson;
  let last: { value: T } | undefined;
  const update = () => {
    const value = getPath(client.model(surfaceId), path) as T | undefined;
    // A null value reads as absent (A2UI deletes the key): nothing to show.
    if (value === undefined || value === null) return;
    if (last && equals(last.value, value)) return;
    last = { value };
    binding.remote(value);
  };
  const off = client.onChange((id, change) => {
    if (id === surfaceId && (change === "data" || change === "created")) update();
  });
  update();
  return {
    binding,
    dispose() {
      off();
      binding.dispose();
    },
  };
}
