import { execFile } from "node:child_process";
import { createServer } from "node:net";
import { join } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it, onTestFinished } from "vitest";
import { fromNode, login, logout, PTT_URL, Session } from "../../src/ptt/index.ts";
import { Imitation, READER, serve } from "../support/imitation.ts";

const refusal = (code: string) => expect.objectContaining({ code });

describe("PTT's address", () => {
  it("has no slash at its end, which PTT answers with 404", () => expect(PTT_URL).toBe("wss://ws.ptt.cc/bbs"));
});

describe("a connection from Node", () => {
  const served = async () => {
    const ptt = new Imitation();
    const server = await serve(ptt);
    onTestFinished(server.stop);
    return { ptt, ...server };
  };

  it("carries a sign-in and a goodbye", async () => {
    const { ptt, url } = await served();
    const session = new Session(fromNode(url), { settle: 50 });
    await session.start();
    expect(await login(session, READER)).toMatchObject({ failedAttempts: false });
    await logout(session);
    expect(ptt.goodbyes).toBe(1);
    await expect.poll(() => ptt.open).toBe(0);
  });

  it("says who it is", async () => {
    const { url, agents } = await served();
    await (await fromNode(url)({ message: () => undefined, closed: () => undefined })).close();
    expect(agents).toEqual(["ptt-mcp-app"]);
  });

  it("says when it breaks off", async () => {
    const { ptt, url } = await served();
    const session = new Session(fromNode(url), { settle: 50 });
    await session.start();
    await login(session, READER);
    ptt.drop();
    await expect(session.step("x", { never: "這不會出現" })).rejects.toEqual(refusal("connection_lost"));
    expect(session.open).toBe(false);
  });

  it("isn't made when PTT refuses it, or nothing is there", async () => {
    const { ptt, url } = await served();
    const events = { message: () => undefined, closed: () => undefined };
    await expect(fromNode(`${url}/`)(events)).rejects.toEqual(refusal("connection_lost"));
    await expect(fromNode(url, "https://example.org")(events)).rejects.toEqual(refusal("connection_lost"));
    expect(ptt.connections).toBe(0);
    const nothing = createServer();
    await new Promise<void>((resolve) => nothing.listen(0, "127.0.0.1", resolve));
    const { port } = nothing.address() as { port: number };
    await new Promise((resolve) => nothing.close(resolve));
    await expect(fromNode(`ws://127.0.0.1:${port}/bbs`)(events)).rejects.toEqual(refusal("connection_lost"));
  });
});

const PROBE = join(import.meta.dirname, "../../scripts/probe.mts");

describe("npm run probe", () => {
  const run = (url: string) => promisify(execFile)(process.execPath, [PROBE, url]);

  it("makes one connection, without a login, and says whether PTT showed its first page", async () => {
    const ptt = new Imitation();
    const server = await serve(ptt);
    onTestFinished(server.stop);
    expect((await run(server.url)).stdout).toBe("Yes: PTT showed its welcome screen to this computer.\n");
    expect([ptt.connections, ptt.signIns]).toEqual([1, []]);
    await expect(run(`${server.url}/`)).rejects.toMatchObject({ code: 1, stdout: "No: PTT didn't show its welcome screen to this computer.\n" });
  });
});
