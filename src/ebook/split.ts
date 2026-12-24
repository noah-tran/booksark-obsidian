import { type Book, type BookNode, type Chapter, headingLevel, textOf } from "./book";

/** Reading apps open one chapter at a time, and old ones give up on very long ones. */
const LONG = 200_000;
/** From here on, a heading is a good place to begin a new file. */
const ENOUGH = 40_000;

/** Links and contents point to elements, not to chapters, so they stay right. */
export function splitChapters(book: Book): Book {
  const chapters = book.chapters.flatMap((chapter) => split(chapter));
  return chapters.length === book.chapters.length ? book : { ...book, chapters };
}

function split({ children }: Chapter): Chapter[] {
  const nodes = unwrap(children);
  const sizes = nodes.map((node) => textOf(node).length);
  if (sizes.reduce((sum, size) => sum + size, 0) <= LONG) return [{ children }];
  const chapters: Chapter[] = [];
  let open: BookNode[] = [];
  let size = 0;
  for (const [i, node] of nodes.entries()) {
    const heading = typeof node !== "string" && headingLevel(node.tag) > 0;
    const next = sizes[i] ?? 0;
    if (open.length && ((heading && size >= ENOUGH) || size + next > LONG)) {
      chapters.push({ children: open });
      open = [];
      size = 0;
    }
    open.push(node);
    size += next;
  }
  if (open.length) chapters.push({ children: open });
  return chapters;
}

/** A plain box around many pages has nothing to lose. */
function unwrap(nodes: BookNode[]): BookNode[] {
  return nodes.flatMap((node): BookNode[] => {
    if (typeof node === "string" || node.tag !== "div" || textOf(node).length <= ENOUGH) return [node];
    const { tag: _, children, ids, ...looks } = node;
    if (Object.values(looks).some((value) => value !== undefined)) return [node];
    const start: BookNode[] = ids?.length ? [{ tag: "span", ids, children: [] }] : [];
    return [...start, ...unwrap(children)];
  });
}
