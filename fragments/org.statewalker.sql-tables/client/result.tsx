// What a query answered, where a call of it shows its answer: the query, the files, and the rows.

import { openFile, useModel } from "@statewalker/core.shell.browser";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import type { SqlAnswer } from "../src/api.js";
import { nameIn } from "../src/engine/kinds.js";
import { TEXTS, type TextKey } from "../src/texts.js";
import { HEIGHT, Rows } from "./rows.js";
import type { Say } from "./say.js";

interface Model {
  args?: { files: string[]; sql?: string };
  result?: SqlAnswer;
  labels?: Partial<Record<TextKey, string>>;
}

/** The most rows in sight at once: the others are scrolled to. */
const IN_SIGHT = 12;

export default function SqlResult({ client, surfaceId }: ComponentProps) {
  const { args, result, labels } = useModel(client, surfaceId) as Model;
  if (!args || !result) return null;
  const say: Say = (key, params = {}) =>
    (labels?.[key] ?? TEXTS[key]).replace(/\{(\w+)\}/g, (_, name) => String(params[name] ?? ""));
  const count = result.rows.length;
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      {/* biome-ignore lint/a11y/useSemanticElements: a code block with a name */}
      <pre
        // biome-ignore lint/a11y/noNoninteractiveTabindex: scrolled with the keys
        tabIndex={0}
        role="group"
        aria-label={say("query.title")}
        className="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted px-2 py-1.5 font-mono text-xs"
      >
        {result.sql ?? args.sql}
      </pre>
      <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
        {args.files.map((uri) => (
          <button
            key={uri}
            type="button"
            className="underline-offset-2 hover:text-foreground hover:underline"
            onClick={() => void openFile(uri)}
          >
            {nameIn(uri)}
          </button>
        ))}
        <span>
          {count
            ? say(result.more ? "answer.more" : "answer.count", { count: count.toLocaleString() })
            : say("answer.none")}
        </span>
      </p>
      {count ? (
        // its header, its rows, and room for the bar below them
        <div className="flex min-w-0" style={{ height: (Math.min(count, IN_SIGHT) + 2) * HEIGHT }}>
          <Rows answer={result} label={say("answer.title")} />
        </div>
      ) : null}
    </div>
  );
}
