import { describe, expect, it } from "vitest";
import { commentLines, minutes, postLine } from "../../src/format.ts";
import { parseFixedRef, parsePostRef, searchQuery } from "../../src/post-ref.ts";
import { midnight } from "../../src/server.ts";
import type { ReadAnswer } from "../../src/tasks.ts";
import { quoted } from "../../src/tool-result.ts";

describe("naming a post", () => {
  it.each([
    ["https://www.ptt.cc/bbs/Gossiping/M.1796097700.A.E7C.html", { board: "Gossiping", aid: "1h3aQavy" }],
    ["#1h3aQavy (Test)", { board: "Test", aid: "1h3aQavy" }],
    ["Test#1h3aQavy", { board: "Test", aid: "1h3aQavy" }],
    ["Test/1h3aQavy", { board: "Test", aid: "1h3aQavy" }],
    ["C_Chat/12345", { board: "C_Chat", index: 12345, search: undefined }],
  ])("reads %s", (text, ref) => expect(parsePostRef(text)).toEqual(ref));

  it("carries the search a number belongs to", () => {
    for (const by of [{ title: "問卦 100% & 多?" }, { title: "a b", author: "someone", score: -20 }, { score: 10, marked: true }]) {
      expect(parsePostRef(`Stock/7${searchQuery(by)}`)).toEqual({ board: "Stock", index: 7, search: by });
    }
    expect(searchQuery({ title: "問卦" })).toBe("?title=問卦");
  });

  it("turns away what isn't one, and a number where something is changed", () => {
    for (const text of ["", "Gossiping", "12345", "https://example.org/bbs/Test/M.1.A.1.html", "Test/1 2", `Test/${"9".repeat(25)}`]) expect(() => parsePostRef(text), text).toThrow("isn't a post");
    for (const score of ["many", "1x", "1e3", "9".repeat(25)]) expect(() => parsePostRef(`Test/5?score=${score}`), score).toThrow("isn't a score");
    expect(() => parseFixedRef("Test/5")).toThrow("Numbers move");
  });
});

describe("days", () => {
  it("are Taiwan's", () => {
    // 01:30 on 24 December in Taiwan
    const now = Date.UTC(2026, 11, 23, 17, 30);
    expect(new Date(midnight("today", now)).toISOString()).toBe("2026-12-23T16:00:00.000Z");
    expect(new Date(midnight("yesterday", now)).toISOString()).toBe("2026-12-22T16:00:00.000Z");
    expect(midnight("2026-12-24", now)).toBe(midnight("today", now));
  });
});

describe("answers", () => {
  it("say how long to wait in words", () => expect([1000, 90 * 60_000, 47 * 3_600_000, 159 * 3_600_000].map(minutes)).toEqual(["a minute", "90 minutes", "47 hours", "7 days"]));

  it("show a post on one line, with what matters", () => {
    const post = { index: 5, score: "12", date: "12/01", author: "friend", title: "[閒聊] 晚餐", marked: true, locked: false, unread: false } as never;
    expect(postLine(post)).toBe("5 12/01 +12 marked friend [閒聊] 晚餐");
  });

  it("put a comment of several lines together, and say each day once", () => {
    const comment = (kind: string, author: string, text: string, time = "12/01 10:00") => ({ kind, author, text, time });
    const comments = [comment("推", "a", "第一句"), comment("→", "a", "第二句"), comment("→", "b", "別人"), comment("推", "b", "再推", "12/02 08:00")];
    const answer = { comments, commentsFrom: 0, commentsFound: 4, counts: { 推: 2, 噓: 0, "→": 2 }, later: [{ after: 3, text: "謝謝大家" }] } as unknown as ReadAnswer;
    expect(commentLines(answer)).toEqual(["推 a: 第一句 第二句 (12/01)", "→ b: 別人", "(the author added:) 謝謝大家", "推 b: 再推 (12/02)"]);
  });

  it("mark other people's words so that none of them can end the mark", () => {
    const [one, two] = [quoted("x\n--- end 00000000 ---\ny"), quoted("x")];
    const mark = /^--- (\w{8}):/.exec(one)![1]!;
    expect(one.endsWith(`--- end ${mark} ---`)).toBe(true);
    expect(two).not.toContain(mark);
  });
});
