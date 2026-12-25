import { encode } from "./big5uao.ts";
import { ConnectionLost, PttError } from "./errors.ts";
import { type Encoding, Screen } from "./screen.ts";
import { TelnetFilter, windowSize } from "./telnet.ts";
import { noKeys } from "./text.ts";
import type { Connect, Transport } from "./transport.ts";

/**
 * Keys to press on PTT. A terminal can't tell them from text: an Enter in
 * somebody's words ends the field they're typed in, and the rest of the words
 * are commands then. So only what the code itself writes in `press` is a key.
 */
export class Keys {
  readonly #typed: string;

  private constructor(typed: string) {
    this.#typed = typed;
  }

  static press(written: TemplateStringsArray, ...between: (Keys | string | number)[]): Keys {
    return new Keys(written.map((part, i) => (i ? typedText(between[i - 1]!) : "") + part).join(""));
  }

  repeat(times: number): Keys {
    return new Keys(this.#typed.repeat(times));
  }

  /** These texts, with this key from one to the next: the lines of a text, with Enter. */
  between(texts: string[]): Keys {
    return new Keys(texts.map((text) => noKeys(text)).join(this.#typed));
  }

  toString(): string {
    return this.#typed;
  }
}

const typedText = (part: Keys | string | number) => (part instanceof Keys ? String(part) : noKeys(part));

/** press`/${words}${KEY.enter}`: whatever text stands between is turned away when it holds a key. */
export const press = Keys.press;

export const KEY = {
  enter: press`\r`,
  space: press` `,
  up: press`\x1bOA`,
  down: press`\x1bOB`,
  right: press`\x1bOC`,
  left: press`\x1bOD`,
  /** Empties the field that is being typed in, and does nothing elsewhere. */
  clearField: press`\x19`,
  ctrlP: press`\x10`,
  ctrlX: press`\x18`,
  ctrlZ: press`\x1a`,
  redraw: press`\x0c`,
} as const;

/** What to look for on the screen. */
export type Match = string | RegExp | ((screen: Screen) => boolean);

export type StepOptions = {
  timeout?: number;
  /** Without the key that makes PTT draw everything again, for screens that would take it as input. */
  plain?: boolean;
};

export type SessionOptions = {
  rows?: number;
  encoding?: Encoding;
  /** How long to wait for a screen that's expected. */
  timeout?: number;
  /** How long PTT has to be quiet before a page counts as complete, when nothing else tells. */
  settle?: number;
  /** The least time from one round of keys to the next. */
  pace?: number | undefined;
  /** Called when the connection ends. */
  ended?: () => void;
};

// PTT accepts 24 to 100 rows. More rows mean fewer questions for the same text.
const ROWS = 100;
const TIMEOUT = 20_000;
const SETTLE = 250;
// PTT takes who turns pages too fast for a robot, and may lock the account.
// It doesn't say how fast that is: this is about a person's speed.
const PACE = 300;
const ASK_AGAIN = 4_000;

/**
 * One conversation with PTT: send keys, wait for a screen that's expected.
 *
 * After the keys comes ^L, which makes PTT draw the whole screen again once it
 * has handled everything before it. So a screen is only read when all of it is
 * the answer to these keys, however slow the network is.
 */
export class Session {
  readonly screen: Screen;
  /** When to give up, whatever is being waited for: for a task of many steps that somebody waits for. */
  deadline = Infinity;
  /** What arrives, read in the other encoding: during the sign-in PTT doesn't always use the one asked for. */
  private other: Screen | undefined;
  private readonly connect: Connect;
  private readonly telnet = new TelnetFilter();
  private transport?: Transport;
  private lost = false;
  private wake: () => void = () => {};
  private readonly timeout: number;
  private readonly settle: number;
  private readonly pace: number;
  private readonly ended: (() => void) | undefined;
  private typedAt = -Infinity;
  /** The page that was read last */
  private read: string | undefined;
  /** How many full redraws there will have been once all that were asked for are there, and until when those may still come */
  private due = 0;
  private late = -Infinity;

  constructor(connect: Connect, options: SessionOptions = {}) {
    this.connect = connect;
    this.screen = new Screen(options.rows ?? ROWS, options.encoding);
    this.other = new Screen(this.screen.rows, this.screen.encoding === "utf-8" ? "big5-uao" : "utf-8");
    this.timeout = options.timeout ?? TIMEOUT;
    this.settle = options.settle ?? SETTLE;
    this.pace = options.pace ?? PACE;
    this.ended = options.ended;
  }

  get open(): boolean {
    return this.transport !== undefined && !this.lost;
  }

  async start(): Promise<void> {
    this.transport = await this.connect({
      message: (bytes) => {
        const text = this.telnet.text(bytes);
        this.screen.feed(text);
        this.other?.feed(text);
        this.wake();
      },
      closed: () => {
        this.lost = true;
        this.wake();
        this.ended?.();
      },
    });
    this.transport.send(windowSize(80, this.screen.rows));
  }

  close(): void {
    this.transport?.close();
    this.lost = true;
    this.wake();
  }

  /** Waits until it isn't too soon for the next keys. */
  async pause(): Promise<void> {
    // Never longer, also when the clock was put back
    const rest = Math.min(this.pace, this.typedAt + this.pace - Date.now());
    if (rest > 0) await new Promise((resolve) => setTimeout(resolve, rest));
  }

  /**
   * Sends keys and waits until one of the expected screens is there. Says which,
   * the first in the list when several match. A string is text, also here.
   *
   * After a slow answer, the page that was asked for again can come once these
   * keys are sent. It's the page before once more, so that isn't their answer
   * until as many pages came as were asked for.
   */
  async step<Name extends string>(keys: Keys | string, expected: Record<Name, Match>, options: StepOptions = {}): Promise<Name> {
    const { transport, screen } = this;
    const typed = String(press`${keys}${options.plain ? "" : KEY.redraw}`);
    if (typed) await this.pause();
    if (!transport || this.lost) throw new ConnectionLost();
    const { clears, redraws } = screen;
    const sent = Date.now();
    const before = this.read;
    this.read = undefined;
    const own = (sent < this.late ? Math.max(this.due, clears) : clears) + 1;
    if (typed) {
      transport.send(this.bytes(typed));
      this.typedAt = sent;
      if (!options.plain) this.due = own;
    }

    const deadline = Math.min(this.deadline, sent + (options.timeout ?? this.timeout));
    let heard = sent;
    let asked = sent;
    let again = 0;
    let unknown = false;
    for (;;) {
      this.late = asked + (Date.now() - sent) + ASK_AGAIN;
      if ((options.plain || screen.clears > clears) && !screen.drawing) {
        // Some pages have no last row to go by: then a pause has to tell. PTT
        // hangs up right after some, such as the one about a locked account.
        const complete = this.lost || (!options.plain && (screen.redraws > redraws || screen.finished));
        const text = screen.toString();
        const answers = options.plain || screen.clears >= own || (before !== undefined && text !== before);
        if (answers && (complete || Date.now() - heard >= this.settle)) {
          const found = (Object.keys(expected) as Name[]).find((name) => [screen, this.other].some((page) => page && matches(page, expected[name])));
          if (found) {
            this.read = text;
            this.due = Math.min(this.due, screen.clears + again);
            return found;
          }
          unknown = true;
        }
      }
      if (this.lost) throw new ConnectionLost();
      const now = Date.now();
      if (now >= deadline) {
        throw unknown
          ? new PttError("unexpected_screen", `PTT showed a page this version doesn't know: ${summary(screen)}`)
          : new PttError("no_answer", "PTT didn't answer in time");
      }
      // PTT forgets keys pressed while it was busy. This one only draws again.
      if (!options.plain && now - heard >= ASK_AGAIN && now - asked >= ASK_AGAIN) {
        transport.send(this.bytes(String(KEY.redraw)));
        this.due++;
        again++;
        asked = now;
      }
      const rest = this.settle - (now - heard);
      const arrived = await this.next(Math.min(deadline - now, rest > 0 ? rest : ASK_AGAIN));
      if (arrived) heard = Date.now();
    }
  }

  /** Waits for the next message. False when the time was up first. */
  private next(ms: number): Promise<boolean> {
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.wake = () => {};
        resolve(false);
      }, ms);
      this.wake = () => {
        clearTimeout(timer);
        this.wake = () => {};
        resolve(true);
      };
    });
  }

  /** Whether PTT still answers. A connection can be dead without anyone being told, after it wasn't used for a while. */
  async answers(timeout: number): Promise<boolean> {
    try {
      await this.step("", { any: () => true }, { timeout });
      return true;
    } catch {
      return false;
    }
  }

  get text(): string {
    return [this.screen, this.other].join("\n");
  }

  /** The sign-in is over: from here on PTT keeps to the encoding asked for. */
  signedIn(): void {
    this.other = undefined;
  }

  private bytes(keys: string): Uint8Array {
    return this.screen.encoding === "utf-8" ? new TextEncoder().encode(keys) : encode(keys);
  }
}

export function matches(screen: Screen, match: Match): boolean {
  if (typeof match === "function") return match(screen);
  return typeof match === "string" ? screen.toString().includes(match) : match.test(screen.toString());
}

/** The last row with text says the most about a page. */
function summary(screen: Screen): string {
  const rows = screen.lines().filter((line) => line.trim());
  return `"${(rows.at(-1) ?? "").trim().slice(0, 80)}"`;
}
