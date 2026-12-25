import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PttAccount, type Saved } from "../../src/account.ts";
import { Sealer } from "../../src/crypto.ts";
import { PttError } from "../../src/ptt/index.ts";
import type { Tasks } from "../../src/tasks.ts";
import { Vault } from "../../src/vault.ts";
import { Imitation, READER } from "../support/imitation.ts";
import { MemoryStorage } from "../support/memory-storage.ts";
import { fakeTime, soon } from "../support/time.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const LOCKED = "本帳號因 DDoS/BOT 偵測暫停登入 48 小時";

beforeEach(() => void fakeTime());
afterEach(() => void vi.useRealTimers());
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** An account on the imitation. `user` is a task that only looks at the screen, `sendMail` one that writes. */
function setUp() {
  const ptt = new Imitation();
  const storage = new MemoryStorage();
  const atWork = { now: 0, most: 0, writes: 0, failWith: undefined as Error | undefined, lastWords: "", hangsUpAfter: false };
  type On = Parameters<Tasks["user"]>[0];
  const tasks = {
    user: async ({ session }: On, { id }: { id: string }) => {
      atWork.most = Math.max(atWork.most, ++atWork.now);
      await session.step("", { menu: "主功能表" }).finally(() => atWork.now--);
      if (atWork.hangsUpAfter) {
        ptt.drop();
        // Something that the answer can do without
        await session.step("", { menu: "主功能表" }).catch(() => undefined);
      }
      return { id };
    },
    sendMail: async ({ session }: On) => {
      atWork.writes++;
      await session.step("", { menu: "主功能表" });
      if (atWork.lastWords) {
        ptt.drop(atWork.lastWords);
        await session.step("", { menu: "主功能表" }).catch(() => undefined);
      }
      if (atWork.failWith) throw atWork.failWith;
      return null;
    },
  } as unknown as Tasks;
  const start = () => {
    const vault = new Vault(storage);
    return new PttAccount({ storage, vault, sealer: new Sealer(async () => "a".repeat(64)), connect: ptt.connect, tasks });
  };
  const it = { ptt, storage, atWork, account: start(), restart: () => (it.account = start()), use: () => soon(it.account.run("user", { id: "friend" })) };
  return it;
}
async function loggedIn() {
  const it = setUp();
  expect(await soon(it.account.saveLogin(READER))).toEqual({ ok: true });
  return it;
}
type Set = ReturnType<typeof setUp>;
/** Back to no connection, as after a long pause */
const rest = async ({ ptt }: Set) => {
  await pass(HOUR);
  await vi.waitFor(() => expect(ptt.open).toBe(0));
};

describe("one connection", () => {
  it("is shared by everyone, for one thing at a time", async () => {
    const it = await loggedIn();
    const answers = await soon(Promise.all(Array.from({ length: 5 }, () => it.account.run("user", { id: "friend" }))));
    expect(answers.every(({ ok }) => ok)).toBe(true);
    expect([it.ptt.connections, it.ptt.signIns.length, it.atWork.most]).toEqual([1, 1, 1]);
  });

  it("stays for a while after the last use, then says goodbye", async () => {
    const it = await loggedIn();
    await pass(4 * MINUTE);
    expect((await it.use()).ok).toBe(true);
    await pass(4 * MINUTE);
    expect([it.ptt.open, it.ptt.goodbyes]).toEqual([1, 0]);
    await rest(it);
    expect(it.ptt.goodbyes).toBe(1);
    expect((await it.use()).ok).toBe(true);
    expect(it.ptt.signIns).toHaveLength(2);
  });

  it("ends also when the computer's clock is put back meanwhile", async () => {
    for (const ms of [5, 10 * MINUTE]) {
      const it = await loggedIn();
      await pass(MINUTE);
      vi.setSystemTime(Date.now() - ms);
      await rest(it);
    }
    const it = await loggedIn();
    vi.setSystemTime(Date.now() - HOUR);
    await pass(6 * MINUTE);
    await vi.waitFor(() => expect(it.ptt.open).toBe(0));
  });

  it("is made again when it broke off, or died without a word", async () => {
    const it = await loggedIn();
    it.ptt.drop();
    await pass(1000);
    expect((await it.use()).ok).toBe(true);
    expect(it.ptt.connections).toBe(2);

    await pass(2 * MINUTE);
    it.ptt.silence();
    expect(await soon(it.account.run("sendMail", { to: "friend", title: "t", text: "x" }))).toEqual({ ok: true, data: null });
    // Found out before anything was written
    expect([it.ptt.connections, it.atWork.writes]).toEqual([3, 1]);
  });

  it("leaves the person's other sessions alone", async () => {
    const it = setUp();
    it.ptt.others = "some";
    expect(await soon(it.account.saveLogin(READER))).toEqual({ ok: true });
    expect(it.ptt.answers).toEqual(["n"]);
    expect((await it.account.status())?.last).toMatchObject({ otherSessions: true });
    // Also when the server signs in again by itself
    await rest(it);
    expect((await it.use()).ok).toBe(true);
    expect(it.ptt.answers).toEqual(["n", "n"]);
  });
});

