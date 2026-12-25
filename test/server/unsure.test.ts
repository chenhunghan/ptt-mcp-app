import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PttAccount } from "../../src/account.ts";
import { Sealer } from "../../src/crypto.ts";
import { createTasks } from "../../src/tasks.ts";
import { Vault } from "../../src/vault.ts";
import { assistant } from "../support/assistant.ts";
import { MemoryStorage } from "../support/memory-storage.ts";
import { SmallBbs } from "../support/small-bbs.ts";
import { fakeTime, soon } from "../support/time.ts";

beforeEach(() => void fakeTime());
afterEach(() => void vi.useRealTimers());

const LINK = "https://www.ptt.cc/bbs/Test/M.1796097700.A.E7C.html";
const WRITES: Record<string, Record<string, unknown>> = {
  ptt_comment: { post: LINK, kind: "推", text: "好" },
  ptt_post: { board: "Test", kind: "閒聊", title: "晚餐", text: "你好" },
  ptt_reply: { post: LINK, text: "好" },
  ptt_delete_post: { post: LINK },
  ptt_send_mail: { to: "friend", title: "晚餐", text: "你好" },
  ptt_delete_mail: { number: 1, title: "第 1 封信" },
};

/** An assistant on a BBS that's set up like this once it's signed in, with the pauses there are on PTT */
async function on(set: (bbs: SmallBbs) => void = () => {}) {
  const bbs = new SmallBbs();
  const storage = new MemoryStorage();
  const account = new PttAccount({ storage, vault: new Vault(storage), sealer: new Sealer(async () => "a".repeat(64)), connect: bbs.connect, tasks: createTasks() });
  expect(await soon(account.saveLogin({ id: "reader", password: "test1234" }))).toEqual({ ok: true });
  const { call } = await assistant(account);
  bbs.rounds = 0;
  set(bbs);
  const done = () => [bbs.comments, bbs.posts, bbs.mails, bbs.deleted].flat().length;
  return { bbs, account, done, call: (tool: string, args = WRITES[tool]!) => soon(call(tool, args)) };
}

/** What an answer says became of a write */
const said = ({ error, text }: { error: boolean; text: string }) => (!error ? "it worked" : /Nothing was /.test(text) ? "nothing" : /may or may not/.test(text) ? "nobody knows" : text);

describe("a write that PTT hangs up on", { timeout: 60_000 }, () => {
  it.each(Object.keys(WRITES))("never says the opposite of what happened (%s)", async (tool) => {
    const whole = await on();
    expect(await whole.call(tool)).toMatchObject({ error: false });
    expect(whole.done()).toBe(1);
    for (let round = 1; round <= whole.bbs.rounds; round++) {
      for (const after of ["no answer", 0, 150, 400] as const) {
        const { call, done } = await on((bbs) => (bbs.hangsUp = { round, after }));
        const answer = await call(tool);
        expect(done() ? ["it worked", "nobody knows"] : ["nothing", "nobody knows"], `round ${round}, ${after}: ${answer.text}`).toContain(said(answer));
      }
    }
  });
});

describe("an answer from PTT that takes long", { timeout: 60_000 }, () => {
  const NEW = ["ptt_post", "ptt_reply", "ptt_send_mail"];
  const cases: [string, string, Partial<SmallBbs>][] = [
    ...Object.keys(WRITES).map((tool): [string, string, Partial<SmallBbs>] => [tool, "takes it", {}]),
    ...NEW.map((tool): [string, string, Partial<SmallBbs>] => [tool, "refuses it", { signatures: 1, refuses: { line: "系統錯誤: 無法寫入檔案。" } }]),
    // Two pages that look the same, one after the other
    ...NEW.map((tool): [string, string, Partial<SmallBbs>] => [tool, "asks the same twice", { signatures: 2 }]),
  ];
  /** The page is asked for again after 4 s, and comes twice, or once when PTT was only busy */
  const SLOW = [{ ms: 4_500 }, { ms: 9_000 }, { ms: 4_500, once: true }];

  it.each(cases)("isn't mistaken for the answer to what's typed next (%s, PTT %s)", async (tool, _, set) => {
    const quick = await on((bbs) => Object.assign(bbs, set));
    const answer = await quick.call(tool);
    for (let round = 1; round <= quick.bbs.rounds; round++) {
      for (const slow of SLOW) {
        const { call, done } = await on((bbs) => Object.assign(bbs, set, { slow: { round, ...slow } }));
        expect(await call(tool), `round ${round}, ${JSON.stringify(slow)}`).toEqual(answer);
        expect(done()).toBe(quick.done());
      }
    }
  });

  it.each(Object.keys(WRITES))("doesn't keep an app waiting for longer than it waits, when all of them do (%s)", async (tool) => {
    for (const slow of [...SLOW, { ms: 15_000 }]) {
      const { call, done } = await on((bbs) => (bbs.slow = slow));
      const start = Date.now();
      const answer = await call(tool);
      expect(Date.now() - start).toBeLessThan(51_000);
      expect(done() ? ["it worked", "nobody knows"] : ["nothing", "nobody knows"], `${JSON.stringify(slow)}: ${answer.text}`).toContain(said(answer));
    }
  });
});

