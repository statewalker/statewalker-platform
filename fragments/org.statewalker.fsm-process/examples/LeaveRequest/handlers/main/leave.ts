// The LeaveRequest process's handlers: each opens its state's form, worded from the variables, and
// returns. The triggers (triggers/) observe the answers.
type Leave = { start: string; days: number; type: string };
type Context = {
  variables: {
    employee?: string;
    approver?: string;
    request?: Leave;
    decision?: { comment?: string };
  };
  form(
    id: string,
    overrides?: {
      message?: string;
      default?: Record<string, unknown>;
      to?: { kind: "person"; id: string };
    },
  ): unknown;
};

/** Asks for the leave; after a rejection, the earlier request is the default. */
export function Apply(ctx: Context) {
  const { employee, request } = ctx.variables;
  ctx.form("request", {
    message: `${employee}, when do you leave?`,
    ...(request ? { default: request } : {}),
  });
}

/** Asks the manager, naming the leave. */
export function Approve(ctx: Context) {
  const { employee, approver, request } = ctx.variables;
  if (!request) return;
  ctx.form("approval", {
    message: `Approve ${request.days} days of ${request.type} leave for ${employee} from ${request.start}?`,
    ...(approver ? { to: { kind: "person", id: approver } } : {}),
  });
}

/** Tells the employee why, and asks what now. */
export function Revise(ctx: Context) {
  const why = ctx.variables.decision?.comment;
  ctx.form("next", {
    message: `The leave was rejected${why ? `: "${why}"` : ""}. What now?`,
  });
}