describe("the limit on sign-ins", () => {
  it("counts each before it's made, also those that fail", async () => {
    const it = await loggedIn();
    for (let i = 0; i < 5; i++) {
      it.ptt.drop();
      it.ptt.down = i % 2 === 0;
      await pass(3 * MINUTE);
      await it.use();
    }
    const { connections } = it.ptt;
    it.ptt.down = false;
    it.ptt.drop();
    await pass(3 * MINUTE);
    const refused = await it.use();
    expect(refused).toMatchObject({ ok: false, code: "limited", message: expect.stringContaining("6 times an hour") });
    expect(it.ptt.connections).toBe(connections);
    // Also for the person at the settings, and after a restart
    expect(await soon(it.account.tryAgain())).toMatchObject({ ok: false, code: "limited" });
    it.restart();
    expect(await it.use()).toMatchObject({ code: "limited" });
    expect(it.ptt.connections).toBe(connections);
    await pass((refused as { waitMs: number }).waitMs + 1);
    expect((await it.use()).ok).toBe(true);
  });

  it("leaves the connection alone when a login is saved and there's none left", async () => {
    const it = await loggedIn();
    for (let i = 0; i < 5; i++) {
      it.ptt.drop();
      await pass(3 * MINUTE);
      expect((await it.use()).ok).toBe(true);
    }
    expect(await it.account.status()).toMatchObject({ signInsLeft: { hour: 0 } });
    expect(await soon(it.account.saveLogin(READER))).toMatchObject({ ok: false, code: "limited" });
    expect((await it.use()).ok).toBe(true);
    expect([it.ptt.open, it.ptt.signIns.length]).toEqual([1, 6]);
    // It still ends when nobody uses it
    await rest(it);
    // One that can be made counts once, also when it fails
    expect(await soon(it.account.saveLogin({ id: "reader", password: "wrong" }))).toMatchObject({ code: "wrong_password" });
    expect(await it.account.status()).toMatchObject({ signInsLeft: { hour: 5 } });
  });

  it("counts them for the day too", async () => {
    const it = await loggedIn();
    for (let i = 1; i < 20; i++) {
      await rest(it);
      expect((await it.use()).ok).toBe(true);
    }
    await rest(it);
    const refused = await it.use();
    expect(refused).toMatchObject({ ok: false, code: "limited", message: expect.stringContaining("20 times a day") });
    expect(it.ptt.signIns).toHaveLength(20);
    expect(await it.account.status()).toMatchObject({ signInsLeft: { hour: 6, day: 0 } });
  });
});

