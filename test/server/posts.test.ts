import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onSmallBbs } from "../support/assistant.ts";
import { fakeTime } from "../support/time.ts";

beforeEach(() => void fakeTime());
afterEach(() => void vi.useRealTimers());

const LINK = "https://www.ptt.cc/bbs/Test/M.1796097700.A.E7C.html";
const OWN = `六點一起吃嗎\n\n--\n※ 發信站: 批踢踢實業坊(ptt.cc), 來自: 203.0.113.7 (臺灣)\n※ 文章網址: ${LINK}`;
const COMMENT = "推 friend: 好                                              12/18 10:05";
const ADDED = "改到晚上七點，地點不變\n※ 編輯: reader (203.0.113.7 臺灣), 12/18/2026 10:10:00";
const read = async (text: string, args: Record<string, unknown> = {}) => (await (await onSmallBbs((bbs) => (bbs.text = text))).call("ptt_read", { post: LINK, ...args })).text;

describe("a post", () => {
  it.each([["a comment", `${OWN}\n${COMMENT}\n${ADDED}`, true], ["no comments", `${OWN}\n${ADDED}`, false]])("shows what its author added below, with %s", async (_, text, heading) => {
    const answer = await read(text);
    expect(answer).toContain("(the author added:) 改到晚上七點，地點不變");
    expect(answer.includes("Comments:")).toBe(heading);
    expect(answer.includes(", no comments")).toBe(!heading);
  });

  it("doesn't mention that it was edited, when that's all", async () => {
    expect(await read(`${OWN}\n※ 編輯: reader (203.0.113.7 臺灣), 12/18/2026 10:10:00`)).not.toMatch(/added|編輯/);
  });
});
