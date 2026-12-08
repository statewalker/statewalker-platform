// What a fresh Browser Storage holds, as the Theia prototype seeds it (welcome.md, notes, docs,
// media), plus a TypeScript file and a JSON file for the text editor. The PNG is made here (a
// gradient, RGBA, stored deflate blocks), so the seed needs no binary fixture.

/** Seed content by path inside the mount: text is written as UTF-8, bytes as they are. */
export type Seed = Readonly<Record<string, string | Uint8Array>>;

const LOGO_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="240" height="120" viewBox="0 0 240 120">
  <rect width="240" height="120" rx="16" fill="#007acc"/>
  <circle cx="60" cy="60" r="32" fill="#fff" opacity="0.9"/>
  <text x="108" y="72" font-family="sans-serif" font-size="32" fill="#fff">Files</text>
</svg>
`;

export function seed(): Seed {
  return {
    "/welcome.md": [
      "# Welcome",
      "",
      "A file browser and editors running entirely in the browser, on the StateWalker platform.",
      "",
      "## Getting started",
      "",
      "Open a file from the Explorer, edit it, and save with Ctrl+S.",
      "",
      "## Files",
      "",
      "Browser Storage keeps its files in the browser's private storage (OPFS); Temporary keeps",
      "them in memory until the page reloads. Right-click an entry for its commands.",
      "",
      "## Markdown",
      "",
      "Use *Markdown: Open Preview to the Side* and *Markdown: Show Outline*.",
      "",
    ].join("\n"),
    "/notes/ideas.md": [
      "# Ideas",
      "",
      "- A shell for the mesh",
      "- Components installed at runtime",
      "",
      "Plain line",
      "",
      "Another line",
      "",
    ].join("\n"),
    "/docs/cheatsheet.md": [
      "# Cheatsheet",
      "",
      "| Syntax | Result |",
      "|---|---|",
      "| `**bold**` | **bold** |",
      "| `_italic_` | _italic_ |",
      "| `[link](https://example.com)` | [link](https://example.com) |",
      "",
      "```js",
      "# not a heading",
      "```",
      "",
    ].join("\n"),
    "/media/gradient.png": gradientPng(320, 200),
    "/media/logo.svg": LOGO_SVG,
    "/src/hello.ts": [
      "/** Greets someone. */",
      "export function hello(name: string): string {",
      // biome-ignore lint/suspicious/noTemplateCurlyInString: the seeded file's own template string
      "  return `Hello, ${name}!`;",
      "}",
      "",
      'console.log(hello("files"));',
      "",
    ].join("\n"),
    "/data/sample.json": `${JSON.stringify(
      {
        name: "sample",
        items: [
          { id: 1, title: "First" },
          { id: 2, title: "Second" },
        ],
      },
      null,
      2,
    )}\n`,
  };
}

/** A `width` × `height` RGBA PNG of a red-to-green gradient over blue. */
export function gradientPng(width: number, height: number): Uint8Array {
  const stride = 1 + width * 4;
  const raw = new Uint8Array(stride * height);
  for (let y = 0; y < height; y++) {
    raw[y * stride] = 0;
    for (let x = 0; x < width; x++) {
      const at = y * stride + 1 + x * 4;
      raw[at] = Math.round((x / (width - 1)) * 255);
      raw[at + 1] = Math.round((y / (height - 1)) * 255);
      raw[at + 2] = 160;
      raw[at + 3] = 255;
    }
  }
  const header = new Uint8Array(13);
  const view = new DataView(header.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  header.set([8, 6, 0, 0, 0], 8);
  return concat([
    new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", header),
    chunk("IDAT", zlibStored(raw)),
    chunk("IEND", new Uint8Array()),
  ]);
}

function zlibStored(data: Uint8Array): Uint8Array {
  const parts: Uint8Array[] = [new Uint8Array([0x78, 0x01])];
  const max = 0xffff;
  for (let at = 0; at < data.length; at += max) {
    const block = data.subarray(at, at + max);
    const head = new Uint8Array(5);
    head[0] = at + max >= data.length ? 1 : 0;
    const view = new DataView(head.buffer);
    view.setUint16(1, block.length, true);
    view.setUint16(3, ~block.length & 0xffff, true);
    parts.push(head, block);
  }
  let a = 1;
  let b = 0;
  for (const byte of data) {
    a = (a + byte) % 65521;
    b = (b + a) % 65521;
  }
  const adler = new Uint8Array(4);
  new DataView(adler.buffer).setUint32(0, ((b << 16) | a) >>> 0);
  parts.push(adler);
  return concat(parts);
}

const CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function chunk(type: string, data: Uint8Array): Uint8Array {
  const typed = concat([new TextEncoder().encode(type), data]);
  let crc = 0xffffffff;
  for (const byte of typed) crc = (CRC[(crc ^ byte) & 0xff] as number) ^ (crc >>> 8);
  const out = new Uint8Array(12 + data.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, data.length);
  out.set(typed, 4);
  view.setUint32(8 + data.length, (crc ^ 0xffffffff) >>> 0);
  return out;
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
