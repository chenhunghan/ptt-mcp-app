import { expect, it } from "vitest";
import { encryptionKey, type Env } from "../../src/env.ts";

it("gets the encryption key when the first visitor leaves while it loads, or loading fails", async () => {
  // On Cloudflare, what a visitor waited for never comes once they left
  const answers = [new Promise<string>(() => undefined), Promise.reject(new Error("gone")), Promise.resolve("key"), Promise.resolve("another")];
  const asked = { times: 0 };
  const env = { VAULT: { idFromName: String, get: () => ({ generatedKey: () => answers[asked.times++] }) } } as unknown as Env;
  void encryptionKey(env);
  await expect(encryptionKey(env)).rejects.toThrow("gone");
  expect(await encryptionKey(env)).toBe("key");
  expect(await encryptionKey(env)).toBe("key");
  expect(asked.times).toBe(3);
});