describe("when PTT turns the account away", () => {
  it("leaves a locked account alone until the lock is over", async () => {
    const it = await loggedIn();
    await rest(it);
    it.ptt.refusal = LOCKED;
    expect(await it.use()).toMatchObject({ ok: false, code: "account_locked", waitMs: 48 * HOUR });
    const { connections } = it.ptt;
    for (let i = 0; i < 10; i++) {
      await pass(4 * HOUR);
      it.restart();
      expect(await it.use()).toMatchObject({ ok: false, code: "account_locked" });
    }
    // Nor with the login entered again, or a new one after removing it
    expect(await soon(it.account.saveLogin(READER))).toMatchObject({ code: "account_locked" });
    await soon(it.account.forgetLogin());
    expect(await soon(it.account.saveLogin(READER))).toMatchObject({ code: "account_locked" });
    expect(it.ptt.connections).toBe(connections);

    it.ptt.refusal = undefined;
    await pass(8 * HOUR);
    expect(await soon(it.account.saveLogin(READER))).toEqual({ ok: true });
  });

  it("tries earlier only when the person says so", async () => {
    const it = await loggedIn();
    await rest(it);
    it.ptt.refusal = LOCKED;
    await it.use();
    it.ptt.refusal = undefined;
    expect(await soon(it.account.tryAgain())).toEqual({ ok: true });
    expect((await it.use()).ok).toBe(true);
  });

  it.each(["overloaded", "no connection"])("keeps to the lock when an earlier try didn't tell whether it's over (%s)", async (how) => {
    const it = await loggedIn();
    await rest(it);
    it.ptt.refusal = LOCKED;
    await it.use();
    if (how === "overloaded") it.ptt.refusal = "系統過載, 請稍後再來";
    else it.ptt.down = true;
    expect((await soon(it.account.tryAgain())).ok).toBe(false);
    it.ptt.down = false;
    await pass(HOUR);
    const { connections } = it.ptt;
    expect(await it.use()).toMatchObject({ ok: false, code: "account_locked" });
    expect(it.ptt.connections).toBe(connections);
  });

  it("never sends a refused password again by itself", async () => {
    const it = await loggedIn();
    it.ptt.passwords.reader = "changed1";
    await rest(it);
    expect(await it.use()).toMatchObject({ ok: false, code: "wrong_password" });
    for (let i = 0; i < 5; i++) {
      await pass(3 * DAY);
      expect(await it.use()).toMatchObject({ ok: false, code: "wrong_password" });
    }
    expect(it.ptt.signIns).toHaveLength(2);
    expect(await soon(it.account.saveLogin({ id: "reader", password: "changed1" }))).toEqual({ ok: true });
    expect((await it.use()).ok).toBe(true);
  });

  it("waits a little when PTT is too busy, or can't be reached", async () => {
    const it = await loggedIn();
    for (const [refusal, code, wait] of [["系統過載, 請稍後再來", "overloaded", 15], ["系統正在維護中", "maintenance", 30], ["登入太頻繁, 請稍後再試", "too_many_logins", 15]] as const) {
      await rest(it);
      await pass(DAY);
      it.ptt.refusal = refusal;
      expect(await it.use()).toMatchObject({ ok: false, code });
      it.ptt.refusal = undefined;
      const { connections } = it.ptt;
      await pass((wait - 1) * MINUTE);
      expect(await it.use()).toMatchObject({ ok: false, code });
      expect(it.ptt.connections).toBe(connections);
      await pass(MINUTE);
      expect((await it.use()).ok).toBe(true);
    }
  });

  it("asks before it ends the other sessions, when there are too many", async () => {
    const it = setUp();
    it.ptt.others = "too many";
    expect(await soon(it.account.saveLogin(READER))).toMatchObject({ ok: false, code: "too_many_connections" });
    expect(await it.use()).toMatchObject({ ok: false, code: "too_many_connections" });
    expect(await soon(it.account.tryAgain())).toMatchObject({ ok: false, code: "too_many_connections" });
    expect(it.ptt.answers).toEqual(["n", "n"]);
    expect(await soon(it.account.tryAgain(true))).toEqual({ ok: true });
    expect(it.ptt.answers).toEqual(["n", "n", "y"]);
    expect(it.ptt.signIns).toHaveLength(3);
  });
});

