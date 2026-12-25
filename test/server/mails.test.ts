import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { onSmallBbs } from "../support/assistant.ts";
import { fakeTime, soon } from "../support/time.ts";

beforeEach(() => void fakeTime());
afterEach(() => void vi.useRealTimers());

/** One conversation has one title, whoever wrote */
const INBOX = ["帳單", "午餐", "Re: 午餐", "Re: 午餐", "Re: 午餐"].map((title, i) => ({ from: "friend", title, text: `第 ${i + 1} 封` }));
const withMails = async () => {
  const it = await onSmallBbs((bbs) => (bbs.inbox = [...INBOX]));
  const remove = (number: number, title = "午餐") => it.call("ptt_delete_mail", { number, title });
  const left = () => it.bbs.inbox.map(({ text }) => Number(/\d/.exec(text)![0]));
  return { ...it, remove, left };
};
const AGAIN = { error: true, text: expect.stringMatching(/Nothing was deleted\. List the mails again/) };

describe("a mailbox", () => {
  it("is said to hold what PTT says, and nothing when it doesn't", async () => {
    const { bbs, call } = await withMails();
    expect((await call("ptt_mails")).text).toMatch(/^5 mails\. The mailbox holds 5 of 200\.\n/);
    bbs.room = () => "";
    expect((await call("ptt_mails")).text).toMatch(/^5 mails\.\n/);
    expect((await call("ptt_account")).text).toMatch(/\n5 unread among the newest 5 mails\.\n/);
    // PTT doesn't open an empty one, so how much fits isn't known
    bbs.inbox = [];
    expect((await call("ptt_mails")).text).toBe("No mails.");
    expect((await call("ptt_account")).text).toMatch(/^PTT user reader\nNo mails\.\n/);
    // Back in the menu, without a word
    bbs.saysNoMail = false;
    expect((await call("ptt_mails")).text).toBe("This version can't read PTT's list of mails.");
  });

  it("isn't called empty when its list can't be read", async () => {
    const { bbs, call } = await withMails();
    bbs.mailed = "12-01";
    const said = "The mailbox holds 5 of 200. This version can't read PTT's list of mails.";
    expect((await call("ptt_mails")).text).toBe(said);
    expect((await call("ptt_account")).text).toContain(`\n${said}\n`);
  });
});

describe("deleting mails", () => {
  it.each(["one after the other", "in one go"])("never takes another one of the same title, whose number moved: %s", async (how) => {
    const { call, remove, left } = await withMails();
    await call("ptt_mails");
    const answers = how === "in one go" ? await Promise.all([remove(2), remove(3)]) : [await remove(2), await remove(3)];
    expect(answers).toEqual([{ error: false, text: 'Deleted mail 2: "午餐" from friend' }, AGAIN]);
    expect(left()).toEqual([1, 3, 4, 5]);
    // With the new numbers it goes on
    await call("ptt_mails");
    expect(await remove(2)).toMatchObject({ error: false });
    expect(left()).toEqual([1, 4, 5]);
  });

  it("needs no new list from the highest number down", async () => {
    const { call, remove, left } = await withMails();
    await call("ptt_mails");
    for (const number of [4, 3]) expect(await remove(number)).toMatchObject({ error: false });
    expect(left()).toEqual([1, 2, 5]);
  });

  it("takes only a number that was shown", async () => {
    const { bbs, account, call, remove, left } = await withMails();
    expect(await remove(2)).toEqual(AGAIN);
    // It counts the mails, and shows none
    await call("ptt_account");
    expect(await remove(2)).toEqual(AGAIN);
    await call("ptt_mails", { count: 1 });
    expect(await remove(4)).toEqual(AGAIN);
    await call("ptt_read_mail", { number: 4 });
    expect(await remove(4)).toMatchObject({ error: false });
    expect(left()).toEqual([1, 2, 3, 5]);
    // Another account has other mails
    await call("ptt_mails");
    expect(await soon(account.saveLogin({ id: "other", password: "test1234" }))).toEqual({ ok: true });
    expect(await remove(3)).toEqual(AGAIN);
    // One more that arrives moves no number
    await call("ptt_mails");
    bbs.inbox.push({ from: "friend", title: "Re: 午餐", text: "第 6 封" });
    expect(await remove(4)).toMatchObject({ error: false });
    expect(left()).toEqual([1, 2, 3, 6]);
  });

  it("takes the whole title, or what PTT shows of a long one", async () => {
    const { bbs, call, remove } = await withMails();
    bbs.inbox = ["午餐改期", "Re:", "一個很長的標題，列表放不…"].map((title) => ({ from: "friend", title, text: "" }));
    await call("ptt_mails");
    for (const [number, title] of [[1, "午餐"], [2, "午餐"], [3, "一個很長"]] as const) {
      expect(await remove(number, title)).toEqual(AGAIN);
      await call("ptt_mails");
    }
    expect(await remove(3, "Re: 一個很長的標題，列表放不下")).toMatchObject({ error: false });
    expect(await remove(1, "午餐改期")).toMatchObject({ error: false });
  });

  it.each(["Re:", "Re: ", "fw:", " "])("doesn't take %j for the title of any mail", async (title) => {
    const { call, remove, left } = await withMails();
    await call("ptt_mails");
    expect(await remove(1, title)).toMatchObject({ error: true, text: expect.stringContaining("Nothing was deleted") });
    expect(left()).toHaveLength(5);
  });
});
