/** Everything a chapter can contain. The reader produces nothing else, and the writer needs to know nothing else. */
export const TAGS = [
  "div",
  "p",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "ul",
  "ol",
  "li",
  "dt",
  "dd",
  "blockquote",
  "pre",
  "hr",
  "table",
  "caption",
  "thead",
  "tbody",
  "tr",
  "td",
  "th",
  "figcaption",
  "span",
  "a",
  "b",
  "i",
  "u",
  "s",
  "sup",
  "sub",
  "small",
  "code",
  "br",
  "img",
  "ruby",
  "rt",
  "check",
] as const;
export type Tag = (typeof TAGS)[number];

export type BookNode = string | BookElement;
export type BookElement = {
  tag: Tag;
  children: BookNode[];
  /** Link targets, unique in the whole book. */
  ids?: string[];
  /** `#` and a target in this book, or an http, https or mailto address. */
  href?: string;
  /** An asset. */
  src?: string;
  alt?: string;
  /** A number with %, px, em or pt. */
  width?: string;
  align?: "left" | "center" | "right";
  bold?: boolean;
  italic?: boolean;
  /** Left margin in em. */
  indent?: number;
  colspan?: number;
  rowspan?: number;
  start?: number;
  checked?: boolean;
  /** The text of a footnote. */
  note?: boolean;
  /** A link from a note back to the text. */
  back?: boolean;
};

export type Asset = { data: Uint8Array };
export type Chapter = { children: BookNode[] };
export type TocItem = { title: string; level: number; target: string };

export type Book = {
  title: string;
  authors: string[];
  language?: string;
  direction: "ltr" | "rtl";
  chapters: Chapter[];
  toc: TocItem[];
  assets: Map<string, Asset>;
};

export const BLOCKS: ReadonlySet<Tag> = new Set([
  "div",
  "p",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "ul",
  "ol",
  "li",
  "dt",
  "dd",
  "blockquote",
  "pre",
  "hr",
  "table",
  "caption",
  "thead",
  "tbody",
  "tr",
  "td",
  "th",
  "figcaption",
]);

export function* walk(nodes: readonly BookNode[]): Generator<BookElement> {
  for (const node of nodes) {
    if (typeof node === "string") continue;
    yield node;
    yield* walk(node.children);
  }
}

/** Like `walk`, but passes over footnotes. */
function* walkText(nodes: readonly BookNode[]): Generator<BookElement> {
  for (const node of nodes) {
    if (typeof node === "string" || node.note) continue;
    yield node;
    yield* walkText(node.children);
  }
}

export function textOf(node: BookNode): string {
  if (typeof node === "string") return node;
  if (node.tag === "br") return " ";
  return node.children.map(textOf).join("");
}

const HEADING = /^h([1-6])$/;
export const headingLevel = (tag: Tag) => Number(HEADING.exec(tag)?.[1] ?? 0);

/** Without a table of contents, the headings are the next best thing. */
export function tocFromHeadings(chapters: readonly Chapter[]): TocItem[] {
  const found: TocItem[] = [];
  for (const chapter of chapters) {
    for (const element of walkText(chapter.children)) {
      const level = headingLevel(element.tag);
      if (!level || level > 3) continue;
      const title = textOf(element).replace(/\s+/g, " ").trim().slice(0, 300);
      if (!title) continue;
      element.ids ??= [`heading-${found.length}`];
      found.push({ title, level, target: element.ids[0] ?? "" });
    }
  }
  return levelToc(found);
}

/** Starts at level 1 and never skips one. */
export function levelToc(toc: TocItem[]): TocItem[] {
  const open: number[] = [];
  return toc.map((item) => {
    while (open.length && (open.at(-1) ?? 0) >= item.level) open.pop();
    open.push(item.level);
    return { ...item, level: Math.min(open.length, 6) };
  });
}
