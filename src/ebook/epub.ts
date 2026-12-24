import { strToU8, type Zippable, zipSync } from "fflate";
import { BLOCKS, type Book, type BookElement, type BookNode, headingLevel, walk } from "./book";
import { pictureType } from "./pictures";
import { cleanSvg } from "./svg";

export type EpubOptions = {
  /** Unique for this book. */
  id: string;
  now: Date;
  /** The heading of the table of contents. */
  contents: string;
  /** Turns a picture that EPUB does not know into one it does. */
  reencode?: (data: Uint8Array) => Promise<Uint8Array | undefined>;
};

type Stored = { name: string; type: string; data: Uint8Array };

/** Writes EPUB 3 that older readers can open too. */
export async function writeEpub(book: Book, options: EpubOptions): Promise<Uint8Array> {
  const pictures = await storePictures(book, options);
  const language = book.language ?? "und";
  const files = new Map<string, string>();
  const targets = new Map<string, string>();
  const names = book.chapters.map((_, i) => `chapter-${i + 1}.xhtml`);
  for (const [i, chapter] of book.chapters.entries())
    for (const element of walk(chapter.children))
      for (const id of element.ids ?? []) if (!targets.has(id)) targets.set(id, `${names[i]}#t${targets.size}`);

  const page = (title: string, body: string) =>
    `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="${language}" xml:lang="${language}"${book.direction === "rtl" ? ' dir="rtl"' : ""}>\n<head><title>${text(title || "-")}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>\n<body>${body}</body>\n</html>\n`;

  const titles = new Map<string, string>();
  for (const { target, title } of book.toc) {
    const [file = ""] = targets.get(target)?.split("#") ?? [];
    if (!titles.has(file)) titles.set(file, title);
  }
  for (const [i, chapter] of book.chapters.entries()) {
    const name = names[i] ?? "";
    files.set(name, page(titles.get(name) ?? book.title, new Xhtml(name, targets, pictures).flow(chapter.children)));
  }
  const toc = book.toc.flatMap(({ title, level, target }) => {
    const href = targets.get(target);
    return href ? [{ title, level, href }] : [];
  });
  if (!toc.length) toc.push({ title: book.title || "-", level: 1, href: names[0] ?? "" });
  files.set(
    "nav.xhtml",
    page(
      options.contents,
      `<nav epub:type="toc" id="toc"><h1>${text(options.contents)}</h1>${navList(toc)}</nav>`,
    ),
  );
  files.set("toc.ncx", ncx(book, options.id, toc));
  files.set("style.css", CSS);
  files.set("book.opf", packageFile(book, options, names, [...new Set(pictures.values())]));

  const zip: Zippable = {
    // Reading apps recognize the format by this file: it comes first and is not packed.
    mimetype: [strToU8("application/epub+zip"), { level: 0 }],
    "META-INF/container.xml": strToU8(
      '<?xml version="1.0" encoding="utf-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="EPUB/book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>\n',
    ),
  };
  for (const [name, content] of files) zip[`EPUB/${name}`] = strToU8(content);
  for (const { name, data } of new Set(pictures.values()))
    zip[`EPUB/${name}`] = [data, { level: name.endsWith("svg") ? 6 : 0 }];
  return zipSync(zip, { mtime: options.now });
}

