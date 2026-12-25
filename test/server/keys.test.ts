import { describe, expect, it } from "vitest";
import { type Answer, signedInAssistant } from "../support/assistant.ts";
import { SmallBbs } from "../support/small-bbs.ts";

/** Every character that's a key on PTT, or was one on some terminal */
const KEYS = [...Array(0x20).keys(), ...Array.from({ length: 0x21 }, (_, i) => 0x7f + i)].map((code) => String.fromCharCode(code));

async function onBbs() {
  const bbs = new SmallBbs();
  const { client, call } = await signedInAssistant(bbs.connect);
  /** What a call types, and its answer */
  const typedBy = async (tool: string, args: Record<string, unknown>): Promise<Answer & { typed: string }> => {
    // A mail is only deleted after it was listed
    if (tool === "ptt_delete_mail") {
      bbs.inbox = [{ from: "friend", title: "第 1 封信", text: "只給你看" }];
      await call("ptt_mails");
    }
    bbs.typed = "";
    return { ...(await call(tool, args)), typed: bbs.typed };
  };
  return { bbs, client, call, typedBy };
}

const LINK = "https://www.ptt.cc/bbs/Test/M.1796097700.A.E7C.html";
const post = { board: "Test", kind: "閒聊", title: "晚餐", text: "你好" };
const mail = { to: "friend", title: "晚餐", text: "你好" };
const query = (name: string, encoded: (text: string) => string) => (text: string) => ({ post: `Test/2?${name}=${encoded(text)}` });

/** Every text that an assistant can give to a tool: a harmless one in two halves, and the call with it. */
const TEXTS: [tool: string, argument: string, halves: [string, string], args: (text: string) => Record<string, unknown>][] = [
  ["ptt_boards", "search", ["測", "試"], (search) => ({ search })],
  ["ptt_board", "board", ["Te", "st"], (board) => ({ board })],
  ["ptt_posts", "board", ["Te", "st"], (board) => ({ board })],
  ["ptt_posts", "title", ["晚", "餐 (1)"], (title) => ({ board: "Test", title })],
  ["ptt_posts", "author", ["fri", "end"], (author) => ({ board: "Test", author })],
  ["ptt_posts", "since", ["2026", "-12-01"], (since) => ({ board: "Test", since })],
  ["ptt_posts", "until", ["2026", "-12-01"], (until) => ({ board: "Test", until })],
  ["ptt_read", "post", ["https://www.ptt.cc/bbs/Te", "st/M.1796097700.A.E7C.html"], (text) => ({ post: text })],
  ["ptt_read", "post", ["#1h3a", "Qavy (Test)"], (text) => ({ post: text })],
  ["ptt_read", "post", ["Te", "st/2"], (text) => ({ post: text })],
  ["ptt_read", "post", ["晚", "餐"], query("title", encodeURIComponent)],
  ["ptt_read", "post", ["fri", "end"], query("author", encodeURIComponent)],
  ["ptt_read", "post", ["1", "0"], query("score", encodeURIComponent)],
  ["ptt_read", "post", ["晚", "餐"], query("title", String)],
  ["ptt_read", "post", ["fri", "end"], query("author", String)],
  ["ptt_read", "comments_by", ["fri", "end"], (comments_by) => ({ post: LINK, comments_by })],
  ["ptt_comment", "post", ["https://www.ptt.cc/bbs/Test/M.17960", "97700.A.E7C.html"], (text) => ({ post: text, kind: "推", text: "好" })],
  ["ptt_comment", "kind", ["推", ""], (kind) => ({ post: LINK, kind, text: "好" })],
  ["ptt_comment", "text", ["很", "好"], (text) => ({ post: LINK, kind: "推", text })],
  ["ptt_post", "board", ["Te", "st"], (board) => ({ ...post, board })],
  ["ptt_post", "kind", ["閒", "聊"], (kind) => ({ ...post, kind })],
  ["ptt_post", "title", ["晚", "餐"], (title) => ({ ...post, title })],
  ["ptt_post", "text", ["一", "二"], (text) => ({ ...post, text })],
  ["ptt_reply", "post", ["#1h3a", "Qavy (Test)"], (text) => ({ post: text, text: "好" })],
  ["ptt_reply", "text", ["一", "二"], (text) => ({ post: LINK, text })],
  ["ptt_delete_post", "post", ["#1h3a", "Qavy (Test)"], (text) => ({ post: text })],
  ["ptt_send_mail", "to", ["fri", "end"], (to) => ({ ...mail, to })],
  ["ptt_send_mail", "title", ["晚", "餐"], (title) => ({ ...mail, title })],
  ["ptt_send_mail", "text", ["一", "二"], (text) => ({ ...mail, text })],
  ["ptt_delete_mail", "title", ["第 1", " 封信"], (title) => ({ number: 1, title })],
  ["ptt_user", "user", ["fri", "end"], (user) => ({ user })],
];
/** What these may have in them, and what stands for it: a tab is spaces everywhere, and a text has lines */
const LINES: Record<string, string> = { "\n": "\n", "\r": "\n", "\t": "    " };
const ALLOWED: Record<string, Record<string, string>> = {
  "ptt_post text": LINES,
  "ptt_reply text": LINES,
  "ptt_send_mail text": LINES,
  "ptt_post title": { "\t": "    " },
  "ptt_send_mail title": { "\t": "    " },
  "ptt_comment text": { "\t": "    " },
};
/** Only compared with what PTT shows */
const NOT_TYPED = new Set(["ptt_read comments_by", "ptt_delete_mail title"]);