describe("two-step sign-in", () => {
  it("waits for the person's code, and then stays longer", async () => {
    const it = setUp();
    it.ptt.code = "123456";
    expect(await soon(it.account.saveLogin(READER))).toMatchObject({ ok: false, code: "needs_two_factor" });
    for (let i = 0; i < 3; i++) expect(await it.use()).toMatchObject({ ok: false, code: "needs_two_factor" });
    expect(it.ptt.signIns).toHaveLength(1);
    expect(await soon(it.account.submitCode("000000"))).toMatchObject({ ok: false, code: "wrong_two_factor" });
    expect(await soon(it.account.submitCode("123456"))).toEqual({ ok: true });
    await pass(25 * MINUTE);
    expect((await it.use()).ok).toBe(true);
    expect(it.ptt.signIns).toHaveLength(3);
    await rest(it);
    expect(await it.use()).toMatchObject({ ok: false, code: "needs_two_factor" });
  });

  it("isn't tried while the account is locked, from a form that was still open", async () => {
    const it = await loggedIn();
    it.ptt.hangsUpWith = LOCKED;
    expect(await it.use()).toMatchObject({ ok: false, code: "account_locked" });
    it.ptt.hangsUpWith = undefined;
    expect(await soon(it.account.submitCode("123456"))).toMatchObject({ ok: false, code: "account_locked", waitMs: expect.any(Number) });
    // Nor from the question about too many sessions
    for (const end of [true, false]) expect(await soon(it.account.tryAgain(end, false))).toMatchObject({ ok: false, code: "account_locked" });
    expect(it.ptt.signIns).toHaveLength(1);
  });
});

describe("the login", () => {
  it("is kept only once PTT took it, and not readable", async () => {
    const it = setUp();
    expect(await soon(it.account.saveLogin({ id: "reader", password: "wrong" }))).toMatchObject({ ok: false, code: "wrong_password" });
    expect(await it.account.loginInfo()).toBeNull();
    expect(await it.use()).toMatchObject({ ok: false, code: "no_login" });
    await soon(it.account.saveLogin(READER));
    expect(await it.account.loginInfo()).toMatchObject({ id: "reader", hold: null });
    expect(JSON.stringify([...it.storage.data])).not.toMatch(/reader|test1234/);
  });

  it("can be opened again once the key for it can be had again", async () => {
    let fails = true;
    const sealer = new Sealer(async () => {
      if (fails) throw new Error("Durable Object reset because its code was updated.");
      return "a".repeat(64);
    });
    await expect(sealer.seal("login", READER)).rejects.toThrow("reset");
    fails = false;
    expect(await sealer.open("login", await sealer.seal("login", READER))).toEqual(READER);
  });

  it("goes on with the saved one when a new one is refused", async () => {
    const it = await loggedIn();
    expect(await soon(it.account.saveLogin({ id: "friend", password: "wrong" }))).toMatchObject({ ok: false, code: "wrong_password" });
    expect(await it.account.loginInfo()).toMatchObject({ id: "reader", hold: null });
    expect((await it.use()).ok).toBe(true);
  });

  it.each([
    ["帳號資料異常或已被停權", "account_suspended"],
    ["您的註冊申請單尚在處理中", "account_incomplete"],
    ["密碼不對或無此帳號", "wrong_password"],
  ])("goes on with the saved one when PTT turns another account away: %s", async (refusal, code) => {
    const it = await loggedIn();
    it.ptt.refusal = refusal;
    expect(await soon(it.account.saveLogin({ id: "stranger", password: "test1234" }))).toMatchObject({ ok: false, code });
    it.ptt.refusal = undefined;
    expect(await it.account.loginInfo()).toMatchObject({ id: "reader", hold: null });
    expect((await it.use()).ok).toBe(true);
    // For the saved one itself it's true, however its name is written
    it.ptt.refusal = refusal;
    expect(await soon(it.account.saveLogin({ id: " READER ", password: "changed1" }))).toMatchObject({ ok: false, code });
    it.ptt.refusal = undefined;
    const { connections } = it.ptt;
    expect(await it.use()).toMatchObject(code === "wrong_password" ? { ok: true } : { ok: false, code });
    expect(it.ptt.connections - connections).toBe(code === "wrong_password" ? 1 : 0);
  });

  it("waits all the same when PTT says so to another account", async () => {
    const it = await loggedIn();
    it.ptt.refusal = LOCKED;
    expect(await soon(it.account.saveLogin({ id: "stranger", password: "test1234" }))).toMatchObject({ code: "account_locked" });
    it.ptt.refusal = undefined;
    const { connections } = it.ptt;
    expect(await it.use()).toMatchObject({ ok: false, code: "account_locked" });
    expect(it.ptt.connections).toBe(connections);
  });

  it("is one sign-in after a double click", async () => {
    const it = setUp();
    const twice = await soon(Promise.all([it.account.saveLogin(READER), it.account.saveLogin({ ...READER })]));
    expect([twice, it.ptt.signIns.length]).toEqual([[{ ok: true }, { ok: true }], 1]);
  });

  it("is there when it's said to be, also when it was removed in between", async () => {
    const it = setUp();
    const [, , again] = await soon(Promise.all([it.account.saveLogin(READER), it.account.forgetLogin(), it.account.saveLogin(READER)]));
    expect(again).toEqual({ ok: true });
    expect(await it.account.loginInfo()).toMatchObject({ id: "reader" });

    // A removal that comes to its turn between two clicks doesn't make them two
    await pass(MINUTE);
    const { length } = it.ptt.signIns;
    const removed = it.account.forgetLogin();
    const click = it.account.saveLogin(READER);
    await soon(removed);
    expect(await soon(Promise.all([click, it.account.saveLogin(READER)]))).toEqual([{ ok: true }, { ok: true }]);
    expect(it.ptt.signIns).toHaveLength(length + 1);
  });

  it("is tried again once after a double click, whatever PTT says", async () => {
    const it = setUp();
    it.ptt.code = "123456";
    await soon(it.account.saveLogin(READER));
    const twice = async (press: () => Promise<Saved>) => {
      const before = it.ptt.signIns.length;
      const [first, second] = await soon(Promise.all([press(), press()]));
      expect(second).toEqual(first);
      // The second click can also come after the answer
      await pass(3000);
      expect(await soon(press())).toEqual(first);
      return [first.ok || first.code, it.ptt.signIns.length - before];
    };
    expect(await twice(() => it.account.submitCode("000000"))).toEqual(["wrong_two_factor", 1]);
    expect(await twice(() => it.account.tryAgain())).toEqual(["needs_two_factor", 1]);
    // Something else goes through at once, and so does the same later on
    it.ptt.others = "too many";
    expect(await twice(() => it.account.submitCode("123456"))).toEqual(["too_many_connections", 1]);
    it.ptt.code = undefined;
    await pass(MINUTE);
    expect(await twice(() => it.account.tryAgain())).toEqual(["too_many_connections", 1]);
    expect(await twice(() => it.account.tryAgain(true))).toEqual([true, 1]);
  });

  it("is tried again after it was entered anew, not answered from before", async () => {
    const it = await loggedIn();
    await rest(it);
    it.ptt.passwords.reader = "changed1";
    expect(await soon(it.account.tryAgain())).toMatchObject({ code: "wrong_password" });
    expect(await soon(it.account.saveLogin({ id: "reader", password: "changed1" }))).toEqual({ ok: true });
    expect(await soon(it.account.tryAgain())).toEqual({ ok: true });
    expect(it.ptt.signIns).toHaveLength(3);
  });

  it("is gone when it's removed, with the connection", async () => {
    const it = await loggedIn();
    await soon(it.account.forgetLogin());
    expect([await it.account.loginInfo(), it.ptt.open, it.ptt.goodbyes]).toEqual([null, 0, 1]);
    expect(await it.use()).toMatchObject({ ok: false, code: "no_login" });
  });
});

