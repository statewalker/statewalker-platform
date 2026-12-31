// A value meant to be copied (a share link, a command to run): the page's A2UI type `CopyText`
// draws it, and so do client halves whose value never reaches their view's data (an Invite).

import { Button, Icon } from "@statewalker/core.ui.view-shadcn";
import { useEffect, useState } from "react";

export interface CopyValueProps {
  text: string;
  /** What it is, for a screen reader: "Copy <label>". */
  label?: string;
  /** It is an address to open too, in a tab of its own (an invitation is only given away). */
  opens?: boolean;
  /** The button's words, in the interface language; English by default. */
  words?: { copy: string; copied: string };
}

const ENGLISH = { copy: "Copy", copied: "Copied" };

/** The value, wrapping anywhere, and a Copy button that puts it on the clipboard and says so for a
 * moment, only once it is there. */
export function CopyValue({ text, label = "", opens = false, words = ENGLISH }: CopyValueProps) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const t = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(t);
  }, [copied]);
  if (!text) return null;
  return (
    <div data-fragment="" className="flex min-w-0 items-start gap-2" data-slot="copy-text">
      <code className="min-w-0 flex-1 rounded-md bg-muted px-2 py-1 font-mono text-xs [overflow-wrap:anywhere]">
        {opens && /^https?:/.test(text) ? (
          <a className="underline" href={text} target="_blank" rel="noreferrer">
            {text}
          </a>
        ) : (
          text
        )}
      </code>
      <Button
        type="button"
        size="sm"
        variant="outline"
        aria-label={copied ? words.copied : `${words.copy} ${label}`.trim()}
        onClick={() =>
          void navigator.clipboard?.writeText(text).then(
            () => setCopied(true),
            () => undefined,
          )
        }
      >
        <Icon name={copied ? "check" : "copy"} />
        {copied ? words.copied : words.copy}
      </Button>
    </div>
  );
}
