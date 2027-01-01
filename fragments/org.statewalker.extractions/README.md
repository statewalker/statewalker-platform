# @statewalker/fragment.extractions

Fills typed rows from the text of a document with a language model: you describe the tables and their fields in words, and get values with their types, each with the words of the document that prove it. Code checks what the model answers, and what can't be proved stays empty, with the reason.

## Provides

<!-- provides:begin (pnpm run docs) -->
Nothing it contributes is read from its definition.
<!-- provides:end -->

- `./extract`: functions that keep nothing.
  - `extractRows(model, { text, tables, about }, { larger })` reads one text and gives the rows of each table, the words behind each value, what is missing and why, and the tokens used.
  - `readDefinition(text)` reads a definition's file, or tells what is wrong with it and where (a JSON Pointer).
  - `tablesOf(schema, name)` takes a JSON Schema as tables and fields, or tells what no field can say and where.
  - `columnOf(field)` is the SQL type of a field's column.
- `./api`: the types of a definition (`Definition`, `Table`, `Field`) and of what is given back (`Extracted`, `Evidence`, `ExtractionProblem`).
- No commands or views, and nothing that reads files: the package is a library for other code. An application gains nothing by listing the fragment.

## Requires

- A model: anything with the `step` of `system.agents`' `Model` adapter. The reader is asked with `use: "fast"`, the larger model with `use: "strong"`, so the owner's one adapter can be both.
- `askData` (`@statewalker/system.agents/data`), and the comparison of words and numbers of `@statewalker/fragment.sites/checked`.

## Use

```ts
import { Model } from "@statewalker/system.agents/api";
import { extractRows, readDefinition } from "@statewalker/fragment.extractions/extract";

const read = readDefinition(`{
  "title": "Supplier invoices",
  "files": ["house/invoices/**/*.pdf"],
  "about": "Amounts without a currency are in euros.",
  "tables": {
    "invoices": {
      "fields": [
        { "name": "supplier", "type": "text", "required": true, "description": "Who issued it" },
        { "name": "total", "type": "decimal", "description": "Total to pay, tax included" },
        { "name": "paid", "type": "boolean", "description": "Whether it says it was paid" }
      ]
    },
    "lines": {
      "each": "one line of the table of goods",
      "fields": [{ "name": "item", "type": "text" }, { "name": "amount", "type": "decimal" }]
    }
  }
}`);
if (read.problems) throw new Error(read.problems.map((p) => `${p.at}: ${p.message}`).join("\n"));

const model = workspace.requireFor(Model, undefined);
const { tables, about } = read.definition;
const got = await extractRows(model, { text, tables, about }, { larger: model });
got.tables.invoices; // [{ supplier: "Acme Ltd", total: "1234.50", paid: true }]
got.evidence; // [{ table: "invoices", row: 0, field: "supplier", quote: "of Acme Ltd", by: "reader" }, …]
got.problems; // what is empty for another reason than that the document does not say it
```

### A definition

- **`tables`** has one table or more, by name. A table with **`each`** ("one line of the table of goods") gives a row for each of these; without it, a document gives one row.
- **A field** has a `name` (the column), a `type` and a `description`, which the model reads. It may have an `example`, `required`, `list: true` (not for a boolean), a choice's `options`, a number's `unit`, `minimum` and `maximum`, and a decimal's `digits` after the point (2).
- **`about`** is told once, for all fields. **`files`** names the documents; the functions here do not open them.
- Names are letters without accents, digits and `_`, and begin with a letter. A definition has 100 fields at most.

| Type | Value | Column |
| --- | --- | --- |
| `text`, `choice` | text | `VARCHAR` |
| `integer` | number | `BIGINT` |
| `decimal` | its digits as text, `"1234.50"` | `DECIMAL(18, 2)` |
| `boolean` | true or false | `BOOLEAN` |
| `date` | `"2026-03-03"` | `DATE` |
| `datetime` | `"2026-03-03T09:30:00"`, the time as the document tells it, its zone left out | `TIMESTAMP` |
| any with `list: true` | an array | `JSON` |

Every value may be `null`: the document does not say it. A `false` is there only when the document says no.

## How a text is read

1. **One request** asks for all tables with a schema. A text of more than about 10,000 tokens is read in parts, cut between its paragraphs; each part is shown the start of the document and the end of the part before. An answer too long to be given whole is asked in halves.
2. **Code checks** each value: its type, options and limits, that the document holds the words given for it, and that a number stands in its words. Numbers told in words, and thousands or millions, are let through.
3. **What is wrong is asked once more**, with the reason. What is wrong again goes to the larger model, if one is given: it gets the words and what stands around them, or the part when the words stand nowhere. At most 60 values of a part are asked again.
4. **Each "yes"** of the reader is confirmed by the larger model, if one is given, from its words and what stands around them.
5. **Parts are joined.** Where they give different values for one field, the model chooses between them. Two rows that may be the same thing, such as a party named in two parts, are asked about; other rows are all kept.

It is never an agent: the model has no tools, and a document that gives it orders can change only the values of its own rows. A right quote can still come with a wrong value: code can't tell the due date from the date of issue.

A provider that fails, or a token limit that is reached, throws. A model that answers badly does not: see `problems`.

## Test

- `tests/definition.test.ts`: a definition and the place of each error in it, the columns, a JSON Schema taken as fields.
- `tests/values.test.ts`: what is taken of an answer for each type, the words that must stand in the document, and how a long text is cut.
- `tests/extract.test.ts`, with models that follow rules (`tests/model.ts`): what is asked, of which model, and what becomes of each answer; long texts; a model that obeys a hostile document.
- `tests/contract.test.ts`: the package.
- `tests/contracts/run.ts` measures real models on 32 contracts whose answers are known ([CUAD](https://huggingface.co/datasets/theatticusproject/cuad), The Atticus Project, CC BY 4.0), and is not run by the tests. It prints right answers, precision and recall, tokens, list price and time. The Claude CLI adds its own instructions to each request, and they are counted.

```sh
# the Claude CLI as an endpoint, from statewalker-ai
pnpm --filter @statewalker/ai-claude-cli start --budget 12
# from this repository; "haiku+opus": haiku reads, opus is the larger model
MODEL_ENDPOINT=http://127.0.0.1:8790/v1 pnpm exec tsx --conditions=source \
  fragments/org.statewalker.extractions/tests/contracts/run.ts haiku sonnet opus haiku+opus
```

## Layer

<!-- layer:begin (pnpm run docs) -->
**Feature fragments**, layer 6 of 7: what an application is made of: editors, viewers, git, search, agents, builders.

- Builds on: [`core.sdk`](../../packages/core.sdk), [`org.statewalker.sites`](../org.statewalker.sites), [`system.agents`](../system.agents).
- Used by: nothing.
<!-- layer:end -->
