import type { Book } from "./ebook/book";
import { readMarkdown } from "./ebook/markdown";
import { fromBase64, pictureType } from "./ebook/pictures";

/** What the export needs from the vault. Paths are complete, such as "Folder/Note.md". */
export type Vault = {
  /** The file that a link in a note means. */
  find(link: string, from: string): string | undefined;
  text(path: string): Promise<string>;
  bytes(path: string): Promise<Uint8Array>;
};

const NOTE = /\.md$/i;
const PICTURE = /\.(png|jpe?g|gif|webp|avif|bmp|svg)$/i;
/** Notes inside notes inside notes. More is almost always a circle. */
const DEPTH = 4;
const nameOf = (path: string) => path.replace(/^.*\//, "").replace(NOTE, "");
const html = (text: string) => text.replace(/[&<>"]/g, (sign) => `&#${sign.charCodeAt(0)};`);
const order = new Intl.Collator(undefined, { numeric: true });

/** Folders in the order that the file list shows: by name, and "2" before "10". */
export const inOrder = (paths: readonly string[]) => [...paths].sort((a, b) => order.compare(a, b));

/** One book from one or more notes. With more than one, each becomes a chapter. */
export async function bookFromNotes(vault: Vault, paths: readonly string[], title: string): Promise<Book> {
  const chapters = new Map(paths.map((path, i) => [path, `note-${i}`]));
  const pictures = new Map<string, Uint8Array>();
  let count = 0;

  /** Turns what only Obsidian understands into plain Markdown. */
  async function note(path: string, above: readonly string[], part?: string): Promise<string> {
    const { body } = split(await vault.text(path));
    // Two notes can both have a footnote 1.
    const own = `n${count++}-`;
    const pieces: string[] = [];
    for (const { code, text } of parts(part ? section(body, part) : body))
      pieces.push(code ? text : await plain(text, path, above, own));
    return pieces.join("");
  }

  async function plain(source: string, path: string, above: readonly string[], own: string) {
    const text = source
      .replace(/%%[\s\S]*?%%/g, "")
      .replace(/\[\^([^\]\s]+)\]/g, `[^${own}$1]`)
      .replace(/==(?=\S)([^\n=]+?)==/g, "$1")
      .replace(/[ \t]+\^[\w-]+[ \t]*$/gm, "")
      .replace(
        /^((?:>[ \t]*)+)\[!([\w-]+)[^\]]*\][+-]?[ \t]*(.*)$/gm,
        (_, quote: string, kind: string, name: string) => {
          const label = name.trim() || kind[0]?.toUpperCase() + kind.slice(1);
          return `${quote}**${label}**\n${quote}`;
        },
      );
    return replaceAll(
      text,
      /(!?)\[\[([^[\]|]+)(?:\|([^[\]]*))?\]\]|!\[([^\]\n]*)\]\(<?([^)\s>]+)>?[^)\n]*\)/g,
      (match) => {
        const [whole, embed, inside, shown, alt, address] = match;
        if (address !== undefined) return picture(decode(address), alt ?? "", path, whole);
        const [target = "", heading] = (inside ?? "").split("#");
        const link = target.trim();
        const found = link ? vault.find(link, path) : path;
        if (!embed) {
          const words = shown || (heading && !link ? heading : (inside ?? "").replace("#", " > "));
          const chapter = link && found && chapters.get(found);
          return chapter ? `<a href="#${chapter}">${html(words)}</a>` : words;
        }
        if (PICTURE.test(link)) return picture(link, /^\d+(x\d+)?$/.test(shown ?? "") ? "" : (shown ?? ""), path, link);
        if (found && NOTE.test(found) && above.length < DEPTH && ![...above, path].includes(found))
          return note(found, [...above, path], heading?.trim()).then((text) => `\n\n${text}\n\n`);
        return shown || nameOf(link);
      },
    );
  }

  async function picture(link: string, alt: string, path: string, otherwise: string) {
    // Pictures from the web would need the network, so only their description stays.
    if (/^https?:/i.test(link)) return otherwise;
    const inside = /^data:image\/[\w.+-]+;base64,(.*)$/i.exec(link)?.[1];
    const found = inside ? `data-${pictures.size}` : vault.find(link, path);
    const data = inside ? fromBase64(inside) : found && (await vault.bytes(found).catch(() => undefined));
    if (!data || !pictureType(data)) return html(alt || nameOf(link));
    const address = `picture:${found}`;
    pictures.set(address, data);
    return `<img src="${html(address)}" alt="${html(alt)}">`;
  }

  const texts: string[] = [];
  const several = paths.length > 1;
  for (const path of paths) {
    const text = await note(path, []);
    const name = nameOf(path);
    // Many notes repeat their name as the first heading.
    const heading = /^\s*#[ \t]+(.+?)[ \t#]*(?:\n|$)/.exec(text);
    const body = heading?.[1]?.trim() === name || (several && heading) ? text.slice(heading?.[0].length) : text;
    const shown = several && heading?.[1] ? heading[1] : name;
    texts.push(`<h1 id="${chapters.get(path)}">${html(shown.replace(/[*_`]/g, ""))}</h1>\n\n${body}`);
  }
  const { fields } = split(several ? "" : await vault.text(paths[0] ?? ""));
  return {
    ...(await readMarkdown(texts.join("\n\n"), (address) => pictures.get(address))),
    direction: /^(ar|fa|he|ur|yi)\b/i.test(fields.lang ?? "") ? "rtl" : "ltr",
    title: fields.title || title,
    authors: fields.author ? [fields.author] : [],
    language: /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i.test(fields.lang ?? "") ? fields.lang : undefined,
  };
}

/** The properties at the top of a note, and the note without them. Only simple lines are read. */
function split(source: string) {
  const text = source.replace(/\r\n?/g, "\n");
  const top = /^---\n([\s\S]*?)(?:^|\n)---[ \t]*(?:\n|$)/.exec(text);
  const value = (key: string) =>
    new RegExp(`^${key}:[ \\t]*(.{1,300})$`, "im")
      .exec(top?.[1] ?? "")?.[1]
      ?.trim()
      .replace(/^(["'])(.*)\1$/, "$2")
      .replace(/^\[\[(.*)\]\]$/, "$1");
  return {
    body: top ? text.slice(top[0].length) : text,
    fields: { title: value("title"), author: value("author"), lang: value("lang") ?? value("language") },
  };
}

/** Code stays as it is, so it is kept apart from the text. */
function parts(text: string) {
  const list: { code: boolean; text: string }[] = [];
  let end = 0;
  for (const match of text.matchAll(
    /^([ \t]*)(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^[ \t]*\2[`~]*[ \t]*$|(?![\s\S]))|(`+)(?!`)[^\n]*?[^`\n]\3(?!`)/gm,
  )) {
    list.push({ code: false, text: text.slice(end, match.index) }, { code: true, text: match[0] });
    end = match.index + match[0].length;
  }
  return [...list, { code: false, text: text.slice(end) }];
}

/** The part of a note below a heading, up to the next one of the same rank. */
function section(text: string, name: string) {
  const lines = text.split("\n");
  const rank = (line: string) => /^(#{1,6})[ \t]/.exec(line)?.[1]?.length ?? 0;
  const start = lines.findIndex((line) => rank(line) && line.replace(/^#+[ \t]+/, "").trim() === name);
  if (start < 0) return text;
  const own = rank(lines[start] ?? "");
  const end = lines.findIndex((line, i) => i > start && rank(line) > 0 && rank(line) <= own);
  return lines.slice(start, end < 0 ? undefined : end).join("\n");
}

async function replaceAll(text: string, what: RegExp, by: (match: RegExpExecArray) => string | Promise<string>) {
  let result = "";
  let end = 0;
  for (const match of text.matchAll(what)) {
    result += text.slice(end, match.index) + (await by(match));
    end = match.index + match[0].length;
  }
  return result + text.slice(end);
}

function decode(text: string) {
  try {
    return decodeURI(text);
  } catch {
    return text;
  }
}
