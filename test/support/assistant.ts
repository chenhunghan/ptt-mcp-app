import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { onTestFinished } from "vitest";
import { PttAccount } from "../../src/account.ts";
import { Sealer } from "../../src/crypto.ts";
import type { Connect } from "../../src/ptt/index.ts";
import { type Account, createServer } from "../../src/server.ts";
import { createTasks } from "../../src/tasks.ts";
import { Vault } from "../../src/vault.ts";
import { MemoryStorage } from "./memory-storage.ts";
import { RECORDING } from "./ptt.ts";
import { SmallBbs } from "./small-bbs.ts";
import { soon } from "./time.ts";

export const ORIGIN = "https://ptt.example.workers.dev";
export type Answer = { error: boolean; text: string };

/** An assistant connected to the MCP server over this account. */
export async function assistant(account: Account) {
  const server = createServer({ origin: ORIGIN, version: "0", account });
  const [ours, theirs] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "0" });
  await Promise.all([server.connect(ours), client.connect(theirs)]);
  onTestFinished(() => client.close());
  const call = async (name: string, args: Record<string, unknown> = {}): Promise<Answer> => {
    const { isError, content } = await client.callTool({ name, arguments: args });
    return { error: Boolean(isError), text: (content as { text: string }[]).map(({ text }) => text).join("\n") };
  };
  return { client, call };
}

/** An assistant on a BBS that's set up like this once somebody is signed in, with the pauses there are on PTT. For tests with fake timers. */
export async function onSmallBbs(set: (bbs: SmallBbs) => void = () => {}) {
  const bbs = new SmallBbs();
  const storage = new MemoryStorage();
  const account = new PttAccount({ storage, vault: new Vault(storage), sealer: new Sealer(async () => "a".repeat(64)), connect: bbs.connect, tasks: createTasks() });
  const saved = await soon(account.saveLogin({ id: "reader", password: "test1234" }));
  if (!saved.ok) throw new Error(saved.message);
  const { call } = await assistant(account);
  set(bbs);
  return { bbs, account, call: (tool: string, args: Record<string, unknown> = {}) => soon(call(tool, args)) };
}

/** The same, with PTT behind it and somebody signed in. */
export async function signedInAssistant(connect: Connect, login = { id: "reader", password: "test1234" }) {
  const storage = new MemoryStorage();
  const vault = new Vault(storage);
  const account = new PttAccount({ storage, vault, sealer: new Sealer(async () => "a".repeat(64)), connect, tasks: createTasks(), ...(!RECORDING && { pace: 0 }) });
  // Says goodbye: PTT takes only a few connections of one account
  onTestFinished(() => account.forgetLogin());
  const saved = await account.saveLogin(login);
  if (!saved.ok) throw new Error(saved.message);
  return { account, ...(await assistant(account)) };
}
