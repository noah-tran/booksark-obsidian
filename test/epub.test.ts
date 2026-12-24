import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync, crc32 } from "node:zlib";
import { strFromU8, unzipSync } from "fflate";
import { expect, it } from "vitest";
import type { Book } from "../src/ebook/book";
import { contentsIn } from "../src/ebook/contents";
import { writeEpub } from "../src/ebook/epub";
import { splitChapters } from "../src/ebook/split";
import { cleanSvg } from "../src/ebook/svg";
import { bookFromNotes, type Vault } from "../src/notes";

/** CI checks the books written here with EPUBCheck. */
const OUT = process.env.EPUB_OUT;

async function write(name: string, book: Book, reencode?: (data: Uint8Array) => Promise<Uint8Array | undefined>) {
  const id = "urn:uuid:3f6b1c52-7a0e-4a57-9d3e-2f1f0c1b7a11";
  const now = new Date("2026-12-25T08:00:00Z");
  const bytes = await writeEpub(splitChapters(book), { id, now, contents: contentsIn(book.language), reencode });
  if (OUT) {
    mkdirSync(OUT, { recursive: true });
    writeFileSync(`${OUT}/${name}.epub`, bytes);
  }
  const files = unzipSync(bytes);
  return { bytes, names: Object.keys(files), text: (file: string) => strFromU8(files[`EPUB/${file}`] ?? new Uint8Array()) };
}

function png(width: number, height: number): Uint8Array {
  const part = (name: string, data: Uint8Array) => {
    const body = Buffer.concat([Buffer.from(name), data]);
    const size = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head[8] = 8;
  return new Uint8Array(
    Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      part("IHDR", head),
      part("IDAT", deflateSync(Buffer.alloc((width + 1) * height, 200))),
      part("IEND", Buffer.alloc(0)),
    ]),
  );
}

const vault = (files: Record<string, string | Uint8Array>): Vault => ({
  find: (link) => Object.keys(files).find((path) => path === link || path === `${link}.md`),
  text: async (path) => String(files[path]),
  bytes: async (path) => files[path] as Uint8Array,
});

const DRAWING = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 9 9" onload="alert(1)"><script>alert(2)</script><rect width="9" height="9"/></svg>`;

it("writes a book that keeps text, lists, tables, code, pictures, links and footnotes", async () => {
  const files = {
    "One.md": `---
author: Ada Reader
lang: vi
---
Xin chào **thế giới** & <b onclick="x()">mọi người</b>, see [[Two|the next one]].[^1]

- [x] done
- [ ] open
  1. inside

| A | B |
|---|--:|
| 1 | 2 |

\`\`\`html
<p>code & more</p>
\`\`\`

![[Pictures/map one.png|Map & way]] ![drawing](drawing.svg) ![[photo.bmp]] ![web](https://example.com/a.png)

<script>alert(3)</script><iframe src="https://example.com"></iframe>
[bad](javascript:alert(4)) [good](https://example.com/?a=1&b=2)

[^1]: A note.`,
    "Two.md": "> [!tip]\n> Back to [[One]].\n\n![[Pictures/map one.png]]",
    "Pictures/map one.png": png(8, 5),
    "drawing.svg": new TextEncoder().encode(DRAWING),
    "photo.bmp": new TextEncoder().encode("BM and the rest"),
  };
  const book = await bookFromNotes(vault(files), ["One.md", "Two.md"], "Hai <ghi chú>");
  const { bytes, names, text } = await write("notes", { ...book, language: "vi" }, async () => png(2, 2));

  // Reading apps look for this at a fixed place.
  expect(new TextDecoder("latin1").decode(bytes.subarray(30, 58))).toBe("mimetypeapplication/epub+zip");
  expect(names.filter((name) => name.includes("picture-"))).toEqual([
    "EPUB/picture-1.png",
    "EPUB/picture-2.svg",
    "EPUB/picture-3.png",
  ]);
  const one = text("chapter-1.xhtml");
  expect(one).toContain("<b>thế giới</b> &amp; <b>mọi người</b>");
  expect(one).toMatch(/<a href="chapter-2\.xhtml#t\d+">the next one<\/a>/);
  expect(one).toContain("☑ ");
  expect(one).toContain("&lt;p&gt;code &amp; more&lt;/p&gt;");
  expect(one).toContain('alt="Map &amp; way"');
  expect(one).toContain('href="https://example.com/?a=1&amp;b=2"');
  expect(one + text("picture-2.svg")).not.toMatch(/script|onclick|onload|iframe|example\.com\/a\.png/);
  expect(text("nav.xhtml")).toContain("Mục lục");
  expect(text("book.opf")).toContain("<dc:title>Hai &lt;ghi chú&gt;</dc:title>");
});

it("sets the direction for languages written from right to left", async () => {
  const book = await bookFromNotes(vault({ "a.md": "---\nlang: ar\n---\nمرحبا" }), ["a.md"], "a");
  const { text } = await write("arabic", book);
  expect(text("chapter-1.xhtml")).toContain('dir="rtl"');
  expect(text("book.opf")).toContain('page-progression-direction="rtl"');
});

it("copes with an empty note, a very long one and one that embeds itself", async () => {
  const long = Array.from({ length: 6000 }, (_, i) => `Paragraph ${i} ${"word ".repeat(12)}`).join("\n\n");
  const files = { "empty.md": "", "long.md": long, "circle.md": "again ![[circle]]" };
  const { names } = await write("long", await bookFromNotes(vault(files), Object.keys(files), "all"));
  expect(names.filter((name) => name.includes("chapter-")).length).toBeGreaterThan(3);
  await write("empty", await bookFromNotes(vault(files), ["empty.md"], "empty"));
});

it("keeps pictures that are written into the note", async () => {
  const data = Buffer.from(png(3, 3)).toString("base64");
  const book = await bookFromNotes(vault({ "a.md": `![dot](data:image/png;base64,${data})` }), ["a.md"], "a");
  expect([...book.assets.values()].map((asset) => asset.data)).toEqual([png(3, 3)]);
});

it("drops everything from a drawing that could load something", () => {
  const drawing = cleanSvg(
    `<svg><style>@import url(https://example.com)</style><image href="https://example.com/x.png"/><a href="#a"><path style="fill:url(#b)"/></a></svg>`,
  );
  expect(drawing).not.toContain("example.com");
  expect(drawing).toContain("url(#b)");
});
