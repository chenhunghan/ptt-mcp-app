import { describe, expect, it } from "vitest";
import { aidFromFile, fileFromAid, fromUrl, isAid, timeOfAid, urlOf } from "../../src/ptt/aid.ts";
import { decode, encode, notOnPtt, width } from "../../src/ptt/big5uao.ts";
import { Screen } from "../../src/ptt/screen.ts";
import { TelnetFilter, windowSize } from "../../src/ptt/telnet.ts";
import { KEY, Session, press } from "../../src/ptt/session.ts";
import { checkText } from "../../src/ptt/text.ts";

describe("Big5-UAO", () => {
  it("keeps Taiwan's characters, and the ones UAO added", () => {
    for (const text of ["批踢踢實業坊", "ひらがなカタカナ", "简体字", "￣︶￣ ▁▂▃ ㄅㄆㄇ ① ㊣ …"]) expect(decode(encode(text))).toBe(text);
    expect([...encode("許功蓋")]).toEqual([0xb3, 0x5c, 0xa5, 0x5c, 0xbb, 0x5c]);
  });

  it("says which characters PTT can't show", () => {
    expect(notOnPtt("好😀的👨‍👩‍👧，한")).toEqual(["😀", "👨‍👩‍👧", "한"]);
    expect(notOnPtt("一般的文字 ABC")).toEqual([]);
  });

  it("counts columns as PTT does", () => expect(width("中文 ab")).toBe(7));
});

/** Every character that's a key on PTT, or was one on some terminal */
const KEYS = [...Array(0x20).keys(), ...Array.from({ length: 0x21 }, (_, i) => 0x7f + i)].map((code) => String.fromCharCode(code));

describe("text to type", () => {
  it("is never a key, also when nobody looked at it before", async () => {
    let typed = "";
    const session = new Session(async () => ({ send: (bytes) => void (typed += Buffer.from(bytes).toString("latin1")), close() {} }), { timeout: 10, pace: 0 });
    await session.start();
    typed = "";
    for (const key of KEYS) {
      for (const text of [key, `x${key}y`, `x${key}`]) {
        expect(() => press`/${text}${KEY.enter}`, JSON.stringify(text)).toThrow(/would press keys/);
        expect(() => KEY.enter.between(["x", text]), JSON.stringify(text)).toThrow(/would press keys/);
        await expect(session.step(text, { any: () => true }), JSON.stringify(text)).rejects.toThrow(/would press keys/);
      }
    }
    // Put together without `press`, it's text again
    await expect(session.step(`/晚餐${KEY.enter}`, { any: () => true })).rejects.toThrow(/would press keys/);
    for (const number of [1e25, Infinity, NaN, 1.5]) expect(() => press`${number}`).toThrow(/too long number/);
    expect(typed).toBe("");
    expect(String(press`/${"晚餐 [1] (a/b)?"}${KEY.enter}${-20}`)).toBe("/晚餐 [1] (a/b)?\r-20");
    expect(String(KEY.enter.between(["一", "", "二"]))).toBe("一\r\r二");
  });

  it("holds no key after it became Big5 either", () => {
    const keys: string[] = [];
    // The halves of a character are bytes of their own; 0xff would be a command of telnet
    for (let code = 0xa0; code <= 0x10ffff; code++) {
      if (encode(String.fromCodePoint(code)).some((byte) => byte < 0x20 || byte === 0x7f || byte === 0xff)) keys.push(code.toString(16));
    }
    expect(keys).toEqual([]);
  });

  it("is refused when it holds a key", () => {
    for (const text of ["\x1b[A", "a\x03b", "\x18", "a\x7f", "\x9bA"]) expect(() => checkText(text, "The text")).toThrow(/control characters/);
    expect(checkText("一\r\n二\ta", "The text")).toBe("一\n二    a");
  });
});

describe("article codes", () => {
  it("lead to the file and back", () => {
    // As PTT's own Q page shows them on the local BBS
    expect(aidFromFile("M.1798027116.A.04C")).toBe("1hAxTi1C");
    expect(fileFromAid("1hAxTi1C")).toBe("M.1798027116.A.04C");
    expect(timeOfAid("#1hAxTi1C")).toBe(1798027116000);
    expect(urlOf("Python", "1hAxTi1C")).toBe("https://www.ptt.cc/bbs/Python/M.1798027116.A.04C.html");
  });

  it("are read from addresses", () => {
    const post = { board: "Python", aid: "1hAxTi1C" };
    expect(fromUrl("https://www.ptt.cc/bbs/Python/M.1798027116.A.04C.html")).toEqual(post);
    expect(fromUrl(" ptt.cc/bbs/Python/M.1798027116.A.04C.html?from=x#y ")).toEqual(post);
    expect(fromUrl("https://www.ptt.cc/bbs/Python/index.html")).toBeUndefined();
    expect(isAid("1hAxTi1")).toBe(false);
  });
});

describe("the screen", () => {
  const screen = (text: string | Uint8Array, rows = 24, encoding: "utf-8" | "big5-uao" = "utf-8") => {
    const s = new Screen(rows, encoding);
    s.feed(typeof text === "string" ? new TextEncoder().encode(text) : text);
    return s;
  };

  it("follows the cursor", () => {
    const s = screen("\x1b[2;3Hab\x1b[1;1H中\x1b[Cx\x1b[24;80Hz\x1b[3;1Hlong\x1b[3;2H\x1b[K");
    expect(s.lines().slice(0, 3)).toEqual(["中 x", "  ab", "l"]);
    expect(s.text(23, 79)).toBe("z");
  });

  it("puts a character together whose halves have different colours", () => {
    const [lead, trail] = encode("雙");
    expect(screen(Uint8Array.from([0x1b, 0x5b, 0x33, 0x31, 0x6d, lead!, 0x1b, 0x5b, 0x33, 0x34, 0x6d, trail!]), 24, "big5-uao").text(0).trim()).toBe("雙");
  });

  it("doesn't show half a character that was written over", () => {
    expect(screen("中文\x1b[1;2Hx").lines()[0]).toBe(" x文");
  });

  it("knows when PTT has drawn everything", () => {
    const s = screen("\x1b[H\x1b[Jtop");
    expect([s.clears, s.finished]).toEqual([1, false]);
    s.feed(new TextEncoder().encode("\x1b[24;1Hmenu (h)說明"));
    expect(s.finished).toBe(true);
  });

  it("ignores the title and link commands", () => {
    expect(screen("a\x1b]0;title\x07b\x1b]8;;https://example.org\x1b\\c\x1b(Bd").lines()[0]).toBe("abcd");
  });
});

describe("telnet", () => {
  it("takes its commands out, also when one is split over two messages", () => {
    const filter = new TelnetFilter();
    const stream = [0x61, 0xff, 0xfd, 0x1f, 0x62, 0xff, 0xfa, 0x18, 0x01, 0xff, 0xf0, 0x63, 0xff, 0xff];
    const out = stream.flatMap((byte) => [...filter.text(Uint8Array.from([byte]))]);
    expect(out).toEqual([0x61, 0x62, 0x63, 0xff]);
  });

  it("tells PTT how many rows there are", () => {
    expect([...windowSize(80, 100)]).toEqual([0xff, 0xfb, 0x1f, 0xff, 0xfa, 0x1f, 0, 80, 0, 100, 0xff, 0xf0]);
  });
});
