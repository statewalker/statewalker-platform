// The crowd ends once every item it spawned has: none waits its turn or runs.
export const Spread = {
  watch: ["children:Spread"],
  observe: (d: { get(key: string): unknown }) => {
    const kids = d.get("children:Spread") as
      | { total: number; waiting: number; running: number }
      | undefined;
    return kids && kids.total > 0 && kids.waiting + kids.running === 0 ? "done" : undefined;
  },
};
