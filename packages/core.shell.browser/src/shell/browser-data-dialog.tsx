// "Data kept in this browser": how much this address keeps here, grouped by what clearing it
// costs, how to protect it, and a copy of the files (statewalker/sandclaw's browser-data
// prototype). Drawn by the page alone: only it can read this browser, and none of it is the
// runtime's to know.

import { Alert, AlertDescription, Button, Icon, Progress } from "@statewalker/core.ui.view-shadcn";
import { useContext, useEffect, useState } from "react";
import {
  type BrowserData,
  copyBrowserFiles,
  type DataPart,
  measureBrowserData,
  type PartKind,
  protectBrowserData,
  type Recovery,
} from "./browser-data.js";
import { Dialog } from "./dialog.js";
import { PageTexts, useT } from "./workbench.js";

const PARTS: Record<PartKind, [title: string, cost: string]> = {
  files: ["Files", "The files of storages kept in this browser. Lost, unless you saved a copy."],
  applications: [
    "Applications",
    "What applications that run in this tab store: their documents, settings and history. Lost.",
  ],
  settings: ["Page settings", "Layouts and what the page remembers. Back to the defaults."],
  other: [
    "Other data",
    "What applications keep on their own, such as sharing keys, and the browser's own files. May be lost.",
  ],
  folders: ["Access to your folders", "The files stay on your disk. You pick each folder again."],
  passkeys: ["Vault passkeys", "The vault asks for its password again."],
};

const GROUPS: [Recovery, string][] = [
  ["lost", "Lost if the browser clears it"],
  ["again", "Comes back once you give it again"],
];

const UNITS = ["byte", "kilobyte", "megabyte", "gigabyte", "terabyte"] as const;

/** "352 MB", "1.5 GB", in the page's language: one decimal below 10. */
export function sizeText(bytes: number, locale: string): string {
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit++;
  }
  return new Intl.NumberFormat(locale, {
    style: "unit",
    unit: UNITS[unit],
    unitDisplay: "short",
    maximumFractionDigits: unit > 0 && value < 10 ? 1 : 0,
  }).format(value);
}

type Picker = (o: { mode: "readwrite" }) => Promise<FileSystemDirectoryHandle>;
const picker = () => (window as unknown as { showDirectoryPicker?: Picker }).showDirectoryPicker;

