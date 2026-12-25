# BooksArk for Obsidian

Turn a note, or a whole folder of notes, into an EPUB ebook that you can read on a phone, a tablet or an e-reader. Everything happens on your device.

![A folder of notes in Obsidian, with the menu open at "Export folder to EPUB"](docs/export-folder.png)

## Use it

- **One note:** open the command palette and run **BooksArk: Export note to EPUB**, or choose **Export note to EPUB** in the menu of the note.
- **A folder:** right-click the folder in the file list and choose **Export folder to EPUB**. On a phone or tablet, press and hold it. Each note becomes a chapter, in alphabetical order, with "2" before "10". Notes in subfolders are included.

The ebook is saved next to the note or the folder. If a file with that name exists, the new one gets a number, so nothing is ever replaced.

### Title, author and language

For a book made from one note, the plugin reads these properties:

```yaml
---
title: The Paper Ark
author: Ada Reader
lang: en
---
```

All of them are optional. Without a title, the book is called like the note. A folder gives its name to the book.

## What gets into the book

| In your notes | In the book |
|---|---|
| Headings | Table of contents |
| Links to other notes | Links to the chapter if that note is in the book, plain text otherwise |
| Embedded notes and sections | Their text, up to four levels deep |
| Pictures in your vault: PNG, JPEG, GIF, WebP, AVIF, BMP, SVG | Pictures |
| Tables, task lists, code, footnotes | The same |
| Callouts | A quote with the title in bold |
| Highlights | Plain text |
| Comments (`%%…%%`) and block IDs | Left out |

### Limits

- Formulas, Mermaid diagrams and the results of plugins such as Dataview stay as the text you typed.
- Pictures from the web are replaced by their description, because the plugin doesn't use the network.
- Embedded PDFs, audio and video are replaced by their name.
- The footnotes of all notes are at the end of the book.

## Install

The plugin needs Obsidian 1.8.7 or later. It is in Obsidian's [community directory](https://community.obsidian.md/plugins/booksark):

1. In Obsidian, open **Settings → Community plugins**. If Restricted mode is on, turn it off.
2. Select **Browse**, search for **BooksArk**, then select **Install** and **Enable**.

New versions come through **Check for updates** in the same settings.

### Install by hand

1. Download `main.js` and `manifest.json` from the [latest release](https://github.com/noah-tran/booksark-obsidian/releases/latest).
2. Put both in the folder `.obsidian/plugins/booksark` of your vault. Create the folder if it isn't there.
3. In Obsidian, open **Settings → Community plugins**, reload the list and turn on **BooksArk**.

## Privacy

- **No network use.** The plugin makes no requests.
- **No account, no payment, no ads, no telemetry.**
- **Your vault only.** The plugin reads what you export, including the notes and pictures embedded in it, and writes one EPUB file into the vault. It touches no files outside it.

[SECURITY.md](SECURITY.md) says how to report a problem and how to check a release.

## Development

You need Node.js 24.

```bash
npm ci
npm run dev    # builds main.js again after each change
npm run lint   # the rules that Obsidian publishes for plugins
npm test
npm run build
```

To try it, clone the repository into `.obsidian/plugins/booksark` of a test vault.

To make a release, describe it in `CHANGELOG.md`, run `npm version patch` (or `minor`, `major`), and push the commit and its tag. GitHub Actions does the rest.

## Help

Something doesn't work, or your book looks wrong? [Open an issue](https://github.com/noah-tran/booksark-obsidian/issues) with the version of Obsidian, your device and a short note that shows the problem. Leave out anything private.

For other formats, such as MOBI, comics or PDF, there is [booksark.space](https://booksark.space), which also converts on your device.

## License

[MIT](LICENSE). The packages inside `main.js` have their own licenses, listed in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).

BooksArk is an independent project and isn't made or endorsed by Obsidian.
