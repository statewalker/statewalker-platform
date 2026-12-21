// Isomorphism (the Runs everywhere page): the template application's hello fragment answering the
// same requests on two hosts. The left column is a run on workerd, recorded by
// scripts/record-workerd.ts; the right one runs now, on CellB in this tab, when the reader asks.
import { Badge, Button } from "@statewalker/core.ui.view-shadcn";
import { useState } from "react";
import { startTabHost } from "../tab-host.ts";
import { type Answer, EXCHANGES, runExchanges, same } from "./hello-exchanges.ts";
import recording from "./hello-workerd.json" with { type: "json" };
import { mount } from "./surfaces.tsx";

const short = (answer: Answer | undefined) => {
  if (!answer) return "";
  const text = JSON.stringify(answer.json);
  return `${answer.status} ${text.length > 140 ? `${text.slice(0, 140)}…` : text}`;
};

export async function isomorphism(): Promise<HTMLElement> {
  const recorded = recording.exchanges.map((e) => e.answer as Answer);

  function Demo() {
    const [live, setLive] = useState<Answer[]>();
    const [state, setState] = useState<"idle" | "running" | "same" | "differs">("idle");
    const run = async () => {
      setState("running");
      const host = await startTabHost();
      const answers = await runExchanges((e) =>
        host.request(e.path, e.method === "POST" ? e.body : undefined, "alice", e.headers),
      );
      await host.close();
      setLive(answers);
      setState(answers.every((a, i) => same(a, recorded[i] as Answer)) ? "same" : "differs");
    };
    return (
      <div className="grid gap-3" data-ready="" data-state={state}>
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={run} disabled={state === "running"}>
            Run in this tab
          </Button>
          {state === "same" && <Badge>Every answer the same</Badge>}
          {state === "differs" && <Badge variant="destructive">Some answers differ</Badge>}
        </div>
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-left text-xs">
            <thead className="bg-muted">
              <tr>
                <th className="p-2 font-medium">Request</th>
                <th className="p-2 font-medium">workerd (recorded)</th>
                <th className="p-2 font-medium">CellB, this tab</th>
              </tr>
            </thead>
            <tbody>
              {EXCHANGES.map((e, i) => {
                const mine = live?.[i];
                const match = mine && same(mine, recorded[i] as Answer);
                return (
                  <tr key={e.label} className="border-t align-top" data-exchange={i}>
                    <td className="p-2">
                      <div className="font-medium">{e.label}</div>
                      <code className="text-muted-foreground">{`${e.method} ${e.path.replace("/runtimes/alice/template", "…")}`}</code>
                    </td>
                    <td className="p-2 font-mono break-all">{short(recorded[i])}</td>
                    <td className="p-2 font-mono break-all">
                      {mine ? (
                        <>
                          <span className={match ? "" : "text-destructive"}>
                            {match ? "same" : short(mine)}
                          </span>
                        </>
                      ) : (
                        <span className="text-muted-foreground">not run yet</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    );
  }
  return mount("isomorphism", <Demo />);
}