export function BrowserDataDialog({ onClose }: { onClose(): void }) {
  const t = useT();
  const { locale } = useContext(PageTexts);
  const [data, setData] = useState<BrowserData>();
  const [refused, setRefused] = useState(false);
  const [busy, setBusy] = useState<"protect" | "copy">();
  const [copied, setCopied] = useState<{ folder: string; files: number } | { error: string }>();
  useEffect(() => {
    let shown = true;
    void measureBrowserData().then((d) => shown && setData(d));
    return () => {
      shown = false;
    };
  }, []);

  const size = (bytes: number) => sizeText(bytes, locale);
  const protect = async () => {
    setBusy("protect");
    const persisted = await protectBrowserData();
    setRefused(!persisted);
    setData((d) => (d ? { ...d, persisted } : d));
    setBusy(undefined);
  };
  const copy = async () => {
    const pick = picker();
    if (!pick) return;
    setBusy("copy");
    try {
      setCopied(await copyBrowserFiles(await pick.call(window, { mode: "readwrite" })));
    } catch (e) {
      // the person closed the picker: nothing to say
      if ((e as Error).name !== "AbortError") setCopied({ error: (e as Error).message });
    }
    setBusy(undefined);
  };

  const hasFiles = data?.parts.some((p) => p.kind === "files");
  const full = data?.quota ? data.used / data.quota : 0;
  return (
    <Dialog
      title={t("browserData.title", "Data Kept in This Browser")}
      description={t(
        "browserData.about",
        "Everything opened from this address shares this space. Data on a server or in your own folders is not counted.",
      )}
      onEscape={onClose}
      footer={
        <Button data-primary variant="outline" onClick={onClose}>
          {t("browserData.close", "Close")}
        </Button>
      }
    >
      {data ? (
        <div className="-mx-1 grid max-h-[60dvh] gap-4 overflow-y-auto px-1 text-sm">
          <div className="grid gap-1.5">
            <p className="flex flex-wrap items-baseline justify-between gap-x-3">
              <span className="font-medium">
                {t("browserData.used", "{size} used", { size: size(data.used) })}
              </span>
              {data.quota ? (
                <span className="text-xs text-muted-foreground">
                  {t("browserData.quota", "of about {size} this browser allows", {
                    size: size(data.quota),
                  })}
                </span>
              ) : null}
            </p>
            {data.quota ? <Progress aria-hidden value={Math.min(100, 100 * full)} /> : null}
            {full > 0.8 ? (
              <Alert variant="destructive">
                <Icon name="alert" />
                <AlertDescription>
                  {t(
                    "browserData.full",
                    "This browser is nearly full, and may clear this data. Delete files you no longer need.",
                  )}
                </AlertDescription>
              </Alert>
            ) : null}
          </div>
          {GROUPS.map(([recovery, title]) => {
            const parts = data.parts.filter((p) => p.recovery === recovery);
            return parts.length ? (
              <section key={recovery} className="grid gap-2">
                <h3 className="text-xs font-medium text-muted-foreground">
                  {t(`browserData.group.${recovery}`, title)}
                </h3>
                <ul className="grid gap-2">
                  {parts.map((part) => (
                    <Part key={part.kind} part={part} size={size} />
                  ))}
                </ul>
              </section>
            ) : null;
          })}
          {data.persisted === undefined ? null : (
            <section className="grid justify-items-start gap-2 border-t pt-4">
              <h3 className="font-semibold">
                {t("browserData.protect.title", "Protect from automatic clearing")}
              </h3>
              <p role="status" className="text-muted-foreground">
                {data.persisted
                  ? t(
                      "browserData.protect.on",
                      "Protected: this browser won't clear this data on its own. Clearing site data by hand still deletes it.",
                    )
                  : refused
                    ? t(
                        "browserData.protect.refused",
                        "The browser said no. It decides by itself, and says yes more easily to a site you use often or install. Until then, keep a copy of your files.",
                      )
                    : t(
                        "browserData.protect.off",
                        "When the disk runs low, a browser may clear a site's data without asking.",
                      )}
              </p>
              {data.persisted ? null : (
                <Button size="sm" variant="outline" disabled={!!busy} onClick={protect}>
                  {refused
                    ? t("browserData.protect.again", "Ask Again")
                    : t("browserData.protect.ask", "Protect This Data")}
                </Button>
              )}
            </section>
          )}
          {hasFiles && picker() ? (
            <section className="grid justify-items-start gap-2 border-t pt-4">
              <h3 className="font-semibold">{t("browserData.copy.title", "Keep a copy")}</h3>
              <p role="status" className="text-muted-foreground">
                {!copied
                  ? t(
                      "browserData.copy.about",
                      "Saves the files kept in this browser into a new folder on your disk.",
                    )
                  : "error" in copied
                    ? t("browserData.copy.failed", "The copy stopped: {message}", {
                        message: copied.error,
                      })
                    : t("browserData.copy.done", "Files saved in {folder}: {files}", copied)}
              </p>
              <Button size="sm" variant="outline" disabled={!!busy} onClick={copy}>
                <Icon name="download" />
                {t("browserData.copy.save", "Save a Copy…")}
              </Button>
            </section>
          ) : null}
        </div>
      ) : (
        <p role="status" className="text-sm text-muted-foreground">
          {t("browserData.measuring", "Measuring…")}
        </p>
      )}
    </Dialog>
  );
}

function Part({ part, size }: { part: DataPart; size(bytes: number): string }) {
  const t = useT();
  const { locale } = useContext(PageTexts);
  const [title, cost] = PARTS[part.kind];
  return (
    <li data-part={part.kind}>
      <p className="flex flex-wrap justify-between gap-x-3">
        <span className="font-medium">{t(`browserData.${part.kind}.title`, title)}</span>
        <span className="tabular-nums">
          {part.count === undefined
            ? size(part.bytes)
            : new Intl.NumberFormat(locale).format(part.count)}
        </span>
      </p>
      <p className="text-xs text-muted-foreground">{t(`browserData.${part.kind}.cost`, cost)}</p>
    </li>
  );
}
