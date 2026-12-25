import { notOnPtt, width } from "./big5uao.ts";
import { PttError } from "./errors.ts";

/** Characters that are keys on PTT, such as Enter, or the start of one. No other character becomes one, also not in Big5. */
const KEYS = /[\0-\x1f\x7f-\x9f]/;

/**
 * The last look at a text, right before it's typed. It says nothing about the
 * text, which can be a password; the checks below say more, and come first.
 */
export function noKeys(text: string | number): string {
  // A number that's too long would be written with letters
  if (typeof text === "number" ? !Number.isSafeInteger(text) : KEYS.test(text)) {
    throw new PttError("invalid_text", "This has control characters or a much too long number in it, which would press keys on PTT. It wasn't typed.");
  }
  return String(text);
}

/**
 * Text that's typed on PTT for the person. A control character would be a key
 * press there, and PTT leaves out what it can't show without saying so: both
 * are turned away before anything is typed.
 */
export function checkText(text: string, what: string, maxWidth?: number): string {
  const clean = text.replace(/\r\n?/g, "\n").replaceAll("\t", "    ").normalize("NFC");
  if (/[\0-\x09\x0b-\x1f\x7f-\x9f]/.test(clean)) throw new PttError("invalid_text", `${what} has control characters in it`);
  const missing = notOnPtt(clean.replaceAll("\n", ""));
  if (missing.length) {
    throw new PttError("invalid_text", `PTT can't show these characters: ${missing.slice(0, 20).join(" ")}. ${what} wasn't sent. Use others instead.`);
  }
  if (maxWidth !== undefined && width(clean) > maxWidth) {
    throw new PttError("invalid_text", `${what} is too long for PTT: ${width(clean)} columns, at most ${maxWidth} fit (a Chinese character takes 2)`);
  }
  return clean;
}

export function checkLine(text: string, what: string, maxWidth?: number): string {
  const line = checkText(text, what, maxWidth).trim();
  if (!line) throw new PttError("invalid_text", `${what} is empty`);
  if (line.includes("\n")) throw new PttError("invalid_text", `${what} has to be a single line`);
  return line;
}

/** Words to search for. Nobody types a tab or a new line there, so they aren't put right as in a text to post. */
export function checkWords(words: string, what: string): string {
  if (KEYS.test(words)) throw new PttError("invalid_text", `${what} has control characters in it, such as a new line, and PTT would take them as keys. Nothing was searched. Use plain words.`);
  return checkLine(words, what);
}

export function checkUserId(id: string): string {
  const user = id.trim();
  if (!/^[A-Za-z][A-Za-z0-9]{1,11}$/.test(user)) throw new PttError("no_such_user", `"${user}" can't be a PTT user name: they have 2 to 12 letters and digits`);
  return user;
}
