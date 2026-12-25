import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { login, logout, submitTwoFactor } from "../../src/ptt/login.ts";
import { KEY, Session, press } from "../../src/ptt/session.ts";
import { type Ptt, RECORDING, ptt, scripted } from "../support/ptt.ts";
import { before, open, signedIn } from "../support/session.ts";

const reader = { id: "reader", password: "test1234" };
const refusal = (code: string) => expect.objectContaining({ code });

async function signIn(from: Ptt, who = reader) {
  return login(await open(from, RECORDING ? {} : { timeout: 1000 }), who);
}

describe("signing in", () => {
  it("reaches the main menu, and leaves politely", async () => {
    const { session, ptt } = await signedIn("login/plain");
    expect(session.text).toContain("主功能表");
    await logout(session);
    expect(session.open).toBe(false);
    expect(ptt.sent()).toContain("G\rY\r");
  });

  it.each([24, 100])("works with %i rows, whatever the size of the pieces that arrive", async (rows) => {
    const { session } = await signedIn(`login/rows-${rows}`, { rows, pieces: 7 });
    expect(session.screen.lines()).toHaveLength(rows);
  });

  it("says when the password is wrong, or there's no such user", async () => {
    await expect(signIn(ptt("login/wrong-password"), { id: "friend", password: "wrong" })).rejects.toEqual(refusal("wrong_password"));
    await expect(signIn(ptt("login/unknown-user"), { id: "nobodyhere", password: "wrong" })).rejects.toEqual(refusal("wrong_password"));
  });

  it("keeps the person's other sessions", async () => {
    await before(async (another) => void (await login(await another(), reader)));
    const from = ptt("login/other-session");
    expect(await signIn(from)).toMatchObject({ otherSessions: true });
    // One answer: a second one would be typed into the page that comes after
    expect(from.sent().match(/n\r/g)).toHaveLength(1);
  });

  it("ends them only when asked to", async () => {
    await before(async (another) => void (await login(await another(), reader)));
    const session = await open(ptt("login/end-others"));
    expect(await login(session, { ...reader, endOtherSessions: true })).toMatchObject({ otherSessions: false });
  });

  it("says when the account is open in too many places", async () => {
    await before(async (another) => {
      for (let i = 0; i < 3; i++) await login(await another(), reader);
    });
    await expect(signIn(ptt("login/too-many"))).rejects.toEqual(refusal("too_many_connections"));
  });

  it("tells about failed attempts, and leaves PTT's record of them to the person", async () => {
    await before(async (another) => void (await login(await another(), { id: "friend", password: "wrong" }).catch(() => {})));
    const from = ptt("login/failed-attempts");
    expect(await signIn(from, { id: "friend", password: "test5678" })).toMatchObject({ failedAttempts: true });
    expect(from.sent()).not.toContain("y\r");
  });

  it("keeps an unfinished post among the drafts", async () => {
    await before(async (another) => {
      const session = await another();
      await login(session, { id: "moderator", password: "test1234" });
      await session.step(press`sTest\r`, { list: /文章列表/ });
      await session.step(KEY.ctrlP, { title: /種類/ });
      await session.step(press`1\r未完成的文章\r`, { editor: /編輯文章/ });
      await session.step("寫到一半", { typed: "寫到一半" });
      session.close();
      await new Promise((resolve) => setTimeout(resolve, 1500));
    });
    expect(await signIn(ptt("login/draft"), { id: "moderator", password: "test1234" })).toMatchObject({ savedDraft: 0 });
  });
});

describe("two-step sign-in", () => {
  const stranger = { id: "stranger", password: "test1234" };
  let secret = "";

  it("asks for the code, and takes it", async () => {
    await before(async (another) => {
      const session = await another();
      await login(session, stranger);
      await session.step(press`U\r2\r`, { asked: /開始設定兩步驟驗證/ });
      await session.step(press`y\r`, { mode: /請選擇模式/ });
      await session.step(press`1\r`, { code: /以啟用:/ }, { plain: true });
      secret = /secret=([A-Z2-7]+)/.exec(session.text)![1]!;
      await session.step(press`${totp(secret)}\r`, { done: /正式啟用/ }, { plain: true });
      session.close();
    });
    const from = ptt("login/two-factor");
    const session = await open(from);
    await expect(login(session, stranger)).rejects.toEqual(refusal("needs_two_factor"));
    expect(session.open).toBe(true);
    expect(await submitTwoFactor(session, from.note("code", () => totp(secret)))).toMatchObject({ otherSessions: false });
  });

  it("takes another code after a wrong one", async () => {
    const from = ptt("login/two-factor-wrong");
    const session = await open(from);
    await expect(login(session, stranger)).rejects.toEqual(refusal("needs_two_factor"));
    await expect(submitTwoFactor(session, "000000")).rejects.toEqual(refusal("wrong_two_factor"));
    await submitTwoFactor(session, from.note("code", () => totp(secret)));
    await expect(submitTwoFactor(session, "123456")).rejects.toEqual(refusal("unexpected_screen"));
  });
});

