// What the blocks of a note know of the view they are in.

import { createContext } from "react";

/** Whether the note is only read, what opens a link's target, and what shows it beside the link
 * while the pointer rests there. */
export const Page = createContext<{
  reading: boolean;
  /** Who shows it may not write the file: its task boxes are not ticked either. */
  fixed?: boolean;
  follow(href: string, link: HTMLElement, newTab?: boolean): void;
  rest(href: string, link: HTMLElement | undefined): void;
  /** Runs a command of the runtime. */
  run?(command: string, args?: unknown): Promise<unknown>;
  /** The note's properties, as they are written. */
  front?(): string;
  /** A build makes a page of the note: its scripts are cells there. */
  paged?: boolean;
}>({
  reading: false,
  follow() {},
  rest() {},
});
