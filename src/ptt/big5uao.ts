import { DECODED, ONLY_WRITTEN } from "./big5uao-table.ts";

// Big5-UAO is Big5 with the characters Taiwan's boards added (Japanese,
// Simplified Chinese, symbols). PTT keeps everything in it, also for people who
// connect in UTF-8, and drops characters it doesn't have without a word.

const isTrail = (byte: number) => (byte >= 0x40 && byte <= 0x7e) || (byte >= 0xa1 && byte <= 0xfe);

/** The character of a two-byte code, or "?" when it isn't one. */
export function decodePair(lead: number, trail: number): string {
  if (lead < 0x81 || lead > 0xfe || !isTrail(trail)) return "?";
  return DECODED[(lead - 0x81) * 157 + (trail < 0x7f ? trail - 0x40 : trail - 0x62)]!;
}

let codes: Map<string, number> | undefined;

function table(): Map<string, number> {
  if (codes) return codes;
  codes = new Map();
  for (let i = 0; i < DECODED.length; i++) {
    const trail = i % 157;
    const code = ((Math.floor(i / 157) + 0x81) << 8) | (trail < 63 ? trail + 0x40 : trail + 0x62);
    if (!codes.has(DECODED[i]!)) codes.set(DECODED[i]!, code);
  }
  for (let i = 0; i < ONLY_WRITTEN.length; i += 5) codes.set(ONLY_WRITTEN[i]!, parseInt(ONLY_WRITTEN.slice(i + 1, i + 5), 16));
  return codes;
}

export function encode(text: string): Uint8Array {
  const out: number[] = [];
  for (const char of text) {
    const code = char <= "\x7f" ? char.charCodeAt(0) : (table().get(char) ?? 0x3f);
    if (code > 0xff) out.push(code >> 8, code & 0xff);
    else out.push(code);
  }
  return Uint8Array.from(out);
}

export function decode(bytes: Uint8Array): string {
  let text = "";
  for (let i = 0; i < bytes.length; i++) {
    const byte = bytes[i]!;
    if (byte < 0x80) text += String.fromCharCode(byte);
    else if (byte === 0xff || i + 1 >= bytes.length || !isTrail(bytes[i + 1]!)) text += "?";
    else text += decodePair(byte, bytes[++i]!);
  }
  return text;
}

/** The characters PTT can't show, each once. It would leave them out of a post without saying so. */
export function notOnPtt(text: string): string[] {
  const segments = new Intl.Segmenter("zh-TW", { granularity: "grapheme" }).segment(text);
  const missing = new Set<string>();
  for (const { segment } of segments) {
    if ([...segment].some((char) => char > "\x7f" && !table().has(char))) missing.add(segment);
  }
  return [...missing];
}

/** Columns on the screen, which is also the length in bytes PTT counts with. */
export const width = (text: string) => [...text].reduce((sum, char) => sum + (char > "\x7f" ? 2 : 1), 0);
