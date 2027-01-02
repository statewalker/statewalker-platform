/** A task that can't be done, said by the Worker. */
export class RefusedBy<Reason extends string> extends Error {
  /** Which of the files it was. */
  file?: number;
  constructor(
    readonly reason: Reason,
    readonly data: Record<string, string | number> = {},
  ) {
    super(reason);
  }
}
