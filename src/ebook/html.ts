import { Parser } from "htmlparser2";
import { BLOCKS, type BookElement, type BookNode, type Tag } from "./book";
import type { ContentBudget } from "./budget";
import { parseCss, type Rules, styleFor } from "./css";

/**
 * Builds book content from HTML with an allowlist. Nothing outside `Tag` gets through, no attribute is copied as it is,
 * and nothing is ever executed or fetched.
 */
export type Resolver = {
  budget: ContentBudget;
  /** A target in the book, starting with `#`. Undefined drops the link and keeps its text. */
  link(href: string): string | undefined;
  /** The asset for an image address. Undefined drops the image. */
  image(src: string): string | undefined;
  /** Replaces an element before it is read. */
  rename?(name: string, attributes: Attributes): Renamed | undefined;
};
export type Attributes = Record<string, string>;
export type Renamed = { name: string; attributes?: Attributes };

const MAX_DEPTH = 48;
/** Old books forget to close elements. Beyond this the parser itself becomes slow. */
const MAX_OPEN = 50_000;

const DROP = new Set(
  "script style head title template iframe frame object embed applet select textarea button audio video canvas map noscript rp annotation annotation-xml desc metadata".split(
    " ",
  ),
);
const RENAME = new Map<string, Tag>(
  Object.entries({
    section: "div",
    article: "div",
    main: "div",
    aside: "div",
    header: "div",
    footer: "div",
    nav: "div",
    figure: "div",
    address: "div",
    center: "div",
    details: "div",
    summary: "div",
    dl: "div",
    fieldset: "div",
    legend: "div",
    strong: "b",
    em: "i",
    cite: "i",
    dfn: "i",
    var: "i",
    ins: "u",
    del: "s",
    strike: "s",
    kbd: "code",
    samp: "code",
    tt: "code",
    tfoot: "tbody",
    h7: "h6",
    listing: "pre",
    dir: "ul",
    menu: "ul",
    big: "span",
    font: "span",
    label: "span",
    abbr: "span",
    acronym: "span",
    q: "span",
    time: "span",
    mark: "span",
    bdi: "span",
    bdo: "span",
    rb: "span",
  } as const),
);
const SAME = new Set<string>(
  "div p h1 h2 h3 h4 h5 h6 ul ol li dt dd blockquote pre hr table caption thead tbody tr td th figcaption span a b i u s sup sub small code br img ruby rt".split(
    " ",
  ),
);
const VOID = new Set<Tag>(["br", "hr", "img", "check"]);
/** Structure where loose text has no meaning. */
const NO_TEXT = new Set<Tag>(["table", "thead", "tbody", "tr", "ul", "ol"]);

const number = (value: string | undefined, max: number) => {
  const n = Number.parseInt(value ?? "", 10);
  return n > 1 ? Math.min(n, max) : undefined;
};