describe("the pace", () => {
  it("isn't faster than a person's, also with no answer to wait for", async () => {
    const from = scripted("請輸入代號: ", "請輸入您的密碼: ", "\x1b[H\x1b[J【 主功能表 】\r\n(G)oodbye 離開，再見 …", ...Array.from({ length: 3 }, () => "\x1b[H\x1b[J"));
    const session = new Session(from.connect, { settle: 1 });
    await session.start();
    await login(session, reader);
    const began = Date.now();
    for (let i = 0; i < 3; i++) await session.step("", { any: () => true });
    expect(Date.now() - began).toBeGreaterThanOrEqual(850);
  });
});

describe("a PTT that turns the account away", () => {
  const welcome = "\x1b[H\x1b[J歡迎光臨\r\n請輸入代號，或以 guest 參觀，或以 new 註冊: ";
  const password = "\r\n請輸入您的密碼: ";

  it("reads how long a lock lasts", async () => {
    // As PyPtt's test account got it: https://github.com/PyPtt/PyPtt/issues/239
    const from = scripted(welcome, password, "\x1b[H\x1b[J[PTT DDoS/BOT 偵測系統]\r\n\r\n帳號 reader 因不當登入行為，暫停登入 159 小時後恢復\r\n若持續快速登入，會被視為機器人，暫停時間會延長 12 小時");
    await expect(signIn(from)).rejects.toMatchObject({ code: "account_locked", wait: 159 * 3_600_000 });
    expect(from.connections).toBe(1);
  });

  // As users of PTT apps reported them since August 2026
  it.each([
    ["[PTT DDoS/BOT 偵測系統]\r\n此帳號因疑似不當連續登入行為，已被暫時禁止登入\r\n無任何登入行為之後最多 12 小時後會恢復", 12],
    ["[PTT Anti-Bot] 帳號 reader 的使用行為異常（例如大量自動操作），約 85 小時後恢復。", 85],
    ["帳號 reader 已被暫時禁止登入", 24],
  ])("knows the lock %j", async (text, hours) => {
    await expect(signIn(scripted(welcome, password, `\x1b[H\x1b[J${text}`, null))).rejects.toMatchObject({ code: "account_locked", wait: hours * 3_600_000 });
  });

  it("isn't one that only writes about locks after the sign-in", async () => {
    const from = scripted(welcome, password, "\x1b[H\x1b[J[公告] [PTT DDoS/BOT 偵測系統] 的說明\r\n  瀏覽 第 1/1 頁 (100%)", "\x1b[H\x1b[J【 主功能表 】\r\n(G)oodbye 離開，再見 …");
    expect(await signIn(from)).toMatchObject({ otherSessions: false });
    expect(from.sent()).toBe("reader\rtest1234\r \f");
  });

  it("reads the last page, also when PTT hangs up at once", async () => {
    await expect(signIn(scripted(welcome, password, "\x1b[H\x1b[J帳號 reader 因不當登入行為，暫停登入 24 小時後恢復", null))).rejects.toMatchObject({ code: "account_locked", wait: 24 * 3_600_000 });
    await expect(signIn(scripted(welcome, password, "\x1b[H\x1b[J再見", null))).rejects.toMatchObject({ code: "connection_lost", wait: 3_600_000 });
  });

  it.each([
    ["密碼錯誤次數過多，帳號暫時鎖定，請稍後再試。", "account_locked"],
    [" 系統過載, 請稍後再來...", "overloaded"],
    ["抱歉，部份系統正在維護中，請稍候再試。", "maintenance"],
    [" 抱歉，此帳號或服務已達上限。", "too_many_connections"],
  ])("knows %s", async (text, code) => {
    await expect(signIn(scripted(welcome, password, `\r\n${text}`))).rejects.toMatchObject({ code, wait: expect.any(Number) });
  });

  it("stops at a page it doesn't know, without typing into it", async () => {
    const from = scripted(welcome, password, "\x1b[H\x1b[J請選擇你要繳交的東西 [Y/n]");
    await expect(signIn(from)).rejects.toEqual(refusal("unexpected_screen"));
    expect(from.sent()).toBe("reader\rtest1234\r");
  });
});

function totp(secret: string): string {
  const bits = [...secret].map((char) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(char).toString(2).padStart(5, "0")).join("");
  const key = Buffer.from(bits.match(/.{8}/g)!.map((byte) => Number.parseInt(byte, 2)));
  const time = Buffer.alloc(8);
  time.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const hash = createHmac("sha1", key).update(time).digest();
  return String((hash.readUInt32BE(hash[19]! & 15) & 0x7fffffff) % 1e6).padStart(6, "0");
}
