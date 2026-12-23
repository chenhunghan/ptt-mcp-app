import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { build } from "esbuild";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Objects } from "../../src/local/objects.ts";
import { InUseError, Lock, Store } from "../../src/local/storage.ts";

let dir: string;
let file: string;
let store: Store;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ptt-"));
  file = join(dir, "data.sqlite");
  store = new Store(file);
});
afterEach(() => {
  store.close();
  rmSync(dir, { recursive: true, force: true });
});

/** Whether the file holds this, as after a crash */
const inFile = (key: string) => readFileSync(file).includes(Buffer.from(key));

/** A Durable Object as this project writes them. */
class Counter {
  private readonly storage: DurableObjectStorage;
  private readonly inMemory = { secret: "its own" };
  constructor({ storage }: DurableObjectState) {
    this.storage = storage;
  }
  async add(): Promise<number> {
    const n = ((await this.storage.get<number>("n")) ?? 0) + 1;
    await this.storage.put("n", n);
    return n;
  }
  async take(o: { secret: unknown }) {
    o.secret = "changed";
    return this.storage.get("kept");
  }
  async memory() {
    return this.inMemory;
  }
  async keep(o: { secret: unknown }) {
    await this.storage.put("kept", o);
    o.secret = "changed";
  }
  async list(options: DurableObjectListOptions) {
    for (const k of ["a:1", "a:2", "b:1"]) await this.storage.put(k, k);
    return [...(await this.storage.list(options)).keys()];
  }
}

function host() {
  const objects = new Objects<object>(store, { Counter: Counter as never });
  objects.env = {};
  const ns = objects.namespace("Counter") as unknown as { get: (id: string) => Record<string, (...a: unknown[]) => Promise<any>>; idFromName: (n: string) => string };
  return ns.get(ns.idFromName("one"));
}

describe("what the server keeps on this computer", () => {
  it("belongs to one process", () => {
    const lock = new Lock(join(dir, "lock"));
    expect(() => new Lock(join(dir, "lock"))).toThrow(InUseError);
    lock.release();
    new Lock(join(dir, "lock")).release();
  });

  it("is on the disk, not only with the system, once a write is said to be done", () => {
    const db = (store as unknown as { db: DatabaseSync }).db;
    const pragma = (name: string) => Object.values(db.prepare(`PRAGMA ${name}`).get()!)[0];
    // FULL; on a Mac only fullfsync reaches the disk itself
    expect([pragma("synchronous"), pragma("fullfsync"), pragma("secure_delete"), pragma("journal_mode")]).toEqual([2, 1, 1, "truncate"]);
  });

  it("holds every write of a step, or none", async () => {
    store.put("o", "sign-in-counted", 1);
    store.put("o", "lock-known", 1);
    expect(inFile("sign-in-counted")).toBe(false);
    await vi.waitFor(() => expect(inFile("sign-in-counted") && inFile("lock-known")).toBe(true));
  });

  it("is written before the caller hears about it", async () => {
    await host()["keep"]!({ secret: "said-to-be-kept" });
    expect(inFile("said-to-be-kept")).toBe(true);
  });

  it("tells the caller when it couldn't be written", async () => {
    store.commit = () => {
      throw new Error("disk full");
    };
    await expect(host()["add"]!()).rejects.toThrow("disk full");
    store.commit = Store.prototype.commit.bind(store);
  });

  it("leaves nothing readable of what was replaced, removed or cleared", () => {
    const secret = (c: string) => c.repeat(9000);
    const write = (step: () => void) => {
      step();
      store.commit();
    };
    write(() => store.put("o", "key", secret("x")));
    write(() => store.put("o", "key", "new"));
    write(() => store.put("o", "other", secret("y")));
    write(() => store.delete("o", "other"));
    write(() => store.put("o", "last", secret("z")));
    store.clear();
    expect(store.get("o", "last")).toBeUndefined();
    for (const name of [file, `${file}-journal`]) {
      const bytes = readFileSync(name);
      for (const c of ["x", "y", "z"]) expect(bytes.includes(Buffer.from(c.repeat(50))), `${c} in ${name}`).toBe(false);
    }
  });
});

describe("the classes that run on Cloudflare too", () => {
  it("have one instance for a name, with calls that don't mix", async () => {
    const counter = host();
    const counts = await Promise.all(Array.from({ length: 50 }, () => counter["add"]!()));
    expect(counts.sort((a, b) => a - b)).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
  });

  it("get and give copies", async () => {
    const counter = host();
    const mine = { secret: "mine" };
    await counter["keep"]!(mine);
    expect(await counter["take"]!(mine)).toEqual({ secret: "mine" });
    expect(mine).toEqual({ secret: "mine" });
    (await counter["memory"]!()).secret = "changed";
    expect(await counter["memory"]!()).toEqual({ secret: "its own" });
  });

  it("list as Cloudflare does, or say they can't", async () => {
    expect(await host()["list"]!({ prefix: "a:" })).toEqual(["a:1", "a:2"]);
    expect(await host()["list"]!({ prefix: "%" })).toEqual([]);
    await expect(host()["list"]!({ prefix: "a:", reverse: true })).rejects.toThrow("reverse");
  });
});

/** The files a bundle is made of. */
async function files(entry: string): Promise<string[]> {
  const { metafile } = await build({ entryPoints: [entry], bundle: true, write: false, metafile: true, platform: "node", format: "esm", outdir: "unused", external: ["cloudflare:workers"], loader: { ".yml": "text", ".md": "text" } });
  return Object.keys(metafile.inputs);
}

it("keeps the parts apart: the library knows nothing of the server, and the Worker nothing of the computer", async () => {
  expect((await files("src/ptt/index.ts")).filter((name) => !name.startsWith("src/ptt/"))).toEqual([]);
  expect((await files("src/index.ts")).filter((name) => name.startsWith("src/local/"))).toEqual([]);
  expect((await files("src/local/index.ts")).filter((name) => /workers-oauth-provider/.test(name))).toEqual([]);
});