const TYPES = { jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", svg: "image/svg+xml" } as const;

async function storePictures(
  book: Book,
  { reencode }: Pick<EpubOptions, "reencode">,
): Promise<Map<string, Stored>> {
  const used = new Set<string>();
  for (const chapter of book.chapters) for (const { src } of walk(chapter.children)) if (src) used.add(src);
  const stored = new Map<string, Stored>();
  const same = new Map<Uint8Array, Stored>();
  for (const key of used) {
    const original = book.assets.get(key)?.data;
    if (!original) continue;
    const known = same.get(original);
    if (known) {
      stored.set(key, known);
      continue;
    }
    let data: Uint8Array | undefined = original;
    let type = pictureType(data);
    if (type === "svg") {
      const drawing = cleanSvg(new TextDecoder().decode(data));
      data = drawing ? strToU8(drawing) : undefined;
    } else if (type === "avif" || type === "bmp") {
      data = await reencode?.(original).catch(() => undefined);
      type = data && pictureType(data);
    }
    if (!data || !type || type === "avif" || type === "bmp") continue;
    const ending = type === "jpeg" ? "jpg" : type;
    const file = { name: `picture-${same.size + 1}.${ending}`, type: TYPES[type], data };
    same.set(original, file);
    stored.set(key, file);
  }
  return stored;
}

const CSS = `body { line-height: 1.5; margin: 0 4%; }
img { max-width: 100%; height: auto; }
pre { white-space: pre-wrap; overflow-wrap: anywhere; font-size: 0.85em; }
code { font-family: monospace; }
table { border-collapse: collapse; max-width: 100%; }
td, th { border: 1px solid #999; padding: 0.25em 0.5em; vertical-align: top; }
blockquote { margin: 1em 1.5em; }
h1, h2, h3, h4, h5, h6 { line-height: 1.25; page-break-after: avoid; break-after: avoid; }
.block { display: block; }
.caption { font-size: 0.85em; }
.term { font-weight: bold; }
.definition { margin-left: 2em; }
`;

/** Characters that XML cannot hold, and halves of characters that a cut left behind. */
const BAD = /[^\P{Cc}\t\n\r]|\p{Cs}|[\ufffe\uffff]/gu;
const text = (value: string) =>
  value.replace(BAD, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const attribute = (value: string) =>
  text(value)
    .replace(/"/g, "&quot;")
    .replace(/[\t\r\n]/g, " ");

const PHRASE = new Set(["span", "b", "i", "u", "s", "sup", "sub", "small", "code"]);

/**
 * Writes book content as XHTML that passes a strict check. Web pages nest elements in ways the standard does not
 * allow, so the place decides what an element may become: "flow" may hold blocks, "phrase" only parts of a line.
 */
class Xhtml {
  #blocky = new WeakMap<BookElement, boolean>();
  #inLink = 0;
  /** Web pages repeat ids, and only the first element may keep one. */
  #owners = new Map<string, readonly string[]>();

  constructor(
    private file: string,
    private targets: ReadonlyMap<string, string>,
    private pictures: ReadonlyMap<string, Stored>,
  ) {}

  flow(nodes: readonly BookNode[]): string {
    return nodes.map((node) => (typeof node === "string" ? text(node) : this.#flowElement(node))).join("");
  }

  #phrase(nodes: readonly BookNode[]): string {
    return nodes.map((node) => (typeof node === "string" ? text(node) : this.#phraseElement(node))).join("");
  }

  #hasBlock(node: BookElement): boolean {
    const known = this.#blocky.get(node);
    if (known !== undefined) return known;
    const found = node.children.some((c) => typeof c !== "string" && (BLOCKS.has(c.tag) || this.#hasBlock(c)));
    this.#blocky.set(node, found);
    return found;
  }

  #id(node: BookElement): string {
    // Further ids become empty elements, because one element can have only one.
    const href = this.#own(node.ids)[0];
    return href ? ` id="${href}"` : "";
  }

  #own(ids: readonly string[] = []): string[] {
    return [...new Set(ids)].flatMap((id) => {
      const [file, name] = this.targets.get(id)?.split("#") ?? [];
      if (file !== this.file || !name || (this.#owners.get(name) ?? ids) !== ids) return [];
      this.#owners.set(name, ids);
      return [name];
    });
  }

  #more = (node: BookElement) =>
    this.#own(node.ids)
      .slice(1)
      .map((id) => `<span id="${id}"></span>`)
      .join("");

  #open(tag: string, node: BookElement, kind = "", extra = ""): string {
    const styles = [
      node.align && `text-align: ${node.align}`,
      node.indent && node.indent > 0 && `margin-left: ${node.indent}em`,
      node.bold !== undefined && `font-weight: ${node.bold ? "bold" : "normal"}`,
      node.italic !== undefined && `font-style: ${node.italic ? "italic" : "normal"}`,
    ].filter(Boolean);
    const style = styles.length ? ` style="${styles.join("; ")}"` : "";
    return `<${tag}${this.#id(node)}${kind && ` class="${kind}"`}${extra}${style}>`;
  }

  #wrap(tag: string, node: BookElement, inside: string, kind = "", extra = ""): string {
    return `${this.#open(tag, node, kind, extra)}${this.#more(node)}${inside}</${tag}>`;
  }

  #flowElement(node: BookElement): string {
    const { tag } = node;
    if (tag === "table") return this.#table(node);
    if (tag === "ul" || tag === "ol") return this.#list(node);
    if (tag === "hr") return `<hr${this.#id(node)}/>${this.#anchors(node, 1)}`;
    if (tag === "pre" || headingLevel(tag)) return this.#wrap(tag, node, this.#phrase(node.children));
    if (tag === "p") return this.#hasBlock(node) ? this.#div(node) : this.#wrap("p", node, this.#phrase(node.children));
    if (tag === "div" || tag === "blockquote") return this.#wrap(tag, node, this.flow(node.children));
    if (tag === "figcaption" || tag === "caption") return this.#div(node, "caption");
    if (tag === "dt") return this.#div(node, "term");
    if (tag === "dd") return this.#div(node, "definition");
    if (BLOCKS.has(tag)) return this.#div(node);
    // Something like a link around whole paragraphs.
    if (this.#hasBlock(node)) return tag === "a" ? this.#link(node, true) : this.#div(node, tag === "b" ? "term" : "");
    return this.#phraseElement(node);
  }

  #div = (node: BookElement, kind = "") => this.#wrap("div", node, this.flow(node.children), kind);

  #phraseElement(node: BookElement): string {
    const { tag } = node;
    if (tag === "br" || tag === "hr") return `<br${this.#id(node)}/>${this.#more(node)}`;
    if (tag === "check") return this.#wrap("span", node, node.checked ? "☑ " : "☐ ");
    if (tag === "img") return this.#image(node);
    if (tag === "a") return this.#link(node, false);
    if (tag === "ruby") return this.#ruby(node);
    if (PHRASE.has(tag)) return this.#wrap(tag, node, this.#phrase(node.children));
    return this.#wrap("span", node, this.#phrase(node.children), BLOCKS.has(tag) ? "block" : "");
  }

  #link(node: BookElement, flow: boolean): string {
    const href = this.#inLink ? undefined : this.#href(node.href);
    if (href) this.#inLink++;
    const inside = flow ? this.flow(node.children) : this.#phrase(node.children);
    if (!href) return this.#wrap(flow ? "div" : "span", node, inside);
    this.#inLink--;
    return this.#wrap("a", node, inside, "", ` href="${attribute(href)}"`);
  }

  #href(href: string | undefined): string | undefined {
    if (!href) return undefined;
    if (href.startsWith("#")) return this.targets.get(href.slice(1));
    try {
      const url = new URL(href);
      // Characters that browsers forgive but a strict check does not.
      return url.href.replace(/[[\]|^`{}\\"<> ]/g, (c) =>
        /[[\]]/.test(c) && url.hostname.includes(c) ? c : encodeURIComponent(c),
      );
    } catch {
      return undefined;
    }
  }

  #image(node: BookElement): string {
    const picture = this.pictures.get(node.src ?? "");
    if (!picture) return node.alt ? this.#wrap("span", node, text(node.alt)) : this.#wrap("span", node, "");
    const width = /^(\d{1,5}(?:\.\d+)?)(%|px|em|pt)$/.exec(node.width ?? "");
    const style = width ? ` style="width: ${width[1]}${width[2]}"` : "";
    return `<img${this.#id(node)} src="${picture.name}" alt="${attribute(node.alt ?? "")}"${style}/>${this.#more(node)}`;
  }

  #ruby(node: BookElement): string {
    let out = "";
    let base = "";
    for (const child of node.children) {
      if (typeof child === "string") base += text(child);
      else if (child.tag !== "rt") base += this.#phraseElement(child);
      else {
        out += `${base || "<span></span>"}<rt>${this.#phrase(child.children)}</rt>`;
        base = "";
      }
    }
    return out ? `${this.#wrap("ruby", node, out)}${base}` : this.#wrap("span", node, base);
  }

  #list(node: BookElement): string {
    let items = "";
    let loose: BookNode[] = [];
    const flush = () => {
      if (loose.some((c) => typeof c !== "string" || c.trim())) items += `<li>${this.flow(loose)}</li>`;
      loose = [];
    };
    for (const child of node.children) {
      if (typeof child === "string" || child.tag !== "li") loose.push(child);
      else {
        flush();
        items += this.#wrap("li", child, this.flow(child.children));
      }
    }
    flush();
    if (!items) return this.#wrap("div", node, "");
    const start = node.tag === "ol" && node.start ? ` start="${node.start}"` : "";
    const extra = this.#own(node.ids)
      .slice(1)
      .map((id) => `<div id="${id}"></div>`)
      .join("");
    return `${extra}${this.#open(node.tag, node, "", start)}${items}</${node.tag}>`;
  }

  #table(node: BookElement): string {
    const head: string[] = [];
    const body: string[] = [];
    let before = "";
    const visit = (nodes: readonly BookNode[], inHead: boolean) => {
      for (const child of nodes) {
        if (typeof child === "string") before += text(child);
        else if (child.tag === "tr") (inHead && !body.length ? head : body).push(this.#row(child));
        else if (child.tag === "td" || child.tag === "th") body.push(this.#row({ tag: "tr", children: [child] }));
        else if (child.tag === "thead" || child.tag === "tbody") {
          before += this.#anchors(child);
          visit(child.children, child.tag === "thead");
        } else before += this.#flowElement(child);
      }
    };
    visit(node.children, false);
    const rows = [head, body].map((list) => list.filter(Boolean));
    const [top = [], main = []] = rows;
    if (!top.length && !main.length) return this.#wrap("div", node, before);
    const extra = this.#own(node.ids)
      .slice(1)
      .map((id) => `<div id="${id}"></div>`)
      .join("");
    const headPart = top.length ? `<thead>${top.join("")}</thead>` : "";
    const bodyPart = main.length ? `<tbody>${main.join("")}</tbody>` : "";
    return `${before}${extra}${this.#open("table", node)}${headPart}${bodyPart}</table>`;
  }

  #anchors = (node: BookElement, from = 0) =>
    this.#own(node.ids)
      .slice(from)
      .map((id) => `<div id="${id}"></div>`)
      .join("");

  #row(row: BookElement): string {
    const cells = row.children.map((child) => {
      if (typeof child === "string") return child.trim() ? `<td>${text(child)}</td>` : "";
      if (child.tag !== "td" && child.tag !== "th") return `<td>${this.#flowElement(child)}</td>`;
      const spans = `${child.colspan ? ` colspan="${child.colspan}"` : ""}${child.rowspan ? ` rowspan="${child.rowspan}"` : ""}`;
      return this.#wrap(child.tag, child, this.flow(child.children), "", spans);
    });
    const inside = cells.join("");
    // Only cells may stand inside a row, so further ids go into the first one.
    return (
      inside && `<tr${this.#id(row)}>${inside.replace(/^<t[dh][^>]*>/, (cell) => cell + this.#anchors(row, 1))}</tr>`
    );
  }
}

type Entry = { title: string; level: number; href: string };

/** Lists inside lists. Levels start at 1 and never skip one. */
function navList(toc: readonly Entry[]): string {
  let out = "";
  let level = 0;
  for (const item of toc) {
    if (item.level > level) out += "<ol>";
    else out += `${"</li></ol>".repeat(level - item.level)}</li>`;
    out += `<li><a href="${attribute(item.href)}">${text(item.title || "-")}</a>`;
    level = item.level;
  }
  return out + "</li></ol>".repeat(level);
}

function ncx(book: Book, id: string, toc: readonly Entry[]): string {
  let points = "";
  let level = 0;
  for (const [i, item] of toc.entries()) {
    if (item.level <= level) points += "</navPoint>".repeat(level - item.level + 1);
    points += `<navPoint id="n${i + 1}" playOrder="${i + 1}"><navLabel><text>${text(item.title || "-")}</text></navLabel><content src="${attribute(item.href)}"/>`;
    level = item.level;
  }
  points += "</navPoint>".repeat(level);
  const depth = Math.max(...toc.map((item) => item.level));
  return `<?xml version="1.0" encoding="utf-8"?>\n<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head><meta name="dtb:uid" content="${attribute(id)}"/><meta name="dtb:depth" content="${depth}"/><meta name="dtb:totalPageCount" content="0"/><meta name="dtb:maxPageNumber" content="0"/></head><docTitle><text>${text(book.title || "-")}</text></docTitle><navMap>${points}</navMap></ncx>\n`;
}

function packageFile(
  book: Book,
  { id, now }: EpubOptions,
  chapters: readonly string[],
  pictures: readonly Stored[],
): string {
  const time = now.toISOString();
  const metadata = [
    `<dc:identifier id="id">${text(id)}</dc:identifier>`,
    `<dc:title>${text(book.title || "-")}</dc:title>`,
    `<dc:language>${book.language ?? "und"}</dc:language>`,
    ...book.authors.map((author) => `<dc:creator>${text(author)}</dc:creator>`),
    `<dc:date>${time.slice(0, 10)}</dc:date>`,
    `<meta property="dcterms:modified">${time.slice(0, 19)}Z</meta>`,
  ];
  const items = [
    '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>',
    '<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>',
    '<item id="css" href="style.css" media-type="text/css"/>',
    ...chapters.map((name, i) => `<item id="c${i + 1}" href="${name}" media-type="application/xhtml+xml"/>`),
    ...pictures.map(
      (p) =>
        `<item id="${p.name.replace(".", "-")}" href="${p.name}" media-type="${p.type}"/>`,
    ),
  ];
  const spine = [
    '<itemref idref="nav"/>',
    ...chapters.map((_, i) => `<itemref idref="c${i + 1}"/>`),
  ];
  const direction = book.direction === "rtl" ? ' page-progression-direction="rtl"' : "";
  return `<?xml version="1.0" encoding="utf-8"?>\n<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/">${metadata.join("")}</metadata><manifest>${items.join("")}</manifest><spine toc="ncx"${direction}>${spine.join("")}</spine></package>\n`;
}
