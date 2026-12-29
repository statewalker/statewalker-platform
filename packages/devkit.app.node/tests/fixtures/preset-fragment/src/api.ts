import { declare, s } from "@statewalker/core.sdk/schema";

export const ID = "org.example.preset";
const { command, adapter, change, viewObject } = declare(ID);

export const Add = command("add", { title: "Add", input: {}, output: { count: s.integer() } });
export const Count = command("count", {
  title: "Count",
  access: "read",
  input: {},
  output: { count: s.integer() },
});
/** How often `add` ran since the code was loaded: kept in a variable of the module, so lost. */
export const Uses = command("uses", {
  title: "Uses",
  access: "read",
  input: {},
  output: { uses: s.integer() },
});
export const Show = command("show", {
  title: "Show",
  access: "read",
  output: s.object({ surfaceId: s.string() }),
});
export interface CounterApi {
  add(): Promise<number>;
  count(): Promise<number>;
  uses(): Promise<number>;
}
export const Counter = adapter<CounterApi>("counter");
export const Changed = change<{ count: number }>("changed");
export const View = viewObject("view");