export function readHtml(html: string, resolver: Resolver): BookNode[] {
  const root: BookElement = { tag: "div", children: [] };
  /** One entry for each open element of the source. `node` is where its children go. */
  const open: { node: BookElement; pre: boolean }[] = [{ node: root, pre: false }];
  /** The styles written in the notes themselves. */
  const rules: Rules = new Map();
  const nesting = resolver.budget.nesting(html);
  let pending: string[] = [];
  let dropDepth = 0;
  let capture: { text: string } | undefined;
  /** The last text on the current line, whose final space may still turn out to be useless. */
  let last: { node: BookElement; at: number } | undefined;
  let atStart = true;

  const endLine = () => {
    if (last) {
      const text = last.node.children[last.at];
      if (typeof text === "string") last.node.children[last.at] = text.replace(/ $/, "");
    }
    last = undefined;
    atStart = true;
  };

  const add = (node: BookElement) => {
    if (pending.length) {
      node.ids = [...(node.ids ?? []), ...pending];
      pending = [];
    }
    resolver.budget.add(0);
    open.at(-1)?.node.children.push(node);
  };

  const text = (value: string) => {
    const top = open.at(-1);
    if (!top) return;
    resolver.budget.add(value.length);
    if (top.pre) {
      top.node.children.push(value);
      return;
    }
    let clean = value.replace(/[ \t\r\n\f]+/g, " ");
    if (atStart && clean.startsWith(" ")) clean = clean.slice(1);
    if (!clean || (NO_TEXT.has(top.node.tag) && !clean.trim())) return;
    if (pending.length) add({ tag: "span", children: [] });
    top.node.children.push(clean);
    last = { node: top.node, at: top.node.children.length - 1 };
    atStart = clean.endsWith(" ");
  };

  const start = (rawName: string, rawAttributes: Attributes) => {
    const renamed = resolver.rename?.(rawName, rawAttributes);
    const name = renamed?.name ?? rawName;
    const attributes = renamed?.attributes ?? rawAttributes;
    const parent = open.at(-1);
    if (!parent) return;
    if (open.length + dropDepth > MAX_OPEN) throw new Error("The note has too many open elements");
    nesting(open.length + dropDepth);
    if (dropDepth) {
      dropDepth++;
      if (name === "style") capture = { text: "" };
      return;
    }
    if (DROP.has(name)) {
      dropDepth = 1;
      if (name === "style") capture = { text: "" };
      return;
    }
    const id = attributes.id ?? (name === "a" ? attributes.name : undefined);
    let tag: Tag | undefined = RENAME.get(name) ?? (SAME.has(name) ? (name as Tag) : undefined);
    if (name === "image") tag = "img";
    if (name === "input" && attributes.type === "checkbox") tag = "check";
    const style = styleFor(rules, name, attributes.class ?? "", attributes.id ?? "", attributes.style ?? "");
    if (name === "body" && (style.align === "center" || style.align === "right")) tag = "div";
    if (id) pending.push(id);
    if (!tag) {
      // Unknown elements disappear and their content stays.
      open.push(parent);
      return;
    }
    const node: BookElement = { tag, children: [] };
    if (tag === "img") {
      const src = attributes.src ?? attributes["xlink:href"] ?? attributes.href;
      const asset = src && resolver.image(src);
      const alt = attributes.alt?.trim().slice(0, 1000);
      if (asset) {
        node.src = asset;
        if (alt) node.alt = alt;
        const width = style.width ?? (/^\d{1,5}$/.test(attributes.width ?? "") ? `${attributes.width}px` : undefined);
        if (width) node.width = width;
      } else {
        // The picture is gone, but its description and its place as a link target are still useful.
        node.tag = "span";
        if (alt) node.children.push(alt);
      }
    } else {
      const align = style.align ?? alignOf(attributes.align) ?? (name === "center" ? "center" : undefined);
      if (BLOCKS.has(tag)) {
        if (align) node.align = align;
        if (style.indent && tag !== "li") node.indent = style.indent;
        if (style.width?.endsWith("%")) node.width = style.width;
      }
      const heading = /^h\d$/.test(tag) || tag === "th" || tag === "b";
      if (style.bold !== undefined && style.bold !== heading) node.bold = style.bold;
      if (style.italic !== undefined && style.italic !== (tag === "i")) node.italic = style.italic;
    }
    if (tag === "a" && attributes.href) {
      const href = target(attributes.href.trim(), resolver);
      if (href) node.href = href;
    }
    if (tag === "td" || tag === "th") {
      node.colspan = number(attributes.colspan, 100);
      node.rowspan = number(attributes.rowspan, 1000);
    }
    if (tag === "ol") node.start = number(attributes.start, 1_000_000);
    if (tag === "check") node.checked = attributes.checked !== undefined;
    const kind = `${attributes["epub:type"] ?? ""} ${attributes.role ?? ""}`;
    if (/\b(footnote|endnote|rearnote|doc-footnote|doc-endnote)\b/.test(kind) && tag !== "a") node.note = true;
    if (/^(cite_note|footnote-(?!ref|label))/.test(attributes.id ?? "") && (tag === "li" || tag === "div"))
      node.note = true;
    if (tag === "a" && (/backlink/.test(kind) || "data-footnote-backref" in attributes)) node.back = true;

    if (BLOCKS.has(tag) || tag === "br") endLine();
    add(node);
    if (tag === "img" || tag === "check") {
      last = undefined;
      atStart = false;
    }
    // A very deep document is flattened, because every later step works its way down the tree.
    const keep = !VOID.has(node.tag) && open.length < MAX_DEPTH;
    open.push({ node: keep ? node : parent.node, pre: parent.pre || tag === "pre" });
  };

  const parser = new Parser(
    {
      onopentag: start,
      ontext(value) {
        if (capture) capture.text += value;
        else if (!dropDepth) text(value);
      },
      onclosetag(rawName) {
        if (dropDepth) {
          if (capture) {
            parseCss(capture.text, rules);
            capture = undefined;
          }
          dropDepth--;
          return;
        }
        if (open.length < 2) return;
        const closed = open.pop();
        if (closed && closed.node !== open.at(-1)?.node && BLOCKS.has(closed.node.tag)) endLine();
        if (rawName === "br" || rawName === "hr") endLine();
      },
    },
    { decodeEntities: true, recognizeSelfClosing: true, recognizeCDATA: true },
  );
  parser.end(html);
  endLine();
  if (pending.length) root.children.push({ tag: "span", children: [], ids: pending });
  return root.children;
}

function alignOf(value: string | undefined) {
  const align = value?.toLowerCase();
  return align === "left" || align === "center" || align === "right" ? align : undefined;
}

/** Only these three kinds of address ever reach a book. */
function target(href: string, resolver: Resolver): string | undefined {
  // Browsers ignore control characters and spaces here, so "java\nscript:" must not get through as something else.
  const clean = href.replace(/[\p{Cc} ]/gu, "");
  if (/^(https?:\/\/|mailto:)/i.test(clean)) return clean.length <= 2000 ? clean : undefined;
  return resolver.link(clean);
}
