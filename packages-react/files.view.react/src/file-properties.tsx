// A file's properties as a card: its name and URI, then its kind, size, modification time, MIME
// type, the editor it opens in and the storage keeping it (all text, in the interface language,
// as the host gives them), and the buttons Open, Copy Path and Reveal in Explorer.
import { Button } from "@statewalker/ui.view.shadcn";
import { englishLabel, type Label } from "./labels.js";

/** What the properties show of an entry (all text, formatted by the host). */
export interface FilePropertiesInfo {
  readonly uri: string;
  readonly name: string;
  readonly kind: string;
  readonly size: string;
  readonly modified: string;
  readonly type: string;
  readonly editor: string;
  readonly storage: string;
}

export interface FilePropertiesProps {
  readonly file: FilePropertiesInfo;
  /** The texts in the interface language; English by default. */
  readonly label?: Label;
  readonly onOpen?: () => void;
  readonly onCopyPath?: () => void;
  readonly onReveal?: () => void;
}

const ROWS = [
  { id: "kind", key: "properties.kind", english: "Kind" },
  { id: "size", key: "properties.size", english: "Size" },
  { id: "modified", key: "properties.modified", english: "Modified" },
  { id: "type", key: "properties.type", english: "MIME type" },
  { id: "editor", key: "properties.editor", english: "Opens in" },
  { id: "storage", key: "properties.storage", english: "Storage" },
] as const;

export function FileProperties(props: FilePropertiesProps) {
  const { file } = props;
  const label = props.label ?? englishLabel;
  const actions = [
    { id: "open", text: label("properties.open", {}, "Open"), run: props.onOpen },
    {
      id: "copy-path",
      text: label("properties.copy-path", {}, "Copy Path"),
      run: props.onCopyPath,
    },
    {
      id: "reveal",
      text: label("properties.reveal", {}, "Reveal in Explorer"),
      run: props.onReveal,
    },
  ];
  return (
    <div data-file-properties={file.uri} className="flex flex-col gap-2 text-sm">
      <div className="text-base font-semibold break-all">{file.name}</div>
      {file.uri && <div className="text-xs text-muted-foreground break-all">{file.uri}</div>}
      <div className="flex flex-col gap-1 rounded-lg border bg-card p-3 text-card-foreground">
        {ROWS.map((row) => (
          <div key={row.id} data-property={row.id} className="flex flex-wrap items-baseline gap-2">
            <span className="min-w-[5.5rem] text-xs text-muted-foreground">
              {label(row.key, {}, row.english)}
            </span>
            <span className="text-[13px] break-all">{file[row.id]}</span>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        {actions.map((action) => (
          <Button
            key={action.id}
            type="button"
            variant="outline"
            size="sm"
            data-action={action.id}
            disabled={!file.uri || !action.run}
            onClick={() => action.run?.()}
          >
            {action.text}
          </Button>
        ))}
      </div>
    </div>
  );
}
