import { Marked } from "marked";
import markedFootnote from "marked-footnote";
import {
  type Asset,
  type Book,
  type BookNode,
  type Chapter,
  headingLevel,
  levelToc,
  tocFromHeadings,
  walk,
} from "./book";
import { ContentBudget } from "./budget";
import { readHtml } from "./html";

/** Reads Markdown into chapters. `picture` turns an image address into the picture, or drops it. */
export async function readMarkdown(
  text: string,
  picture: (address: string) => Uint8Array | undefined,
): Promise<Pick<Book, "chapters" | "toc" | "assets">> {
  const html = await new Marked({ gfm: true }, markedFootnote()).parse(text);
  const assets = new Map<string, Asset>();
  const children = readHtml(html, {
    budget: new ContentBudget(),
    link(href) {
      if (!href.startsWith("#")) return undefined;
      try {
        return decodeURIComponent(href);
      } catch {
        return href;
      }
    },
    image(address) {
      const data = picture(address);
      if (data) assets.set(address, { data });
      return data && address;
    },
    // The hidden heading above the footnotes would show up in the book.
    rename: (tag, attributes) => (attributes.id === "footnote-label" ? { name: "head" } : { name: tag, attributes }),
  });
  const chapters = splitAtHeadings(children);
  const targets = new Set(chapters.flatMap(({ children }) => [...walk(children)].flatMap(({ ids = [] }) => ids)));
  for (const { children } of chapters)
    for (const element of walk(children))
      if (element.href?.startsWith("#") && !targets.has(element.href.slice(1))) delete element.href;
  return { chapters, toc: levelToc(tocFromHeadings(chapters)), assets };
}

/** A new file for each main heading. */
function splitAtHeadings(children: BookNode[]): Chapter[] {
  const level = (node: BookNode) => (typeof node === "string" ? 0 : headingLevel(node.tag));
  const chapters: Chapter[] = [];
  let open: BookNode[] = [];
  for (const node of children) {
    if (level(node) === 1 && open.length) {
      chapters.push({ children: open });
      open = [];
    }
    open.push(node);
  }
  return [...chapters, { children: open }];
}