describe("a write whose answer gets lost in this server", () => {
  /** An update replaces the Durable Object while it works: the call breaks, whatever PTT did */
  const broken = () => assistant({ run: () => Promise.reject(new Error("Durable Object reset because its code was updated.")), status: async () => null });

  it.each(Object.keys(WRITES))("is told as unknown, with how to find out (%s)", async (tool) => {
    const { error, text } = await (await broken()).call(tool, WRITES[tool]);
    expect(error).toBe(true);
    expect(text).toMatch(/may or may not have worked\. .*before trying again/);
  });

  it("can be asked again when it only reads", async () => {
    expect(await (await broken()).call("ptt_read", { post: LINK })).toEqual({ error: true, text: "Something went wrong in this server. Try again in a moment." });
  });

  it.each(Object.keys(WRITES))("is told as unknown when this server itself fails at it (%s)", async (tool) => {
    const { account, call } = await on();
    const failing = () => Promise.reject(new TypeError("a bug"));
    Object.assign(account, { tasks: new Proxy({}, { get: () => failing }) });
    expect((await call(tool)).text).toMatch(/may or may not have worked\. .*before trying again/);
  });
});

describe("a post or a mail that PTT doesn't take", () => {
  const NEW = ["ptt_post", "ptt_reply", "ptt_send_mail"];

  it.each(NEW)("is said not to be sent when PTT's check of the text held it back (%s)", async (tool) => {
    const it = await on((bbs) => (bbs.refuses = { page: " 內容檢查   未送出\n\n  這個內容不能張貼" }));
    expect(await it.call(tool)).toEqual({ error: true, text: expect.stringMatching(/^PTT held .* back.* Nothing was (posted|sent)\./) });
    expect(it.done()).toBe(0);
    // It's out of the editor: the next keys aren't typed into the text
    it.bbs.refuses = undefined;
    expect(await it.call("ptt_comment")).toMatchObject({ error: false });
    expect(await it.call(tool)).toMatchObject({ error: false });
    expect(it.done()).toBe(2);
  });

  it.each(NEW)("isn't called sent when PTT shows a page that isn't known (%s)", async (tool) => {
    const { call, done } = await on((bbs) => (bbs.refuses = { page: "  請稍後再試" }));
    expect(await call(tool)).toEqual({ error: true, text: expect.stringContaining("may or may not have worked") });
    expect(done()).toBe(0);
  });

  it.each(NEW)("isn't called sent when PTT asks for the signature again and again (%s)", async (tool) => {
    const { call, done } = await on((bbs) => (bbs.signatures = 3));
    expect(await call(tool)).toEqual({ error: true, text: expect.stringContaining("may or may not have worked") });
    expect(done()).toBe(0);
  });

  it.each(NEW)("is sent once when PTT asks for the signature, and says so (%s)", async (tool) => {
    const { bbs, call, done } = await on((bbs) => (bbs.signatures = 1));
    expect(await call(tool)).toMatchObject({ error: false });
    expect(done()).toBe(1);
    bbs.refuses = { line: "系統錯誤: 無法寫入檔案。" };
    expect(await call(tool)).toEqual({ error: true, text: "PTT says: 系統錯誤: 無法寫入檔案。" });
    expect(done()).toBe(1);
  });

  it("isn't taken for one when a title in the list has PTT's words for it", async () => {
    const { bbs, call } = await on();
    expect(await call("ptt_post", { ...WRITES["ptt_post"], title: "信件未送出", text: "未寄出" })).toMatchObject({ error: false });
    expect(await call("ptt_send_mail", { to: "friend", title: "信件未送出", text: "未寄出" })).toMatchObject({ error: false });
    expect([bbs.posts.length, bbs.mails.length]).toEqual([1, 1]);
  });
});
