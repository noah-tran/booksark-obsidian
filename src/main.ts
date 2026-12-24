import { getLanguage, Notice, normalizePath, Plugin, TFile, TFolder } from "obsidian";
import { contentsIn } from "./ebook/contents";
import { writeEpub } from "./ebook/epub";
import { splitChapters } from "./ebook/split";
import texts from "./messages.json";
import { bookFromNotes, inOrder, type Vault } from "./notes";

export default class BooksArkPlugin extends Plugin {
  onload() {
    this.addCommand({
      id: "export-note",
      name: say("exportNote"),
      checkCallback: (checking) => {
        const file = this.app.workspace.getActiveFile();
        if (file?.extension !== "md") return false;
        if (!checking) void this.export(file);
        return true;
      },
    });
    this.registerEvent(
      this.app.workspace.on("file-menu", (menu, file) => {
        const note = file instanceof TFile && file.extension === "md";
        if (!note && !(file instanceof TFolder)) return;
        menu.addItem((item) =>
          item
            .setTitle(say(note ? "exportNote" : "exportFolder"))
            .setIcon("book-open")
            .onClick(() => void this.export(file)),
        );
      }),
    );
  }

  /** Writes the book next to the note or the folder. */
  private async export(from: TFile | TFolder) {
    const { vault } = this.app;
    const paths = from instanceof TFolder ? inOrder(notesIn(from)) : [from.path];
    if (!paths.length) {
      new Notice(say("noNotes"));
      return;
    }
    const title = from instanceof TFile ? from.basename : from.name || vault.getName();
    const working = new Notice(say("working"), 0);
    try {
      const book = await bookFromNotes(this.source(), paths, title);
      const data = await writeEpub(splitChapters(book), {
        id: `urn:uuid:${crypto.randomUUID()}`,
        now: new Date(),
        contents: contentsIn(book.language),
        reencode: toPng,
      });
      const path = this.free(from.parent?.path ?? "", title);
      await vault.createBinary(path, data.slice().buffer);
      new Notice(say("done", path));
    } catch (error) {
      console.error("BooksArk: the export failed", error);
      new Notice(say("failed"));
    } finally {
      working.hide();
    }
  }

  private source(): Vault {
    const { vault, metadataCache } = this.app;
    const file = (path: string) => {
      const found = vault.getFileByPath(path);
      if (!found) throw new Error(`The file is gone: ${path}`);
      return found;
    };
    return {
      find: (link, from) => metadataCache.getFirstLinkpathDest(link, from)?.path,
      text: async (path) => vault.cachedRead(file(path)),
      bytes: async (path) => new Uint8Array(await vault.readBinary(file(path))),
    };
  }

  /** Never writes over a file that is there already. */
  private free(folder: string, title: string) {
    for (let i = 1; ; i++) {
      const path = normalizePath(`${folder}/${title}${i > 1 ? ` ${i}` : ""}.epub`);
      if (!this.app.vault.getAbstractFileByPath(path)) return path;
    }
  }
}

const notesIn = (folder: TFolder): string[] =>
  folder.children.flatMap((child) =>
    child instanceof TFolder ? notesIn(child) : child instanceof TFile && child.extension === "md" ? [child.path] : [],
  );

function say(name: keyof typeof texts, value = "") {
  const language = getLanguage().split("-")[0] ?? "en";
  const text: Record<string, string> = texts[name];
  return (text[language] ?? texts[name].en).replace("$1", () => value);
}

/** EPUB knows neither AVIF nor BMP. */
async function toPng(data: Uint8Array): Promise<Uint8Array | undefined> {
  const bitmap = await createImageBitmap(new Blob([data.slice().buffer]));
  try {
    const canvas = createEl("canvas");
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0);
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"));
    return blob ? new Uint8Array(await blob.arrayBuffer()) : undefined;
  } finally {
    bitmap.close();
  }
}
