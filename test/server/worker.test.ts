import type { Client } from "@modelcontextprotocol/client";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { signedInAssistant } from "../support/assistant.ts";
import { Browser, connectApp, PIN } from "../support/browser.ts";
import { everyday } from "../support/everyday.ts";
import { READER } from "../support/imitation.ts";
import { ptt } from "../support/ptt.ts";
import { startWorker } from "../support/worker.ts";

/** Each step goes on from the one before. */
describe("the deployed server, against the imitation of PTT", { timeout: 60_000 }, () => {
  let worker: Awaited<ReturnType<typeof startWorker>>;
  let owner: Browser;
  let app: Client;

  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const { isError, content } = await app.callTool({ name, arguments: args });
    return { error: Boolean(isError), text: (content as { text: string }[]).map(({ text }) => text).join("\n") };
  };

  beforeAll(async () => {
    worker = await startWorker();
    owner = new Browser(worker.origin);
  }, 60_000);
  afterAll(() => worker?.stop());

  it("lets an app in only through the PIN, and takes the PTT login on the way", async () => {
    expect((await fetch(`${worker.origin}/mcp`, { method: "POST" })).status).toBe(401);
    worker.ptt.conversations = ["server/everyday"];
    const connect = await connectApp(worker.origin, owner, READER);
    app = await connect();
    expect((await app.listTools()).tools).toHaveLength(14);
    // Newer apps say in a header what each request is, and the server checks it
    const newer = await connect({ versionNegotiation: { mode: "auto" } });
    expect(newer.getNegotiatedProtocolVersion()).toBe("2026-07-28");
    expect((await newer.listTools()).tools).toHaveLength(14);
    await newer.close();
    // A double click was one sign-in
    expect(worker.ptt.signIns).toHaveLength(1);
  });

  it("answers as it does in the other tests, over one connection", async () => {
    const answers = await everyday(call);
    const from = ptt("server/everyday");
    expect(answers).toEqual(await everyday((await signedInAssistant(from.connect)).call));
    expect([worker.ptt.problems, worker.ptt.connections]).toEqual([[], 1]);
  });

  it("changes settings only behind the PIN", async () => {
    const signIn = (password: string) => owner.submit("/setup", { action: "login", id: "reader", password });
    expect((await signIn(READER.password)).html).toContain("Enter your PIN again");
    expect((await owner.submit("/setup", { action: "pin", pin: "000000" })).html).toContain("isn&#39;t right");
    expect((await owner.submit("/setup", { action: "pin", pin: PIN })).html).toContain("End-to-end test (on a computer)");
    expect((await signIn("wrong")).html).toContain("accept that user name and password");
    expect(worker.ptt.signIns).toEqual([READER.password, "wrong"]);
  });

  it("goes on after a restart with what it stored, and still knows about a lock", async () => {
    await worker.restart();
    // Also after a wrong new password, the login that worked before goes on
    expect(await call("ptt_mails")).toEqual({ error: false, text: expect.stringMatching(/^\d+ mails\. The mailbox holds/) });
    worker.ptt.refusal = "因 DDoS/BOT 偵測，暫停登入 48 小時";
    worker.ptt.drop();
    await owner.submit("/setup", { action: "pin", pin: PIN });
    expect((await owner.submit("/setup", { action: "others", end: "no" })).html).toContain("PTT locked this account");
    const { connections } = worker.ptt;
    await worker.restart();
    for (let i = 0; i < 3; i++) expect(await call("ptt_boards")).toEqual({ error: true, text: expect.stringMatching(/^PTT locked this account for a while.*Not before 48 hours from now\.$/) });
    expect(worker.ptt.connections).toBe(connections);
  });

  it("tells Muse how to connect, with this server's address", async () => {
    const guide = await (await fetch(`${worker.origin}/muse.md`)).text();
    expect(guide).toContain(`https://${new URL(worker.origin).host}/mcp`);
    expect(guide).not.toContain("<host>");
    // The server gives the list of tools: one in the guide misses what an update adds
    for (const { name } of (await app.listTools()).tools) expect(guide).not.toContain(name);
  });

  it("shows nothing once the login is removed, and lets a disconnected app no further", async () => {
    await owner.submit("/setup", { action: "forget" });
    expect(await call("ptt_boards")).toEqual({ error: true, text: expect.stringContaining(`${worker.origin}/setup`) });
    const name = "End-to-end test (on a computer)";
    await owner.submit("/setup", { action: "disconnect", app: name });
    await expect(call("ptt_boards")).rejects.toThrow();
  });

  it("never reached anything but PTT, nor PTT in another way than it takes", () => expect(worker.strays).toEqual([]));
});
