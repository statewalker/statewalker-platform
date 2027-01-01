// The parts of a page, drawn with the platform's own components. All that comes from data is text.

import { Chart, openFile } from "@statewalker/core.shell.browser";
import {
  Alert,
  AlertDescription,
  Card,
  cn,
  Label,
  NativeSelect,
  NativeSelectOption,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@statewalker/core.ui.view-shadcn";
import { run } from "@statewalker/fragment.sql-tables/page-engine";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { useId, useMemo } from "react";
import { type Block, type BlockOf, OpenPage } from "../src/api.js";
import { placeOf } from "../src/links.js";
import { chartSpec } from "../src/page.js";
import type { Say } from "../src/texts.js";
import { Entry, Form, Pages } from "./entries.js";

interface Drawn extends ComponentProps {
  uri: string;
  blocks: readonly Block[];
  say: Say;
  choose(name: string, value: string): void;
  /** Whether the member may run the actions of the page's project. */
  writes: boolean;
  /** The page is being read or asked. */
  busy: boolean;
  /** The turn of its queries that is shown, and the last one that began. */
  shown: number;
  asked(): number;
}

/** Numbers that follow each other stand in a row, and so does what gives the queries values. */
const ROW: Partial<Record<Block["type"], string>> = {
  number: "number",
  choice: "control",
  input: "control",
};
function grouped(blocks: readonly Block[]): Block[][] {
  const groups: Block[][] = [];
  for (const block of blocks) {
    const last = groups.at(-1);
    const row = ROW[block.type];
    if (row && last?.[0] && ROW[last[0].type] === row && !("title" in block)) last.push(block);
    else groups.push([block]);
  }
  return groups;
}

export function Blocks({ blocks, ...p }: Drawn) {
  const forms = new Map<string, number>();
  /** A form's key: the same form of another row, as its first hidden field says, is another one. */
  const keyOf = ({ action, line, fields }: BlockOf<"form">) => {
    const hidden = fields.find((f) => f.kind === "hidden")?.value;
    const key = JSON.stringify([action, line, hidden]);
    const nth = forms.get(key) ?? 0;
    forms.set(key, nth + 1);
    return `form ${key} ${nth}`;
  };
  return grouped(blocks).map((group, i) => {
    const [block] = group as [Block];
    if (block.type === "number")
      return (
        <section key={i} className="flex flex-col gap-2">
          <Titled title={block.title} />
          <div className="grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-3">
            {(group as BlockOf<"number">[])
              .flatMap((b) => b.numbers)
              .map((n, j) => (
                <Num key={j} {...n} />
              ))}
          </div>
        </section>
      );
    if (block.type === "choice" || block.type === "input")
      return (
        // by its name: a field keeps its place and its focus when what is above it changes
        <div key={`control ${block.name}`} className="flex flex-wrap gap-4">
          {(group as (BlockOf<"choice"> | BlockOf<"input">)[]).map((b) =>
            b.type === "choice" ? (
              <Choice key={b.name} block={b} choose={p.choose} />
            ) : (
              <Entry key={b.name} block={b} choose={p.choose} />
            ),
          )}
        </div>
      );
    if (block.type === "form")
      return (
        <Form
          key={keyOf(block)}
          block={block}
          busy={p.busy}
          shown={p.shown}
          asked={p.asked}
          say={p.say}
          writes={p.writes}
        />
      );
    return <One key={i} {...p} block={block} />;
  });
}

const Titled = ({ title }: { title?: string | undefined }) =>
  title ? <h3 className="font-medium text-sm">{title}</h3> : null;

const NUMBERS = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 });
// a small one keeps what it says: 0.004 is not 0
const SMALL = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 3 });
const shownNumber = (value: number) => (Math.abs(value) < 1 ? SMALL : NUMBERS).format(value);
function Num({ title, value, unit, contents }: BlockOf<"number">["numbers"][number]) {
  return (
    <Card className="gap-1 px-4 py-3 shadow-none">
      {title ? <div className="text-muted-foreground text-xs">{title}</div> : null}
      <div className="font-semibold text-2xl tabular-nums tracking-tight [overflow-wrap:anywhere]">
        <span>
          {typeof value === "number" ? shownNumber(value) : value === null ? "–" : String(value)}
        </span>
        {unit ? (
          <span className="ms-1 font-normal text-base text-muted-foreground">{unit}</span>
        ) : null}
      </div>
      {contents ? <div className="text-muted-foreground text-xs">{contents}</div> : null}
    </Card>
  );
}

