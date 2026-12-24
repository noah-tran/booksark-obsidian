import { Parser } from "htmlparser2";

const DROP = /^(.*:)?(script|foreignobject|iframe|object|embed|audio|video|animate\w*|set|handler|listener|metadata)$/i;
const escaped = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const quoted = (text: string) => escaped(text).replace(/"/g, "&quot;");
const NAME = /^[A-Za-z_][\w.-]*(:[A-Za-z_][\w.-]*)?$/;
/** Styles may only point into the same picture. */
const REACHES_OUT = /@import|url\(\s*["']?\s*(?!["']?#)|image-set|src\(|\\|expression/i;

/** Writes a drawing again without scripts, handlers or anything that would be loaded from elsewhere. */
export function cleanSvg(source: string): string | undefined {
  const out: string[] = [];
  const spaces = new Set<string>();
  let depth = 0;
  let dropped = 0;
  let style: string | undefined;
  let started = false;
  let ended = false;
  const parser = new Parser(
    {
      onopentag(name, attributes) {
        depth++;
        // An element inside a style sheet would end the check of the text around it.
        if (
          dropped ||
          ended ||
          style !== undefined ||
          depth > 200 ||
          !NAME.test(name) ||
          DROP.test(name) ||
          (!started && name !== "svg")
        ) {
          dropped ||= depth;
          return;
        }
        const kept = Object.entries(attributes).filter(([key, value]) => {
          if (!NAME.test(key) || /^on/i.test(key)) return false;
          if (/(^|:)href$/i.test(key)) return /^\s*(#|data:image\/(png|jpe?g|gif|webp);)/i.test(value);
          return !/url\(|src\(|image-set|@import|\\/i.test(value) || !REACHES_OUT.test(value);
        });
        for (const [key] of kept) if (key.startsWith("xmlns:")) spaces.add(key.slice(6));
        const known = (key: string) => {
          const prefix = key.includes(":") ? key.split(":")[0] : undefined;
          return !prefix || prefix === "xml" || prefix === "xmlns" || prefix === "xlink" || spaces.has(prefix);
        };
        if (!known(name)) {
          dropped = depth;
          return;
        }
        const own = started ? "" : ' xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink"';
        const rest = kept.filter(([key]) => known(key) && (started || (key !== "xmlns" && key !== "xmlns:xlink")));
        out.push(`<${name}${own}${rest.map(([key, value]) => ` ${key}="${quoted(value)}"`).join("")}>`);
        started = true;
        if (name === "style") style = "";
      },
      ontext(text) {
        if (dropped || !started || ended) return;
        if (style === undefined) out.push(escaped(text));
        else style += text;
      },
      onclosetag(name) {
        if (dropped) {
          if (dropped === depth) dropped = 0;
        } else if (started && !ended) {
          if (style !== undefined) {
            if (!REACHES_OUT.test(style)) out.push(escaped(style));
            style = undefined;
          }
          out.push(`</${name}>`);
          if (depth === 1) ended = true;
        }
        depth--;
      },
    },
    { xmlMode: true, decodeEntities: true },
  );
  parser.end(source);
  return ended ? out.join("").replace(/[^\P{Cc}\t\n\r]|[\ufffe\uffff]/gu, "") : undefined;
}
