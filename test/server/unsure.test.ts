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

describe("a write that PTT hangs up on", { timeout: 60_000 }, () => {
  it.each(Object.keys(WRITES))("never says the opposite of what happened (%s)", async (tool) => {
    const whole = await on();
    expect(await whole.call(tool)).toMatchObject({ error: false });
    expect(whole.done()).toBe(1);
    for (let round = 1; round <= whole.bbs.rounds; round++) {
      for (const after of ["no answer", 0, 150, 400] as const) {
        const { call, done } = await on((bbs) => (bbs.hangsUp = { round, after }));
        const { error, text } = await call(tool);
        const said = !error ? "it worked" : /Nothing was /.test(text) ? "nothing" : /may or may not/.test(text) ? "nobody knows" : text;
        expect(done() ? ["it worked", "nobody knows"] : ["nothing", "nobody knows"], `round ${round}, ${after}: ${text}`).toContain(said);
      }
    }
  });
});
