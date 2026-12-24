/** The heading of the table of contents follows the language of the book, not of the app. */
const CONTENTS: Record<string, string> = {
  en: "Contents",
  es: "Índice",
  zh: "目录",
  ja: "目次",
  vi: "Mục lục",
  fr: "Table des matières",
  de: "Inhalt",
};
export const contentsIn = (language = "") => CONTENTS[language.toLowerCase().split("-")[0] ?? ""] ?? "Contents";
