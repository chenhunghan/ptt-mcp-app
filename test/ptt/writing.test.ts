import { describe, expect, it } from "vitest";
import { comment } from "../../src/ptt/comment.ts";
import { deleteMail, listMails, readMail, sendMail } from "../../src/ptt/mail.ts";
import { readPost } from "../../src/ptt/read.ts";
import { deletePost, post, reply } from "../../src/ptt/write.ts";
import { RECORDING } from "../support/ptt.ts";
import { signedIn } from "../support/session.ts";

const refusal = (code: string) => expect.objectContaining({ code });
/** The codes of posts that are on the local BBS from the start. */
const CODE = { noComments: 249, mine: 250 } as const;

async function codeOf(session: Parameters<typeof readPost>[0], index: number): Promise<string> {
  return (await readPost(session, { board: "Test", index })).aid!;
}

describe("comments", () => {
  it("adds one, and never a different one than asked for", async () => {
    const { session } = await signedIn("writing/comment", { as: "friend" });
    const aid = await codeOf(session, CODE.noComments);
    expect(await comment(session, "Test", aid, "推", "說得好")).toMatchObject({ title: "[問題] 沒有推文" });
    // PTT turns a second 推 into → when it comes soon after
    await expect(comment(session, "Test", aid, "推", "再一個")).rejects.toThrow(/only takes → here|再等/);
    const { comments } = await readPost(session, { board: "Test", aid });
    expect(comments).toEqual([{ kind: "推", author: "friend", text: "說得好", time: expect.stringMatching(/^\d\d\/\d\d \d\d:\d\d$/) }]);
  });

  it("only takes → on the person's own post, and refuses what would be cut off", async () => {
    const { session, ptt } = await signedIn("writing/comment-own");
    const aid = await codeOf(session, CODE.mine);
    await expect(comment(session, "Test", aid, "推", "自己推")).rejects.toThrow(/only takes → here, not 推, because it's the person's own post/);
    await expect(comment(session, "Test", aid, "→", "很長".repeat(30))).rejects.toThrow(/too long: at most \d+ columns/);
    expect(ptt.sent()).not.toContain("y\r\f");
    await comment(session, "Test", aid, "→", "補充一下");
    expect((await readPost(session, { board: "Test", aid })).comments.at(-1)).toMatchObject({ kind: "→", text: "補充一下" });
  });
});

