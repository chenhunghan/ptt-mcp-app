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
    expect(answer).not.toContain("※ 編輯");
    expect(answer.includes("Comments:")).toBe(heading);
    expect(answer.includes(", no comments")).toBe(!heading);
  });

  it("goes on in parts where its author added a lot below", async () => {
    const line = "z".repeat(78);
    const text = `${OWN}\n${Array(85).fill(line).join("\n")}\n${ADDED.split("\n")[1]}`;
    const first = await read(text);
    const next = Number(/text_from=(\d+)/.exec(first)![1]);
    const second = await read(text, { text_from: next });
    expect(second).not.toContain("text_from");
    const count = (answer: string) => answer.match(/z/g)!.length;
    expect(count(first) + count(second)).toBe(85 * 78);
    expect(second).not.toContain("六點一起吃嗎");
  });

  it("leaves out what its author added when no comments are asked for", async () => {
    expect(await read(`${OWN}\n${ADDED}\n${COMMENT}`, { comments_count: 0 })).not.toContain("the author added");
  });

  it("isn't said to have no comments when it isn't known where they start", async () => {
    // Its author can take PTT's lines out, and the comments are read as text
    const answer = await read(`六點一起吃嗎\n${COMMENT}`);
    expect(answer).toContain("推 friend: 好");
    expect(answer).not.toContain("no comments");
    expect(answer).toContain("Comments, if there are any, stand at the end of the text.");
  });

  it("isn't said to have so many comments, or none, when it's too long to read", async () => {
    const { bbs, call } = await onSmallBbs((it) => ([it.text, it.endless] = [OWN, true]));
    const answer = async (args = {}) => (await call("ptt_read", { post: LINK, ...args })).text;
    expect(await answer()).toMatch(/, at least 59 comments: 推 59/);
    expect(await answer({ comments_by: "nobody" })).toMatch(/No comments by nobody in the part that was read\./);
    // Not even its own text ends
    bbs.text = "六點一起吃嗎";
    const long = await answer();
    expect(long).not.toContain("no comments");
    expect(long).toContain("The post is longer than this server reads. The rest, with newer comments, is at the link.");
  });

  it("doesn't mention that it was edited, when that's all", async () => {
    expect(await read(`${OWN}\n※ 編輯: reader (203.0.113.7 臺灣), 12/18/2026 10:10:00`)).not.toMatch(/added|編輯/);
  });
});

describe("a list of posts", () => {
  it("isn't called empty when it can't be read", async () => {
    const { bbs, call } = await onSmallBbs((it) => (it.dated = "12-18 "));
    expect((await call("ptt_posts", { board: "Test" })).text).toBe("This version can't read PTT's list of posts on Test.");
    bbs.dated = "112/18";
    expect((await call("ptt_posts", { board: "Test" })).text).toMatch(/^Test: 1 of /);
    // Only the newest one. There's no post 1 on this small BBS either
    bbs.below = "      3 + 112-18 friend       □ 別的";
    expect((await call("ptt_posts", { board: "Test" })).text).toMatch(/^Test: 1 of 3 posts[^]*\n2 more couldn't be read by this version\./);
    // All were looked at, so there are no older ones to ask for
    expect((await call("ptt_posts", { board: "Test" })).text).not.toContain("before=");
    bbs.below = "";
    // Only the page with the older ones
    Object.defineProperty(bbs, "dated", { get: () => (/\$[^$]*\d\r[^$]*$/.test(bbs.typed) ? "12-18 " : "112/18") });
    expect((await call("ptt_posts", { board: "Test", before: 2 })).text).toBe("This version can't read PTT's list of posts on Test.");
    // Only the page with the newest ones
    Object.defineProperty(bbs, "dated", { get: () => (/\$[^$]*\d\r[^$]*$/.test(bbs.typed) ? "112/18" : "12-18 ") });
    expect((await call("ptt_posts", { board: "Test", before: 3 })).text).toMatch(/^Test: 1 of /);
  });
});
