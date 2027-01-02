// The command that takes words and areas out of a PDF.

import { type ArgsOf, command, nameOf } from "@statewalker/core.sdk";
import { RedactPdf } from "./api.js";
import { folderFor, type Pdf, pdfsAt, Refusing, run } from "./files.js";
import { Words } from "./found.js";
import type { Match, Report, Task } from "./job.js";
import { answering, asking, cancelled, makeFile, selected, stemOf } from "./making.js";

type Redaction = Extract<Task, { do: "redact" }>;
/** The most places a person is shown to choose from. */
const SHOWN = 300;

const redact = command(
  RedactPdf,
  answering(RedactPdf, async (ctx, input: ArgsOf<typeof RedactPdf>) => {
    const { file, areas = [], whole = false, matches, look, name, folder, choose } = input;
    const [pdf] = (await pdfsAt(ctx, [file ?? ((await selected(ctx))[0] as string)])) as [Pdf];

    const find = async (words: string[], whole: boolean) => {
      let found: Report | undefined;
      const task: Redaction = { do: "redact", words, whole, areas: [], look: true };
      await run(ctx, [pdf], task, async ({ report }) => {
        found = report;
      });
      return found as Report;
    };
    /** What is said of the words, as the command answers it. */
    const told = ({ found, missing, unread, pictures }: Report, words: string[]) => ({
      found,
      ...(missing.length ? { missing: missing.map((i) => words[i] as string) } : {}),
      ...(unread ? { unread } : {}),
      ...(pictures ? { pictures } : {}),
    });

    const make = async (task: Omit<Redaction, "do">, named?: string) => {
      const { words, whole } = task;
      if (!words.length && !areas.length) throw new Refusing("nothing-said");
      const own = await ctx.t("redacted", "{name}, blacked out", {
        // the name may say it too
        name: new Words(words, whole).without(pdf.short, "…"),
      });
      const into = await folderFor(ctx, pdf, folder);
      const made = await makeFile(
        ctx,
        [pdf],
        { do: "redact", ...task },
        into,
        stemOf(named) || own,
        async ({ uri, report }) => {
          const said = [await ctx.t("redact.made", "{name} is made", { name: nameOf(uri) })];
          const { missing = [], unread = "", pictures = "" } = report ?? {};
          if (missing.length)
            said.push(
              await ctx.t("redact.missing", "Not found: {words}", {
                words: missing.map((i) => words[i]).join(", "),
              }),
            );
          if (words.length && unread)
            said.push(
              await ctx.t(
                "redact.unread",
                "Look at these pages: words in their pictures or special fonts were not seen: {pages}",
                { pages: unread },
              ),
            );
          if (pictures)
            said.push(
              await ctx.t("redact.pictures", "Pages that became pictures: {pages}", {
                pages: pictures,
              }),
            );
          // what may still be read in the new file is no success
          const doubt = missing.length > 0 || (words.length > 0 && !!unread);
          return { text: said.join(". "), ...(doubt && { level: "warning" as const }) };
        },
      );
      const { uri, pages, report } = made;
      return { uri, pages, ...(report ? told(report, words) : {}) };
    };

    const words = (input.words ?? []).map((word) => word.trim()).filter(Boolean);
    if (look) {
      if (!words.length) throw new Refusing("nothing-said");
      const report = await find(words, whole);
      return {
        ...told(report, words),
        matches: report.matches.map((m) => ({ ...m, word: words[m.word] as string })),
      };
    }
    if (!choose) return make({ words, whole, areas, ...(matches ? { matches } : {}) }, name);

    /** The words of the first dialog, and where they are, when the person wants to choose. */
    let asked: { words: string[]; whole: boolean; name?: string; report?: Report } | undefined;
    const made = await asking(
      ctx,
      RedactPdf,
      {
        title: await ctx.t("redact.title", "Black Out in a PDF"),
        message: areas.length
          ? await ctx.t("redact.areas", "{name}, areas marked: {count}", {
              name: pdf.name,
              count: areas.length,
            })
          : pdf.name,
        ok: await ctx.t("redact.ok", "Black Out"),
        inputs: [
          {
            name: "words",
            label: await ctx.t("redact.words", "Words to take out, one or a phrase a line"),
            type: "multiline",
            value: words.join("\n"),
            help: await ctx.t(
              "redact.words.help",
              "They go from the pages, the bookmarks and the properties of the new file. In scanned pages they are not seen.",
            ),
          },
          {
            name: "whole",
            label: await ctx.t("redact.whole", "Whole words only"),
            type: "checkbox",
            value: whole,
          },
          {
            name: "pick",
            label: await ctx.t("redact.pick", "Show me each place first"),
            type: "checkbox",
            value: false,
          },
          {
            name: "name",
            label: await ctx.t("name", "Name"),
            value: stemOf(name) ?? "",
            // it is not known yet which words of the name go
            placeholder: await ctx.t("redacted", "{name}, blacked out", { name: pdf.short }),
          },
        ],
      },
      async (values) => {
        const words = (values.words ?? "")
          .split("\n")
          .map((word) => word.trim())
          .filter(Boolean);
        const whole = values.whole === "true";
        if (values.pick !== "true" || !words.length)
          return make({ words, whole, areas }, values.name);
        const report = await find(words, whole);
        if (!report.found)
          throw new Refusing("nothing-found", { file: pdf.name, unread: report.unread });
        asked = { words, whole, name: values.name, report };
        return undefined;
      },
    );
    if (made || !asked?.report) return made ?? cancelled;

    const { report, words: chosen, whole: entire, name: called } = asked;
    const line = ({ number, page, text }: Match) => `${number} (${page}): ${text}`;
    const places = report.matches.slice(0, SHOWN);
    const picked = await asking(
      ctx,
      RedactPdf,
      {
        title: await ctx.t("redact.places", "Places to Black Out"),
        message: await ctx.t("redact.places.found", "{name}: found {count} times", {
          name: pdf.name,
          count: report.found,
        }),
        ok: await ctx.t("redact.ok", "Black Out"),
        inputs: [
          {
            name: "places",
            label: await ctx.t("redact.places.list", "Each place, its page in brackets"),
            type: "multiline",
            value: places.map(line).join("\n"),
            help: [
              await ctx.t("redact.places.stay", "A place whose line you delete stays readable."),
              report.found > places.length
                ? await ctx.t(
                    "redact.places.more",
                    "The list has an end: {count} more places are blacked out too.",
                    { count: report.found - places.length },
                  )
                : "",
            ]
              .filter(Boolean)
              .join(" "),
          },
        ],
      },
      async ({ places: left = "" }) => {
        const kept = new Set(left.split("\n").map((l) => Number.parseInt(l, 10)));
        const numbers = Array.from({ length: report.found }, (_, i) => i + 1).filter(
          (n) => n > places.length || kept.has(n),
        );
        if (!numbers.length && !areas.length) throw new Refusing("none-left");
        return make({ words: chosen, whole: entire, areas, matches: numbers }, called);
      },
    );
    return picked ?? cancelled;
  }),
);

export const redactCommands = () => [redact];