describe("posts", () => {
  it("posts, and says where", async () => {
    const { session } = await signedIn("writing/post");
    const text = "第一行\n\n  縮排的一行\n最後一行";
    const written = await post(session, "reader", { board: "Test", category: "心得", title: "新的文章", body: text });
    expect(written).toMatchObject({ board: "Test", title: "[心得] 新的文章", url: expect.stringContaining("https://www.ptt.cc/bbs/Test/M.") });
    expect(await readPost(session, { board: "Test", aid: written.aid! })).toMatchObject({ author: "reader", title: "[心得] 新的文章", body: text, comments: [] });
  });

  it("takes the kind from the title, and asks for one otherwise", async () => {
    const { session, ptt } = await signedIn("writing/kinds");
    await expect(post(session, "reader", { board: "Test", title: "沒有分類", body: "x" })).rejects.toThrow(/Choose the kind of post for this board: 問題, 建議/);
    await expect(post(session, "reader", { board: "Test", category: "沒有", title: "a", body: "x" })).rejects.toThrow(/has no kind "沒有"/);
    expect(await post(session, "reader", { board: "Test", title: "[閒聊] 標題裡的分類", body: "x" })).toMatchObject({ title: "[閒聊] 標題裡的分類" });
    expect(ptt.sent().match(/s\r\f/g)).toHaveLength(1);
  });

  it("shows the board's form instead of posting without it", async () => {
    const { session, ptt } = await signedIn("writing/form");
    const question = { board: "Python", category: "問題", title: "怎麼排序" };
    await expect(post(session, "reader", { ...question, body: "請問 list 怎麼排序？" })).rejects.toMatchObject({ code: "invalid_text", template: expect.stringContaining("【作業系統】") });
    expect(ptt.sent()).not.toContain("s\r\f");
    const body = "【作業系統】\nmacOS\n【問題敘述】\n請問 list 怎麼排序？";
    const { aid } = await post(session, "reader", { ...question, body });
    expect((await readPost(session, { board: "Python", aid: aid! })).body).toBe(body);
  });

  it("types nothing that PTT would change", async () => {
    const { session, ptt } = await signedIn("writing/refused");
    const before = ptt.sent();
    await expect(post(session, "reader", { board: "Test", category: "心得", title: "表情", body: "很好😀" })).rejects.toThrow(/can't show these characters: 😀/);
    await expect(post(session, "reader", { board: "Test", category: "心得", title: "鍵", body: "\x18s\r" })).rejects.toEqual(refusal("invalid_text"));
    await expect(post(session, "reader", { board: "Test", category: "心得", title: "兩\n行", body: "x" })).rejects.toThrow(/single line/);
    expect(ptt.sent()).toBe(before);
    await expect(post(session, "reader", { board: "Test", category: "心得", title: "很長的標題".repeat(8), body: "x" })).rejects.toThrow(/too long: at most \d+ columns/);
  });

  it("says why an account can't post", async () => {
    const { session } = await signedIn("writing/newcomer", { as: "newcomer" });
    await expect(post(session, "newcomer", { board: "Test", category: "心得", title: "x", body: "x" })).rejects.toMatchObject({ code: "not_allowed", message: expect.stringContaining("PTT says") });
  });

  it("replies", async () => {
    const { session } = await signedIn("writing/reply");
    const written = await reply(session, "reader", "Test", await codeOf(session, CODE.noComments), "我來回答。");
    expect(written).toMatchObject({ title: "Re: [問題] 沒有推文", to: { author: "stranger" } });
    expect((await readPost(session, { board: "Test", aid: written.aid! })).body).toContain("我來回答。");
  });
});

describe.skipIf(RECORDING)("a write whose answer doesn't arrive", () => {
  const twice = /y\r\f[^]*y\r\f/;

  it.each(["dropAfter", "silentAfter"] as const)("is reported as unknown, and sent once (%s)", async (how) => {
    const { session, ptt } = await signedIn("writing/comment-own", { [how]: "y\r\f", timeout: 1000 });
    const aid = await codeOf(session, CODE.mine);
    await comment(session, "Test", aid, "推", "自己推").catch(() => {});
    await comment(session, "Test", aid, "→", "很長".repeat(30)).catch(() => {});
    await expect(comment(session, "Test", aid, "→", "補充一下")).rejects.toMatchObject({ code: "result_unknown", message: expect.stringContaining("may or may not") });
    expect(ptt.sent()).toContain("y\r\f");
    expect(ptt.sent()).not.toMatch(twice);
  });
});

describe("mail", () => {
  it("lists, reads and deletes", async () => {
    const { session, ptt } = await signedIn("writing/mail");
    const { mails, used, capacity } = await listMails(session, 25);
    expect(mails.map((mail) => mail.index)).toEqual(Array.from({ length: 25 }, (_, i) => i + 3));
    expect(mails.filter((mail) => mail.unread)).toHaveLength(7);
    expect(used).toBe(27);
    expect(capacity!).toBeGreaterThan(used!);
    expect(await readMail(session, 5)).toMatchObject({ index: 5, author: "friend", title: "第 5 封信", body: "你好，\n\n這是第 5 封信。", cut: false });
    // The numbers move with every deletion
    await expect(deleteMail(session, 5, "第 6 封信")).rejects.toEqual(refusal("changed_meanwhile"));
    expect(ptt.sent()).not.toMatch(/d\f/);
    expect(await deleteMail(session, 5, "第 5 封信")).toMatchObject({ author: "friend" });
    expect(await readMail(session, 5)).toMatchObject({ title: "第 6 封信" });
    await expect(readMail(session, 99)).rejects.toEqual(refusal("no_such_mail"));
  });

  it("sends", async () => {
    const { session } = await signedIn("writing/mail-send");
    await expect(sendMail(session, "nobodyhere", "x", "y")).rejects.toEqual(refusal("no_such_user"));
    await sendMail(session, "reader", "給自己的信", "第一行\n第二行");
    const { mails } = await listMails(session, 1);
    expect(mails[0]).toMatchObject({ unread: true, author: "reader", title: "給自己的信" });
    expect((await readMail(session, mails[0]!.index)).body).toContain("第一行\n第二行");
  });
});

// The last one: the numbers of the posts after it move
describe("deleting", () => {
  it("deletes the person's own posts only", async () => {
    const { session, ptt } = await signedIn("writing/delete");
    await expect(deletePost(session, "reader", "Test", await codeOf(session, CODE.noComments))).rejects.toThrow(/by stranger/);
    expect(ptt.sent()).not.toContain("dy");
    const mine = await codeOf(session, CODE.mine);
    expect(await deletePost(session, "reader", "Test", mine)).toMatchObject({ title: "[閒聊] 我自己的文章" });
    await expect(readPost(session, { board: "Test", aid: mine })).rejects.toEqual(expect.objectContaining({ name: "PttError" }));
  });
});
