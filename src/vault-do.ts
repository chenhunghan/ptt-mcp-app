/**
 * "owner": the PTT login, its connection and the limits. "keyring": the
 * generated encryption key. One class for both, so there's one migration.
 */
import { DurableObject } from "cloudflare:workers";
import { PttAccount } from "./account.ts";
import { randomKeyHex, Sealer } from "./crypto.ts";
import { encryptionKey, type Env } from "./env.ts";
import { type Connect, fromWorker } from "./ptt/index.ts";
import { createTasks, type TaskInputs, type TaskName } from "./tasks.ts";
import { Vault } from "./vault.ts";

export class PttVault extends DurableObject<Env> {
  private readonly vault: Vault;
  private readonly account: PttAccount;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.vault = new Vault(ctx.storage);
    this.account = new PttAccount({ storage: ctx.storage, vault: this.vault, sealer: new Sealer(() => encryptionKey(env)), connect: this.connection(), tasks: createTasks() });
  }

  /** ./local/ptt.ts has its own */
  protected connection(): Connect {
    return fromWorker();
  }

  /** Only called on the "keyring" instance. */
  async generatedKey(): Promise<string> {
    let key = await this.ctx.storage.get<string>("generated-key");
    if (!key) {
      key = randomKeyHex();
      await this.ctx.storage.put("generated-key", key);
    }
    return key;
  }

  run<Name extends TaskName>(name: Name, input: TaskInputs[Name]) {
    return this.account.run(name, input);
  }
  saveLogin(login: { id: string; password: string }, endOtherSessions?: boolean) {
    return this.account.saveLogin(login, endOtherSessions);
  }
  submitCode(code: string) {
    return this.account.submitCode(code);
  }
  tryAgain(endOtherSessions?: boolean, evenLocked?: boolean) {
    return this.account.tryAgain(endOtherSessions, evenLocked);
  }
  loginInfo() {
    return this.account.loginInfo();
  }
  status() {
    return this.account.status();
  }
  forgetLogin() {
    return this.account.forgetLogin();
  }
  check() {
    return this.account.check();
  }
  rateLimit(bucket: string, limit: number, windowMs: number) {
    return this.vault.rateLimit(bucket, limit, windowMs);
  }
  pinAttempt(client: string, pinTag: string) {
    return this.vault.pinAttempt(client, pinTag);
  }
  pinCorrect(client: string, at: number) {
    return this.vault.pinCorrect(client, at);
  }
}
