---
description: "How an application gets its look: its brand, the named styles paper, mono, ember and aurora, dark bars and shapes, the workbench or the assistant's page, what a person may choose for themselves, and what a fragment does to follow all of it."
---

# Look and brand

An application looks like its owner's product, not like the platform. It says how in its
`application.ts`: who it is (its **brand**), what it is drawn with (a **style**), and how its page is
arranged (its **frame**). The page applies the three when it starts, without a build of its own, and
every fragment follows them without knowing them. After this page you can give an application a
customer's brand, choose the page it opens on, let its people pick a look of their own, and write
views that stay right in all of them.

![A chat and the explorer in Paper, Mono, Ember and Aurora](../diagrams/styles.png)

## The brand

**Status: today.** Two fields are enough: a title and an accent, or a title and a style. Everything
else is optional.

From `apps/template/application.ts`:

```ts
branding: {
  title: "Template",
  // every part of a customer's brand: a named style under it, their own accent, dark bars (the
  // other colours of a bar are made from these two), corners and fonts
  style: "mono",
  accent: "#0f766e",
  logo: { light: "assets/logo.svg", dark: "assets/logo-dark.svg" },
  favicon: "assets/favicon.svg",
  tokens: {
    light: { sidebar: "#12332f", "sidebar-foreground": "#e8f5f2" },
    dark: { sidebar: "#0d2522", "sidebar-foreground": "#d6ebe6" },
  },
  shape: { control: "6px", tab: "6px 6px 0 0" },
  // what a chat of this application starts with
  greeting: { en: "What are we greeting today?", fr: "Qui saluons-nous aujourd’hui ?" },
  fonts: { sans: 'ui-rounded, "SF Pro Rounded", "Segoe UI", system-ui, sans-serif' },
},
```

- **`style`** gives the colours for light and dark, the fonts and the corners at once. What the brand
  says itself goes before the style, value by value.
- **`accent`** is one colour. The page draws it as dark as white text on it needs, and lighter in the
  dark theme, so a customer's yellow is safe.
- **`tokens`** are shadcn/ui's colours by name, for light and for dark. `sidebar` and
  `sidebar-foreground` are the ground and the text of the bars; given together, the page makes the
  bars' other colours of the two. That is all dark bars beside white documents take.
- **`shape`** holds the corners, the icons' line and the width of a conversation.
- **`logo`** and **`favicon`** are files in the application's `web/assets/`.
- **`greeting`** is what a chat's page says before anything was said, in each language.

## The four styles

**Status: today.** A style is a starting point with a character, tried as a whole.

| Style | Take it for |
| --- | --- |
| `paper` | reading and writing: warm paper, a serif in documents and headings |
| `mono` | a brand with a strong colour or logo of its own: black, white, round controls |
| `ember` | tools and operations: thin lines, small corners, an orange accent |
| `aurora` | an assistant for everyone: a document sheet on a blue ground, round and soft |

Each text of each style has a contrast of at least 4.5:1 with its ground, and a test keeps it so. The
colours a brand adds are the brand's to check. The [reference](../reference/core.shell.browser.md#branding)
lists every token and shape.

## The page: workbench or assistant

**Status: today.** `frame` says how the page is arranged. The `workbench` suits those who work in
many files and panels. The `assistant` suits those who talk to an agent first: a column of names, one
conversation in the middle, and what it opens beside it.

From `apps/research/application.ts`:

```ts
frame: "assistant",
layout: [
  { command: ShowSessions.id, zone: "column" },
  { command: StartChat.id },
  { command: ShowCollections.id, place: { zone: "side", width: 340 } },
  { command: ShowExplorer.id, place: { beside: COLLECTIONS_TYPE, side: "tab" } },
  { command: ShowReports.id, place: { zone: "aside", width: 340 } },
],
```

The same fragments run in both, so moving an application from one to the other changes these lines
and nothing else. The Chat, Assistant and Research applications are arranged as assistants; Code
studio, Notes and the kitchen sink are workbenches.

## A look of one's own

**Status: today.** Each person chooses light, dark or as the system in the settings. An application may
let them choose more, and its name, logo and icon stay.

From `apps/chat/application.ts`:

```ts
branding: { title: "Chat", accent: "#0f766e", personal: { styles: true, accent: true } },
```

Leave `personal` out for a customer whose brand has to look the same for everyone.

## What a fragment does

**Status: today.** A view follows every brand when it names what a colour is for, never the colour.

- Use shadcn/ui's tokens (`bg-background`, `text-muted-foreground`, `bg-primary`). A colour of its own
  is right only where the colour is the content: a chart, a mark in a file.
- Take the corners that the style shapes: `rounded-control` for what is pressed, `rounded-row` for a
  row of a list, `rounded-message` for a message. `bg-selected` is the row that is chosen.
- Use the same classes on the bars. The page gives them the bars' colours there, dark or light.
- Bring no style, no font and no accent. They are the application's.

## The demo

```sh
cd apps/template && node scripts/run.ts serve     # a whole brand: http://localhost:8080
cd apps/chat && node scripts/run.ts serve browser # Settings > Appearance: the four styles
cd apps/chat && node scripts/run.ts styles        # 16 pictures in data/styles/
```

The kitchen sink offers the styles too, with every fragment to compare them on, and its
`node scripts/run.ts styles` takes the same pictures of its page.

## Reference

| Name | Shape | Declared in | Status |
| --- | --- | --- | --- |
| `Application.branding` | `Branding` | `packages/core.sdk/src/catalog.ts` | today |
| `Application.frame` | `"workbench"` or `"assistant"` | `packages/core.sdk/src/catalog.ts` | today |
| `STYLES`, `lookOf(brand)` | the four styles; a brand laid over its style | `packages/core.shell.browser/src/styles/index.ts` | today |
| `styleShots(runtime, act)` | the shots of a page in every style | `@statewalker/devkit.app.node/hosts` | today |
| the page's tokens, shapes and bars | tables | [core.shell.browser](../reference/core.shell.browser.md#branding) | today |
| the assistant's page | how a fragment takes part in it | [core.shell.browser](../reference/core.shell.browser.md#the-assistants-page) | today |