describe("what's in a tool's arguments", { timeout: 60_000 }, () => {
  it("never presses a key on PTT: it's refused, or typed as harmless text", async () => {
    const check = async ([tool, argument, [a, b], args]: (typeof TEXTS)[number]) => {
      const { typedBy } = await onBbs();
      const harmless = new Map<string, string>();
      const typedFor = async (text: string) => {
        if (!harmless.has(text)) {
          const { error, text: said, typed } = await typedBy(tool, args(text));
          expect(error, `${tool} ${argument} ${JSON.stringify(text)}: ${said}`).toBe(false);
          harmless.set(text, typed);
        }
        return harmless.get(text)!;
      };
      for (const key of KEYS) {
        // At the ends, spaces and new lines are left out
        for (const text of [a + key + b, ...(key.trim() ? [] : [key + a + b, a + b + key])]) {
          const answer = await typedBy(tool, args(text));
          const here = `${tool} ${argument} ${JSON.stringify(text)}: ${answer.text}`;
          const stands = ALLOWED[`${tool} ${argument}`]?.[key];
          const expected = await typedFor(stands ? text.replace(key, stands) : a + b);
          if (answer.error) expect(expected.startsWith(answer.typed), here).toBe(true);
          else expect(answer.typed, here).toBe(expected);
          // Taken out without a word, it would be another text than the assistant thinks
          if (text === a + key + b && b && !stands && !NOT_TYPED.has(`${tool} ${argument}`)) expect(answer.error, here).toBe(true);
        }
      }
    };
    await Promise.all(TEXTS.map(check));
  });

  it("is looked at for every text a tool takes", async () => {
    const { client } = await onBbs();
    const { tools } = await client.listTools();
    const taken = tools.flatMap(({ name, inputSchema }) => Object.entries(inputSchema.properties ?? {}).flatMap(([argument, schema]) => ((schema as { type?: string }).type === "string" ? [`${name} ${argument}`] : [])));
    expect(new Set(TEXTS.map(([tool, argument]) => `${tool} ${argument}`))).toEqual(new Set(taken));
  });

  it("can't make a tool that only reads comment, or pass on a mail", async () => {
    const comment = "x\rX1好文\ry\r";
    const passOn = "x\r\x03\x1bOD\x1bOD\x1bODM\rR\rxstranger\r\x18s\rn\r ";
    for (const words of [comment, passOn]) {
      const calls: [string, Record<string, unknown>][] = [
        ["ptt_read", { post: `Test/2?title=${encodeURIComponent(words)}` }],
        ["ptt_read", { post: `Test/2?author=${encodeURIComponent(words)}` }],
        ["ptt_posts", { board: "Test", title: words }],
        ["ptt_posts", { board: "Test", author: words }],
        ["ptt_boards", { search: words }],
      ];
      for (const [tool, args] of calls) {
        const { bbs, call } = await onBbs();
        expect(await call(tool, args)).toEqual({ error: true, text: expect.stringMatching(/ has control characters in it, .*Nothing was searched\./) });
        expect([bbs.comments, bbs.mails]).toEqual([[], []]);
      }
    }
  });

  it("is typed as digits when it's a number", async () => {
    const { typedBy } = await onBbs();
    for (const digits of [25, 400]) {
      for (const text of [`Test/${"9".repeat(digits)}`, `Test/2?score=${"9".repeat(digits)}`]) {
        const { error, typed } = await typedBy("ptt_read", { post: text });
        expect([error, /Infinity|\de/.test(typed)], text).toEqual([true, false]);
      }
    }
  });
});
