/** The few properties that matter in a book. Everything else, including every address, is ignored. */
export type Style = {
  align?: "left" | "center" | "right";
  bold?: boolean;
  italic?: boolean;
  width?: string;
  indent?: number;
};
export type Rules = Map<string, Style>;

const SELECTOR = /^(?:[a-z][\w-]{0,40})?(?:[.#][\w-]{1,100})?$/i;
const LENGTH = /^\d{1,5}(?:\.\d{1,6})?(?:%|px|em|pt)$/;

export function parseStyle(text: string): Style {
  const style: Style = {};
  for (const part of text.split(";")) {
    const colon = part.indexOf(":");
    if (colon < 0 || part.length > 300) continue;
    const name = part.slice(0, colon).trim().toLowerCase();
    const value = part
      .slice(colon + 1)
      .replace("!important", "")
      .trim()
      .toLowerCase();
    if (name === "text-align") {
      if (value === "center" || value === "right") style.align = value;
      else if (value === "end") style.align = "right";
      else if (value === "left" || value === "justify" || value === "start") style.align = "left";
    } else if (name === "font-weight") {
      if (/^(bold|bolder|[6-9]00)$/.test(value)) style.bold = true;
      else if (/^(normal|lighter|[1-5]00)$/.test(value)) style.bold = false;
    } else if (name === "font-style") {
      if (value === "italic" || value === "oblique") style.italic = true;
      else if (value === "normal") style.italic = false;
    } else if (name === "width") {
      if (LENGTH.test(value)) style.width = value;
    } else if (name === "margin-left" || name === "padding-left") {
      style.indent = Math.max(style.indent ?? 0, toEm(value));
    } else if (name === "margin") {
      const sides = value.split(/\s+/);
      const left = sides[3] ?? sides[1] ?? sides[0] ?? "";
      if (left === "auto" && !style.align) continue;
      style.indent = Math.max(style.indent ?? 0, toEm(left));
    }
  }
  if (style.indent === 0) delete style.indent;
  return style;
}

function toEm(value: string): number {
  if (!LENGTH.test(value)) return 0;
  const n = Number.parseFloat(value);
  const em = value.endsWith("em") ? n : value.endsWith("%") ? n / 4 : value.endsWith("px") ? n / 16 : n / 12;
  // Small margins are only decoration.
  return em < 0.5 ? 0 : Math.min(em, 8);
}

/** Reads rules for one tag, class or id, and adds them to `rules`. Moves forward only, so hostile text cannot make it slow. */
export function parseCss(source: string, rules: Rules) {
  const css = stripComments(source);
  let at = 0;
  while (at < css.length) {
    const open = css.indexOf("{", at);
    if (open < 0) break;
    const head = css.slice(at, open);
    if (head.includes("@")) {
      at = head.includes(";") && !head.slice(head.lastIndexOf(";")).includes("@") ? open : skipBlock(css, open);
      if (at !== open) continue;
    }
    const close = css.indexOf("}", open);
    if (close < 0) break;
    const style = parseStyle(css.slice(open + 1, close));
    at = close + 1;
    if (!Object.keys(style).length) continue;
    for (const part of head.slice(head.lastIndexOf(";") + 1).split(",")) {
      const selector = part.trim();
      if (!selector || !SELECTOR.test(selector)) continue;
      const key = selector.replace(/^[^.#]+/, (tag) => tag.toLowerCase());
      rules.set(key, { ...rules.get(key), ...style });
    }
  }
}

function stripComments(text: string): string {
  let out = "";
  let at = 0;
  for (;;) {
    const open = text.indexOf("/*", at);
    if (open < 0) return out + text.slice(at);
    out += text.slice(at, open);
    const close = text.indexOf("*/", open + 2);
    if (close < 0) return out;
    at = close + 2;
  }
}

function skipBlock(css: string, open: number): number {
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === "{") depth++;
    else if (css[i] === "}" && --depth === 0) return i + 1;
  }
  return css.length;
}

export function styleFor(rules: Rules, tag: string, classes: string, id: string, inline: string): Style {
  const style: Style = {};
  const names = classes.split(/\s+/).filter(Boolean).slice(0, 20);
  const keys = [
    tag,
    ...names.flatMap((name) => [`.${name}`, `${tag}.${name}`]),
    ...(id ? [`#${id}`, `${tag}#${id}`] : []),
  ];
  for (const key of keys) Object.assign(style, rules.get(key));
  return inline ? Object.assign(style, parseStyle(inline)) : style;
}
