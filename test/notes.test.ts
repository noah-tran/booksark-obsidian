import { expect, it } from "vitest";
import messages from "../src/messages.json";
import { bookFromNotes, inOrder, type Vault } from "../src/notes";
import { type Book, textOf, walk } from "../src/ebook/book";

const vault = (files: Record<string, string | Uint8Array>): Vault => {
  const get = async (path: string) => files[path] ?? Promise.reject(new Error(path));
  return {
    find: (link) =>
      Object.keys(files).find((path) => path === link || path.split("/").at(-1)?.replace(/\.md$/, "") === link),
    text: async (path) => String(await get(path)),
    bytes: async (path) => (await get(path)) as Uint8Array,
  };
};
const text = (book: Book) => book.chapters.map(({ children }) => children.map(textOf).join(" ")).join("\n");
const all = (book: Book, tag: string) =>
  book.chapters.flatMap(({ children }) => [...walk(children)].filter((element) => element.tag === tag));

it("turns one note into a book, with its properties", async () => {
  const note = `---
title: "The Paper Ark"
author: "[[Ada Reader]]"
lang: es
---
Read ==this== first. %%not this%% See [[Nowhere|that note]]. ^block1

> [!warning] Mind the gap
> It is deep.

Price: 1 == 1 and \`==code== [[kept]]\`

\`\`\`js
const a = "[[kept too]]"; // %%also%%
\`\`\`
`;
  const book = await bookFromNotes(vault({ "Log.md": note }), ["Log.md"], "Log");
  expect(book).toMatchObject({ title: "The Paper Ark", authors: ["Ada Reader"], language: "es" });
  const words = text(book).replace(/\s+/g, " ");
  expect(words).toContain("Read this first. See that note.");
  expect(words).toContain("Mind the gap");
  expect(words).toContain("1 == 1 and ==code== [[kept]]");
  expect(words).toContain('"[[kept too]]"; // %%also%%');
  expect(words).not.toMatch(/not this|block1|\[!warning\]/);
});

it("puts pictures and other notes in their place", async () => {
  const picture = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0]);
  const files = {
    "a.md": '![[map.png|300]]\n\n![A "map"](img/map%202.png)\n\n![[b#Second]]\n\n![[talk.pdf]] ![[gone.png]]',
    "b.md": "# First\n\nno\n\n# Second\n\nyes\n\n![[a]]\n\n# Third\n\nno",
    "map.png": picture,
    "img/map 2.png": picture,
  };
  const find = (link: string) => Object.keys(files).find((path) => path === link || path === `${link}.md`);
  const book = await bookFromNotes({ ...vault(files), find }, ["a.md"], "a");
  const pictures = all(book, "img");
  expect(pictures.map(({ alt }) => alt ?? "")).toEqual(["", 'A "map"']);
  for (const { src = "" } of pictures) expect(book.assets.get(src)?.data).toEqual(picture);
  const words = text(book).replace(/\s+/g, " ");
  expect(words).toContain("Second yes a");
  expect(words).toContain("talk.pdf");
  expect(words).toContain("gone.png");
  expect(words).not.toMatch(/First|Third|\bno\b/);
});

it("makes a chapter of each note in a folder, with links and footnotes that don't get mixed up", async () => {
  const files = {
    "n/1 One.md": "# One\n\nSee [[2 Two]] and [[Gone]].[^1]\n\n[^1]: Note of one.",
    "n/2 Two.md": "Back to [[1 One|the start]].[^1]\n\n[^1]: Note of two.",
    "n/10 Ten.md": "# Ten things\n\n## Part\n\nEnd.",
  };
  const paths = inOrder(Object.keys(files));
  expect(paths).toEqual(["n/1 One.md", "n/2 Two.md", "n/10 Ten.md"]);
  const book = await bookFromNotes(vault(files), paths, "n");
  expect(book.title).toBe("n");
  expect(book.toc.filter(({ level }) => level === 1).map(({ title }) => title)).toEqual(["One", "2 Two", "Ten things"]);
  expect(text(book).match(/Note of (one|two)/g)).toEqual(["Note of one", "Note of two"]);
  const links = all(book, "a").map((link) => [textOf(link), link.href]);
  expect(links).toContainEqual(["2 Two", "#note-1"]);
  expect(links).toContainEqual(["the start", "#note-0"]);
});

it("has every text in every language", () => {
  for (const [name, texts] of Object.entries(messages)) {
    expect(Object.keys(texts), name).toEqual(["en", "es", "zh", "ja", "vi"]);
    for (const text of Object.values(texts)) expect(text.includes("$1"), name).toBe(texts.en.includes("$1"));
  }
});