function Choice({ block, choose }: { block: BlockOf<"choice">; choose: Drawn["choose"] }) {
  const id = useId();
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <Label htmlFor={id}>{block.label}</Label>
      <NativeSelect
        id={id}
        size="sm"
        className="max-w-72"
        value={String(block.value)}
        disabled={!block.options.length}
        onChange={(e) => choose(block.name, e.currentTarget.value)}
      >
        {block.options.map((o) => (
          <NativeSelectOption key={String(o.value)} value={String(o.value)}>
            {o.label}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </div>
  );
}

function One({
  block,
  uri,
  say,
  choose,
  writes: _,
  ...props
}: Omit<Drawn, "blocks"> & { block: Block }) {
  switch (block.type) {
    case "title": {
      const Tag = `h${block.level + 1}` as "h2";
      return (
        <Tag
          className={cn(
            "font-semibold tracking-tight [overflow-wrap:anywhere]",
            ["text-2xl", "text-xl", "text-base"][block.level - 1],
          )}
        >
          {block.text}
        </Tag>
      );
    }
    case "text":
      return (
        <section className="flex max-w-prose flex-col gap-2 text-sm leading-relaxed [overflow-wrap:anywhere]">
          <Titled title={block.title} />
          {block.paragraphs.map((text, i) => (
            <p key={i} className="whitespace-pre-line">
              {text}
            </p>
          ))}
        </section>
      );
    case "link":
      return (
        <section className="flex flex-col gap-2 text-sm">
          <Titled title={block.title} />
          <ul className="flex flex-col gap-1.5">
            {block.links.map((l, i) => (
              <li key={i} className="[overflow-wrap:anywhere]">
                <Linked uri={uri} link={l.link} title={l.title} />
                {l.contents ? <span className="text-muted-foreground"> {l.contents}</span> : null}
              </li>
            ))}
          </ul>
        </section>
      );
    case "chart":
      return block.rows.length ? (
        <Charted {...props} block={block} say={say} />
      ) : (
        <Rows block={block} say={say} />
      );
    case "pages":
      return <Pages block={block} say={say} choose={choose} />;
    case "table":
      return <Rows block={block} say={say} />;
    case "problem":
      return (
        <Alert variant="destructive">
          <AlertDescription className="whitespace-pre-wrap [overflow-wrap:anywhere]">
            {say("view.line", { line: block.line })}: {block.message}
          </AlertDescription>
        </Alert>
      );
    default:
      return null;
  }
}

/** A link, or its text alone where it leads nowhere it may. */
function Linked({ uri, link, title }: { uri: string; link: string; title: string }) {
  const place = placeOf(uri, link);
  const look = "text-primary underline underline-offset-4";
  if (!place) return title;
  if ("href" in place)
    return (
      <a className={look} href={place.href} target="_blank" rel="noopener noreferrer">
        {title}
      </a>
    );
  const { file } = place;
  const open = () =>
    /\.sql$/i.test(file)
      ? // one that is not there is said as for any file
        run(OpenPage, { file }).catch(() => openFile(file))
      : openFile(file);
  return (
    <button
      type="button"
      className={cn(look, "cursor-pointer text-start")}
      onClick={() => void open()}
    >
      {title}
    </button>
  );
}

function Charted({ block, say, ...props }: ComponentProps & { block: BlockOf<"chart">; say: Say }) {
  const spec = useMemo(() => chartSpec(block), [block]);
  return (
    <section className="min-w-0">
      <Chart {...props} props={{ spec }} />
      <More block={block} say={say} />
    </section>
  );
}

const More = ({ block, say }: { block: BlockOf<"table"> | BlockOf<"chart">; say: Say }) =>
  block.more ? (
    <p className="pt-1.5 text-muted-foreground text-xs">
      {say("view.more", { count: block.rows.length.toLocaleString() })}
    </p>
  ) : null;

const shown = (value: unknown) =>
  value === null || value === undefined
    ? "–"
    : typeof value === "number"
      ? // its digits as they are, for a year is a number too, without what adding up leaves
        String(Number(value.toPrecision(15)))
      : typeof value === "object"
        ? JSON.stringify(value)
        : String(value);

function Rows({ block, say }: { block: BlockOf<"table"> | BlockOf<"chart">; say: Say }) {
  const { title, columns, rows } = block;
  const id = useId();
  const numbers = columns.map((c) => c.type === "number");
  return (
    <section className="flex min-w-0 flex-col gap-2">
      {title ? (
        <h3 id={id} className="font-medium text-sm">
          {title}
        </h3>
      ) : null}
      {rows.length ? (
        <>
          <div className="max-h-96 overflow-auto rounded-md border [&_[data-slot=table-container]]:overflow-visible">
            <Table {...(title && { "aria-labelledby": id })}>
              <TableHeader className="sticky top-0 bg-background">
                <TableRow>
                  {columns.map((c, i) => (
                    <TableHead key={i} className={cn("h-8", numbers[i] && "text-end")}>
                      {c.name}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((row, i) => (
                  <TableRow key={i}>
                    {row.map((value, j) => (
                      <TableCell
                        key={j}
                        className={cn(
                          "max-w-96 truncate py-1.5",
                          numbers[j] && "text-end tabular-nums",
                        )}
                        title={shown(value)}
                      >
                        {shown(value)}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
          <More block={block} say={say} />
        </>
      ) : (
        <p className="text-muted-foreground text-sm">{say("view.norows")}</p>
      )}
    </section>
  );
}
