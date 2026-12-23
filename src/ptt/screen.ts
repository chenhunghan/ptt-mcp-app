import { decodePair } from "./big5uao.ts";

const COLUMNS = 80;

type State = "text" | "escape" | "csi" | "osc" | "osc-escape" | "charset";

/**
 * Which characters PTT sends: UTF-8 when the user name ends in a comma, else
 * Big5-UAO. That's what PTT keeps, so nothing is lost in it. In UTF-8, a
 * character in two colours arrives as "??" (seen on PTT's own software).
 */
export type Encoding = "utf-8" | "big5-uao";

/**
 * The 80 columns PTT draws on. Everything that isn't ASCII takes two of them:
 * PTT counts bytes of Big5, not what a font would do.
 */
export class Screen {
  readonly rows: number;
  readonly encoding: Encoding;
  private cells: string[][];
  private x = 0;
  private y = 0;
  private saved = { x: 0, y: 0 };
  private state: State = "text";
  private parameters = "";
  private pending: number[] = [];
  /** How often everything was wiped, which starts a full redraw. */
  clears = 0;
  /** Full redraws whose end PTT marked. */
  redraws = 0;
  /** PTT is in the middle of drawing. */
  drawing = false;
  private clearsBefore = 0;
  private placedCursor = false;

  constructor(rows: number, encoding: Encoding = "big5-uao") {
    this.rows = rows;
    this.encoding = encoding;
    this.cells = Array.from({ length: rows }, blankRow);
  }

  feed(bytes: Uint8Array): void {
    for (const byte of bytes) this.byte(byte);
  }

  /** The rows as text, without the blanks at their ends. */
  lines(): string[] {
    return this.cells.map((row) => row.join("").trimEnd());
  }

  /** One row, or a part of it given in columns. A character cut in half is left out. */
  text(row: number, from = 0, to = COLUMNS): string {
    const cells = this.cells[row];
    if (!cells) return "";
    let text = "";
    for (let x = from; x < to; x++) {
      // A two-column character is stored in its first cell, and its second one is empty
      if (cells[x + 1] === "" && x + 1 >= to) break;
      text += cells[x];
    }
    return text;
  }

  get cursor() {
    return { row: this.y, column: this.x };
  }

