// PTT names a post by its time and a random number: M.1767276000.A.120. The
// article code (AID) #1fLdtW4W holds the same 48 bits in eight characters.

const DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-_";

export const isAid = (text: string) => /^#?[0-9A-Za-z_-]{8}$/.test(text);

export function aidFromFile(name: string): string {
  const [, type, time, random] = /^([MG])\.(\d+)\.A\.([0-9A-F]{1,3})$/.exec(name) ?? [];
  if (!type) throw new TypeError(`Not the file name of a post: ${name}`);
  let bits = (BigInt(type === "M" ? 0 : 1) << 44n) | (BigInt(time!) << 12n) | BigInt(`0x${random}`);
  let aid = "";
  for (let i = 0; i < 8; i++) {
    aid = DIGITS[Number(bits & 63n)] + aid;
    bits >>= 6n;
  }
  return aid;
}

function bitsOf(aid: string): bigint {
  return [...aid.replace(/^#/, "")].reduce((bits, char) => (bits << 6n) | BigInt(DIGITS.indexOf(char)), 0n);
}

export function fileFromAid(aid: string): string {
  const bits = bitsOf(aid);
  const random = (bits & 0xfffn).toString(16).toUpperCase().padStart(3, "0");
  return `${bits >> 44n ? "G" : "M"}.${(bits >> 12n) & 0xffffffffn}.A.${random}`;
}

/** When the post was written, in milliseconds. */
export const timeOfAid = (aid: string) => Number((bitsOf(aid) >> 12n) & 0xffffffffn) * 1000;

export const urlOf = (board: string, aid: string) => `https://www.ptt.cc/bbs/${board}/${fileFromAid(aid)}.html`;

/** The post a ptt.cc address leads to. */
export function fromUrl(url: string): { board: string; aid: string } | undefined {
  const [, board, file] = /\bptt\.cc\/bbs\/([\w-]+)\/([MG]\.\d+\.A\.[0-9A-F]{1,3})(?:\.html)?(?:[?#].*)?$/.exec(url.trim()) ?? [];
  return board && file ? { board, aid: aidFromFile(file) } : undefined;
}
