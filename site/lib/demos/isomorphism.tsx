// Isomorphism (the Runs everywhere page): the template application's hello fragment answering the
// same requests on two hosts. The left column is a run on workerd, recorded by
// scripts/record-workerd.ts; the right one runs now, on CellB in this tab, when the reader asks.
import { Badge, Button } from "@statewalker/core.ui.view-shadcn";
import { useState } from "react";
import { startTabHost } from "../tab-host.ts";
import { type Answer, EXCHANGES, runExchanges, same } from "./hello-exchanges.ts";
import recording from "./hello-workerd.json" with { type: "json" };
import { mount } from "./surfaces.tsx";

const text = (answer: Answer) => `${answer.status} ${JSON.stringify(answer.json, null, 2)}`;

type State = "idle" | "running" | "same" | "differs" | "failed";

export function isomorphism(): Promise<HTMLElement> {
  const recorded = recording.exchanges.map((e) => e.answer as Answer);

  function Demo() {
    const [live, setLive] = useState<Answer[]>();
    const [state, setState] = useState<State>("idle");
    const [line, setLine] = useState("");
    const run = async () => {
      if (state === "running") return;
      setState("running");
      setLive(undefined);
      setLine("Running…");
      const started = performance.now();
      try {
        const host = await startTabHost();
        const answers = await runExchanges((e) =>
          host.request(e.path, e.method === "POST" ? e.body : undefined, "alice", e.headers),
        );
        await host.close();
        const alike = answers.filter((a, i) => same(a, recorded[i] as Answer)).length;
        const seconds = ((performance.now() - started) / 1000).toFixed(1);
        setLive(answers);
        setState(alike === answers.length ? "same" : "differs");
        setLine(`${alike} of ${answers.length} answers the same, in ${seconds} s.`);
      } catch (e) {
        setState("failed");
        setLine(String((e as Error).message ?? e));
      }
    };
    return (
      <div className="grid gap-3" data-ready="" data-state={state}>
        <div className="flex flex-wrap items-center gap-3">
          <Button onClick={run} aria-disabled={state === "running"}>
            {live ? "Run again in this tab" : "Run in this tab"}
          </Button>
          <p
            role="status"
            className={`text-sm ${state === "failed" || state === "differs" ? "text-destructive" : ""}`}
          >
            {line}
          </p>
        </div>
        <ul className="divide-y rounded-lg border text-sm">
          {EXCHANGES.map((e, i) => {
            const mine = live?.[i];
            const theirs = recorded[i] as Answer;
            const match = mine && same(mine, theirs);
            return (
              <li key={e.label} className="grid gap-1 p-3" data-exchange={i}>
                <div className="flex items-baseline justify-between gap-3">
                  <span className="font-medium">{e.label}</span>
                  {mine ? (
                    <Badge variant={match ? "secondary" : "destructive"}>
                      {match ? "same" : "different"}
                    </Badge>
                  ) : (
                    <span className="shrink-0 text-xs text-muted-foreground">not run yet</span>
                  )}
                </div>
                <code className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                  {`${e.method} ${e.path.replace("/runtimes/alice/template", "…")}`}
                </code>
                <details className="text-xs">
                  <summary>The answers</summary>
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    <Column title="workerd (recorded)" body={text(theirs)} />
                    <Column title="CellB, this tab" body={mine ? text(mine) : "not run yet"} />
                  </div>
                </details>
              </li>
            );
          })}
        </ul>
      </div>
    );
  }
  return mount("isomorphism", () => <Demo />);
}

function Column({ title, body }: { title: string; body: string }) {
  return (
    <div className="grid min-w-0 content-start gap-1">
      <span className="font-medium">{title}</span>
      <pre className="max-h-80 overflow-auto rounded-md bg-muted p-2">{body}</pre>
    </div>
  );
}