describe("what's written", () => {
  const write = (it: Set) => soon(it.account.run("sendMail", { to: "friend", title: "t", text: "x" }));

  it("isn't repeated when nobody knows whether it went through", async () => {
    const it = await loggedIn();
    it.atWork.failWith = new PttError("result_unknown", "The connection ended before PTT confirmed it. It may have been sent");
    expect(await write(it)).toEqual({ ok: false, code: "result_unknown", message: "The connection ended before PTT confirmed it. It may have been sent." });
    expect([it.atWork.writes, it.ptt.open]).toEqual([1, 0]);
  });

  it("isn't said not to be sent when this server failed, also when PTT shows a lock then", async () => {
    const it = await loggedIn();
    it.atWork.failWith = new Error("a bug");
    it.atWork.lastWords = LOCKED;
    expect(await soon(it.account.run("sendMail", { to: "friend", title: "t", text: "x" }))).toMatchObject({ ok: false, code: "result_unknown" });
    expect(await it.use()).toMatchObject({ ok: false, code: "account_locked" });
  });

  it("is said not to be sent when the connection ended before", async () => {
    const it = await loggedIn();
    it.atWork.failWith = new PttError("connection_lost", "The connection to PTT ended");
    expect(await write(it)).toMatchObject({ ok: false, message: "The connection to PTT ended. Nothing was sent." });
    expect(it.atWork.writes).toBe(1);
  });
});

