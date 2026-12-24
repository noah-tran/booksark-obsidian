/** Large study Bibles stay below one million elements and pieces of text. */
const MAX_NODES = 1_500_000;
/** About 30,000 pages. */
const MAX_CHARACTERS = 60_000_000;
/** The parser compares every closing element with all open ones. This many steps take about five seconds. */
const MAX_STEPS = 5_000_000_000;

/** What one whole book may grow to. Notes can embed other notes, so a small folder can grow large. */
export class ContentBudget {
  #nodes = 0;
  #characters = 0;
  #steps = 0;

  add(characters: number) {
    this.#characters += characters;
    if (++this.#nodes > MAX_NODES || this.#characters > MAX_CHARACTERS) throw new Error("The book is too large");
  }

  /** Watches one document. The result is called with the number of open elements. */
  nesting(source: string): (open: number) => void {
    const closing = countClosing(source);
    let deepest = 0;
    return (open) => {
      if (open <= deepest) return;
      this.#steps += (open - deepest) * closing;
      deepest = open;
      if (this.#steps > MAX_STEPS) throw new Error("The book is too large");
    };
  }
}

function countClosing(source: string): number {
  let count = 0;
  for (let at = source.indexOf("</"); at >= 0; at = source.indexOf("</", at + 2)) count++;
  return count;
}