  /**
   * PTT draws from top to bottom and then puts the cursor where it belongs. So
   * once the last row is there to its end, nothing more is coming.
   */
  get finished(): boolean {
    const last = this.cells.at(-1)!.join("").trimEnd();
    return last !== "" && (this.placedCursor || /(說明|繼續\]|▄▄)$/.test(last));
  }

  toString(): string {
    return this.lines().join("\n");
  }

  private byte(byte: number): void {
    switch (this.state) {
      case "text":
        // The second half of a Big5 character can look like ASCII
        if (byte >= 0x80 || (this.encoding === "big5-uao" && this.pending.length && byte >= 0x40)) return this.wide(byte);
        if (byte === 0x1b) {
          this.state = "escape";
          return;
        }
        // What's left of a character that never became whole
        if (this.pending.length) {
          this.pending = [];
          this.put("?");
        }
        return this.control(byte);
      case "escape":
        this.state = byte === 0x5b ? "csi" : byte === 0x5d ? "osc" : byte === 0x28 || byte === 0x29 ? "charset" : "text";
        this.parameters = "";
        if (byte === 0x44) this.lineFeed(); // ESC D
        else if (byte === 0x4d) this.reverseLineFeed(); // ESC M
        return;
      case "charset":
        this.state = "text";
        return;
      case "csi":
        if (byte >= 0x40 && byte <= 0x7e) {
          this.state = "text";
          this.command(String.fromCharCode(byte));
        } else this.parameters += String.fromCharCode(byte);
        return;
      case "osc":
        if (byte === 0x07) this.state = "text";
        else if (byte === 0x1b) this.state = "osc-escape";
        return;
      case "osc-escape":
        this.state = byte === 0x5c ? "text" : "osc";
    }
  }

  private wide(byte: number): void {
    this.pending.push(byte);
    const [lead] = this.pending as [number];
    if (this.encoding === "big5-uao") {
      // Colour codes may sit between the two halves: pending outlives them
      if (this.pending.length === 2) this.whole(decodePair(lead, byte));
      return;
    }
    const length = lead >= 0xf0 ? 4 : lead >= 0xe0 ? 3 : lead >= 0xc0 ? 2 : 1;
    if (length === 1 || (this.pending.length > 1 && (byte & 0xc0) !== 0x80)) this.whole("?");
    else if (this.pending.length === length) this.whole(new TextDecoder().decode(Uint8Array.from(this.pending)));
  }

  private whole(char: string): void {
    this.pending = [];
    this.put(char);
  }

  private put(char: string): void {
    this.placedCursor = false;
    const size = char > "\x7f" ? 2 : 1;
    if (this.x + size > COLUMNS) {
      this.x = 0;
      this.lineFeed();
    }
    const row = this.cells[this.y]!;
    // Writing over half of a two-column character leaves a blank in the other half
    if (row[this.x] === "" && this.x > 0) row[this.x - 1] = " ";
    if (row[this.x + size] === "") row[this.x + size] = " ";
    row[this.x] = char;
    if (size === 2) row[this.x + 1] = "";
    this.x += size;
  }

  private control(byte: number): void {
    if (byte >= 0x20 && byte < 0x7f) this.put(String.fromCharCode(byte));
    else if (byte === 0x08) this.x = Math.max(0, this.x - 1);
    else if (byte === 0x0a) this.lineFeed();
    else if (byte === 0x0d) this.x = 0;
  }

  private lineFeed(): void {
    if (this.y < this.rows - 1) this.y++;
    else {
      this.cells.shift();
      this.cells.push(blankRow());
    }
  }

  private reverseLineFeed(): void {
    if (this.y > 0) this.y--;
    else {
      this.cells.pop();
      this.cells.unshift(blankRow());
    }
  }

  private erase(row: number, from: number, to: number): void {
    const cells = this.cells[row]!;
    if (cells[from] === "" && from > 0) cells[from - 1] = " ";
    if (cells[to] === "") cells[to] = " ";
    cells.fill(" ", from, to);
  }

  private command(name: string): void {
    this.placedCursor = name === "H";
    if (this.parameters.startsWith("?")) {
      if (this.parameters !== "?2026") return;
      this.drawing = name === "h";
      if (this.drawing) this.clearsBefore = this.clears;
      else if (this.clears > this.clearsBefore) this.redraws++;
      return;
    }
    const numbers = this.parameters.split(";").map((part) => Number.parseInt(part, 10) || 0);
    const first = numbers[0] ?? 0;
    const count = Math.max(1, first);
    const row = (value: number) => Math.min(this.rows - 1, Math.max(0, value));
    const column = (value: number) => Math.min(COLUMNS - 1, Math.max(0, value));
    switch (name) {
      case "H":
      case "f":
        this.y = row(first - 1);
        this.x = column((numbers[1] ?? 0) - 1);
        break;
      case "A":
        this.y = row(this.y - count);
        break;
      case "B":
        this.y = row(this.y + count);
        break;
      case "C":
        this.x = column(this.x + count);
        break;
      case "D":
        this.x = column(this.x - count);
        break;
      case "s":
        this.saved = { x: this.x, y: this.y };
        break;
      case "u":
        ({ x: this.x, y: this.y } = this.saved);
        break;
      case "K":
        this.erase(this.y, first === 0 ? Math.min(this.x, COLUMNS) : 0, first === 1 ? Math.min(this.x + 1, COLUMNS) : COLUMNS);
        break;
      case "J":
        if (first === 0) this.erase(this.y, Math.min(this.x, COLUMNS), COLUMNS);
        if (first === 1) this.erase(this.y, 0, Math.min(this.x + 1, COLUMNS));
        this.cells.forEach((_, y) => {
          if (first >= 2 || (first === 0 && y > this.y) || (first === 1 && y < this.y)) this.cells[y] = blankRow();
        });
        if (first >= 2 || (first === 0 && this.x === 0 && this.y === 0)) this.clears++;
    }
  }
}

const blankRow = (): string[] => Array<string>(COLUMNS).fill(" ");