describe("a PTT that hangs up while it's used", () => {
  const user = { id: "friend" };

  it("is left alone for a while, whatever the reason", async () => {
    const it = await loggedIn();
    it.ptt.hangsUpWith = "";
    expect(await it.use()).toMatchObject({ ok: false, code: "connection_lost" });
    it.ptt.hangsUpWith = undefined;
    expect(await soon(it.account.run("user", user))).toMatchObject({ ok: false, code: "connection_lost", message: expect.stringContaining("broke off"), waitMs: expect.any(Number) });
    expect(it.ptt.connections).toBe(1);
    await pass(2 * MINUTE);
    expect((await it.use()).ok).toBe(true);
    expect(it.ptt.connections).toBe(2);
  });

  it("can have locked the account for turning pages too fast", async () => {
    const it = await loggedIn();
    it.ptt.hangsUpWith = "[PTT DDoS/BOT 偵測系統] 帳號 reader 已被暫時禁止登入\r\n無任何登入行為之後最多 12 小時後會恢復";
    expect(await it.use()).toMatchObject({ ok: false, code: "account_locked", waitMs: 12 * HOUR });
    await pass(6 * HOUR);
    expect(await it.use()).toMatchObject({ ok: false, code: "account_locked" });
    expect((await it.account.loginInfo())?.hold?.waitMs).toBeLessThanOrEqual(6 * HOUR);
    it.restart();
    await pass(5 * HOUR);
    expect(await it.use()).toMatchObject({ ok: false, code: "account_locked" });
    expect(it.ptt.connections).toBe(1);
  });

  it("is left alone for a while also when what was asked worked", async () => {
    const it = await loggedIn();
    it.atWork.hangsUpAfter = true;
    expect(await it.use()).toEqual({ ok: true, data: { id: "friend" } });
    expect(await it.use()).toMatchObject({ ok: false, code: "connection_lost", waitMs: expect.any(Number) });
    expect(it.ptt.connections).toBe(1);
    await pass(2 * MINUTE);
    expect((await it.use()).ok).toBe(true);
  });

  it("is left alone for a while also when it hangs up right after", async () => {
    const it = await loggedIn();
    expect((await it.use()).ok).toBe(true);
    await pass(1000);
    it.ptt.drop();
    await pass(100);
    expect(await it.use()).toMatchObject({ ok: false, code: "connection_lost", waitMs: expect.any(Number) });
    expect(it.ptt.connections).toBe(1);
  });

  it("can only have shown a post about locks", async () => {
    const it = await loggedIn();
    it.ptt.hangsUpWith = "[PTT DDoS/BOT 偵測系統] 暫停登入 159 小時\r\n  瀏覽 第 1/1 頁 (100%)";
    expect(await it.use()).toMatchObject({ ok: false, code: "connection_lost" });
  });
});

