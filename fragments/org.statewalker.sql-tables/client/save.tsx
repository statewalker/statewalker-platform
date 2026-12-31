// "Save As…": the rows of the answer as a CSV or Parquet file, or the query as a .sql file, beside
// the file the view is of.

import { childUri } from "@statewalker/core.sdk";
import { openFile } from "@statewalker/core.shell.browser";
import { Button, Input, NativeSelect } from "@statewalker/core.ui.view-shadcn";
import { useRef, useState } from "react";
import { statFile, writeFile } from "./page.js";
import type { Say } from "./say.js";

export const SAVED = ["csv", "parquet", "sql"] as const;
export type Saved = (typeof SAVED)[number];

export function SaveAs(p: {
  /** The file it is saved beside. */
  uri: string;
  name: string;
  say: Say;
  bytes(kind: Saved): Promise<Uint8Array>;
  onClose(): void;
}) {
  const { say } = p;
  const [kind, setKind] = useState<Saved>("csv");
  const [name, setName] = useState(`${p.name}.csv`);
  /** The file that is there already, once it was said. */
  const [there, setThere] = useState("");
  const [state, setState] = useState<{ saving?: true; saved?: string; failed?: string }>({});
  const turn = useRef(0);
  const full = new RegExp(`\\.${kind}$`, "i").test(name.trim())
    ? name.trim()
    : `${name.trim()}.${kind}`;
  const save = async () => {
    const own = ++turn.current;
    const uri = childUri(p.uri.slice(0, p.uri.lastIndexOf("/")), full);
    setState({ saving: true });
    try {
      if (there !== uri && (await statFile(uri))) {
        setThere(uri);
        return setState({});
      }
      const bytes = await p.bytes(kind);
      await writeFile(uri, bytes);
      setThere("");
      if (own === turn.current) setState({ saved: uri });
    } catch (e) {
      if (own === turn.current) setState({ failed: (e as Error).message });
    }
  };
  return (
    <form
      className="flex flex-wrap items-center gap-2 border-b px-2 py-1 text-xs"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      onKeyDown={(e) => e.key === "Escape" && p.onClose()}
    >
      <NativeSelect
        size="sm"
        className="h-6 py-0 text-xs"
        aria-label={say("save.kind")}
        value={kind}
        onChange={(e) => {
          const next = e.currentTarget.value as Saved;
          setKind(next);
          setName(`${name.replace(/\.(csv|parquet|sql)$/i, "")}.${next}`);
          setThere("");
          setState({});
        }}
      >
        {SAVED.map((k) => (
          <option key={k} value={k}>
            {say(`save.${k}`)}
          </option>
        ))}
      </NativeSelect>
      <Input
        aria-label={say("save.name")}
        value={name}
        autoFocus
        required
        pattern="[^\/\\]*"
        className="h-7 w-48 min-w-0 px-1.5 text-xs"
        onChange={(e) => {
          setName(e.currentTarget.value);
          setThere("");
          setState({});
        }}
      />
      <Button type="submit" size="xs" disabled={state.saving || !name.trim()}>
        {there ? say("save.replace") : say("query.save")}
      </Button>
      <Button type="button" size="xs" variant="ghost" onClick={p.onClose}>
        {say("save.cancel")}
      </Button>
      <span role="status" className="min-w-0 truncate text-muted-foreground">
        {state.saving
          ? say("save.saving")
          : state.failed
            ? say("save.failed", { reason: state.failed })
            : there
              ? say("save.exists", { name: full })
              : state.saved
                ? say("save.saved")
                : null}{" "}
        {state.saved ? (
          <button
            type="button"
            className="cursor-pointer underline"
            onClick={() => void openFile(state.saved as string, { newTab: true })}
          >
            {full}
          </button>
        ) : null}
      </span>
    </form>
  );
}