describe("a PTT that hangs up while nobody uses it", () => {
  const LOCK = "[PTT DDoS/BOT 偵測系統] 帳號 reader 已被暫時禁止登入\r\n無任何登入行為之後最多 12 小時後會恢復";
  const hungUp = async (last: string) => {
    const it = await loggedIn();
    await pass(MINUTE);
    it.ptt.drop(last);
    await pass(100);
    return it;
  };

  const LATER: [string, (it: Set) => Promise<unknown>][] = [
    ["used soon", async (it) => pass(MINUTE).then(it.use)],
    ["used later", async (it) => pass(10 * MINUTE).then(it.use)],
    ["used after a restart", async (it) => (it.restart(), it.use())],
    ["saved again", (it) => soon(it.account.saveLogin(READER))],
    ["removed, and saved again", async (it) => soon(it.account.forgetLogin().then(() => it.account.saveLogin(READER)))],
  ];

  it.each(LATER)("can have locked the account (%s)", async (_, then) => {
    const it = await hungUp(LOCK);
    expect(await then(it)).toMatchObject({ ok: false, code: "account_locked" });
    expect(it.ptt.signIns).toHaveLength(1);
    // As long as PTT said, however often somebody asks
    await pass(11 * HOUR);
    expect(await it.account.run("user", { id: "friend" })).toMatchObject({ ok: false });
    await pass(HOUR);
    it.ptt.refusal = undefined;
    expect(await soon(it.account.saveLogin(READER))).toEqual({ ok: true });
  });

  it("can have locked the account while nothing could be written down", async () => {
    const it = await loggedIn();
    await pass(MINUTE);
    const put = vi.spyOn(it.storage, "put").mockRejectedValue(new Error("full"));
    it.ptt.drop(LOCK);
    await pass(100);
    await expect(it.account.run("user", { id: "friend" })).rejects.toThrow("full");
    put.mockRestore();
    const next = await loggedIn();
    await pass(MINUTE);
    next.ptt.hangsUpWith = LOCK;
    const full = vi.spyOn(next.storage, "put").mockImplementation(async (key) => {
      if (key === "hold") throw new Error("full");
    });
    expect(await soon(next.account.saveLogin(READER))).toMatchObject({ ok: false, code: "failed" });
    full.mockRestore();
    expect(await next.use()).toMatchObject({ ok: false, code: "account_locked" });
    expect(next.ptt.signIns).toHaveLength(1);
    // Nor when it comes at the sign-in
    const third = await loggedIn();
    await rest(third);
    third.ptt.refusal = LOCKED;
    const none = vi.spyOn(third.storage, "put").mockImplementation(async (key) => {
      if (key === "hold") throw new Error("full");
    });
    await soon(third.account.run("user", { id: "friend" }).catch(() => undefined));
    none.mockRestore();
    const { connections } = third.ptt;
    expect(await third.use()).toMatchObject({ ok: false, code: "account_locked" });
    expect(third.ptt.connections).toBe(connections);
    expect(await it.use()).toMatchObject({ ok: false, code: "account_locked" });
    expect(it.ptt.signIns).toHaveLength(1);
  });

  it("keeps a lock that comes with the goodbye", async () => {
    const it = await loggedIn();
    await pass(MINUTE);
    it.ptt.hangsUpWith = LOCK;
    expect(await soon(it.account.saveLogin(READER))).toMatchObject({ ok: false, code: "account_locked" });
    expect(it.ptt.signIns).toHaveLength(1);
  });

  it("has mostly had enough of waiting, and lets the account in again at once", async () => {
    const it = await hungUp(" 主功能表  (h)說明");
    expect((await it.use()).ok).toBe(true);
    expect(it.ptt.signIns).toHaveLength(2);
  });

  it.each([
    ">     2 + 112/18 friend       □ [問題] 因DDoS/BOT偵測被暫停登入怎麼辦",
    "    ★  M 爆12/18 friend       □ [公告] 帳號被暫時禁止登入 24 小時",
    "●123456 + 12/01 friend       ◇ [PTT DDoS/BOT 偵測系統] 暫時禁止登入",
  ])("can have shown a list with a title about locks: %s", async (row) => {
    const it = await hungUp(`【板主】  看板《Test》\r\n\r\n編號\r\n${row}\r\n 文章列表  (←)離開 (h)說明`);
    expect((await it.use()).ok).toBe(true);
    // A real lock is one also when it's written over a list
    const other = await hungUp(`【板主】  看板《Test》\r\n\r\n編號\r\n${row}\r\n${LOCK}`);
    expect(await other.use()).toMatchObject({ ok: false, code: "account_locked", waitMs: expect.any(Number) });
    expect(((await other.use()) as { waitMs: number }).waitMs).toBeLessThanOrEqual(12 * HOUR);
  });
});

describe("the check whether PTT lets this server in", () => {
  it("types nothing, and can't be repeated often", async () => {
    const it = setUp();
    expect(await soon(it.account.check())).toEqual({ answered: true });
    it.ptt.down = true;
    expect(await soon(it.account.check())).toEqual({ answered: false });
    await soon(it.account.check());
    expect(await soon(it.account.check())).toEqual({ answered: null, waitMs: expect.any(Number) });
    expect([it.ptt.connections, it.ptt.signIns, it.ptt.open]).toEqual([1, [], 0]);
  });
});
