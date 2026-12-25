/**
 * The one PTT account of this server and its one connection, shared by every
 * connected assistant. Lives in the Durable Object. PTT locks accounts that
 * sign in too often, for days, and trying meanwhile makes it longer. So:
 * - one connection, one thing at a time, kept open for a while after each use;
 * - a sign-in is counted before it's made, and never made again by itself;
 * - when PTT turns the account away, that's kept, and nobody tries again until
 *   the time is over or the person says so.
 */
import { type Sealer, UnsealError } from "./crypto.ts";
import { type Connect, ConnectionLost, type LoginResult, PttError, type PttErrorCode, Session, lockedOut, login as signIn, logout, showsWelcome, submitTwoFactor } from "./ptt/index.ts";
import { type TaskAnswers, type TaskInputs, type TaskName, type Tasks, WRITES } from "./tasks.ts";
import type { Vault, VaultStorage } from "./vault.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

const SIGN_INS = { hour: { bucket: "sign-in:hour", limit: 6, windowMs: HOUR }, day: { bucket: "sign-in:day", limit: 20, windowMs: 24 * HOUR } };
const CHECKS = { limit: 3, windowMs: HOUR };
const TASKS = { limit: 300, windowMs: HOUR };

/** PTT ends the session of someone who types nothing for longer. A signed-in code is worth more: only the person can enter another. */
const IDLE = { usual: 5 * MINUTE, withCode: 30 * MINUTE };
/** After a pause this long, the connection may be gone without anyone being told */
const DOUBTFUL_MS = 45_000;
/** Apps give up on a tool after about a minute */
const TASK_MS = 50_000;
/** A second click on a button can come this long after the first one was done */
const SECOND_CLICK_MS = 10_000;
/** When PTT hangs up this soon after a task, it can be because of that task */
const JUST_USED_MS = 10_000;

/** What keeps this server from signing in, until a time or until the person does something about it. */
export interface Hold {
  code: PttErrorCode;
  since: number;
  until?: number;
}

/** How long to leave PTT alone after a sign-in that didn't work, when PTT itself doesn't say. No time: only the person can go on. */
const HOLDS: Partial<Record<PttErrorCode, number | undefined>> = {
  wrong_password: undefined,
  needs_two_factor: undefined,
  wrong_two_factor: undefined,
  account_suspended: undefined,
  account_incomplete: undefined,
  mailbox_full: undefined,
  account_locked: 24 * HOUR,
  too_many_logins: 15 * MINUTE,
  too_many_connections: 15 * MINUTE,
  overloaded: 15 * MINUTE,
  maintenance: 30 * MINUTE,
  unexpected_screen: 10 * MINUTE,
  no_answer: 2 * MINUTE,
  connection_lost: 2 * MINUTE,
};
/** Trying again during these makes it worse, also when the person saves the login again. */
const LOCKS = new Set<PttErrorCode>(["account_locked", "too_many_logins"]);
/** A try that ended like this doesn't tell whether a lock is over */
const NOTHING_SAID = new Set<PttErrorCode>(["connection_lost", "no_answer", "unexpected_screen", "overloaded", "maintenance"]);

/** `limited`: this server signed in too often. `no_login`: none is saved. The others are PTT's. */
export type Refusal = PttErrorCode | "limited" | "no_login" | "failed";
/** Errors travel as data: class instances don't survive Durable Object RPC. */
export type Refused = { ok: false; code: Refusal; message: string; waitMs?: number; template?: string };
export type Answer<T> = { ok: true; data: T } | Refused;
export type Saved = { ok: true } | Refused;

export interface LoginInfo {
  id: string;
  savedAt: number;
  hold: { code: PttErrorCode; waitMs?: number } | null;
}

export interface Status extends LoginInfo {
  connected: boolean;
  /** What PTT showed at the last sign-in */
  last: LoginResult | null;
  signInsLeft: { hour: number; day: number };
}

/** A form that signs in to PTT, as it was sent */
interface Sent {
  form: string;
  saved: Promise<Saved>;
  until: number;
}

interface StoredLogin {
  id: string;
  password: string;
  savedAt: number;
}

class NotNow extends Error {
  readonly refused: Refused;
  constructor(refused: Omit<Refused, "ok">) {
    super(refused.message);
    this.refused = { ok: false, ...refused };
  }
}

export interface AccountOptions {
  storage: VaultStorage;
  vault: Vault;
  sealer: Sealer;
  connect: Connect;
  tasks: Tasks;
  now?: () => number;
  /** Only for tests, which don't have to wait for PTT's sake */
  pace?: number;
}

export class PttAccount {
  private readonly storage: VaultStorage;
  private readonly vault: Vault;
  private readonly sealer: Sealer;
  private readonly connect: Connect;
  private readonly tasks: Tasks;
  private readonly now: () => number;
  private readonly pace: number | undefined;
  private session: Session | null = null;
  private signedInAs = "";
  private idleMs = IDLE.usual;
  private lastUsed = 0;
  private lastTask = -Infinity;
  private idle: ReturnType<typeof setTimeout> | undefined;
  private queue: Promise<unknown> = Promise.resolve();
  private saving: Sent | null = null;
  private trying: Sent | null = null;

  constructor({ storage, vault, sealer, connect, tasks, now = Date.now, pace }: AccountOptions) {
    this.storage = storage;
    this.vault = vault;
    this.sealer = sealer;
    this.connect = connect;
    this.tasks = tasks;
    this.now = now;
    this.pace = pace;
  }

  /** PTT is one screen: whatever happens on it happens alone. */
  private alone<T>(step: () => Promise<T>): Promise<T> {
    const done = this.queue.then(step);
    this.queue = done.catch(() => undefined);
    return done;
  }

  run<Name extends TaskName>(name: Name, input: TaskInputs[Name]): Promise<Answer<TaskAnswers[Name]>> {
    return this.alone(async () => {
      try {
        const room = await this.vault.rateLimit("tasks", TASKS.limit, TASKS.windowMs);
        if (!room.ok) throw new NotNow({ code: "limited", message: `This server does at most ${TASKS.limit} things an hour on PTT.`, waitMs: room.retryAfterMs });
        const session = await this.connected();
        session.deadline = Date.now() + TASK_MS;
        try {
          return { ok: true, data: await this.tasks[name]({ session, me: this.signedInAs }, input) };
        } finally {
          session.deadline = Infinity;
        }
      } catch (err) {
        const locked = err instanceof NotNow ? undefined : await this.ended(true);
        return this.explain(locked && err instanceof PttError && err.code !== "result_unknown" ? locked : err, WRITES.has(name));
      } finally {
        this.lastUsed = this.lastTask = this.now();
        this.rest();
      }
    });
  }

  /**
   * After PTT ended the connection. It can do that with a lock at any time.
   * While it was used, or right after, it can also mean that PTT takes this server for a robot,
   * so there's a pause before the next sign-in.
   */
  private async ended(inUse = Math.abs(this.now() - this.lastTask) < JUST_USED_MS): Promise<PttError | undefined> {
    const { session } = this;
    if (!session || session.open) return undefined;
    const locked = lockedOut(session);
    if (locked || inUse) await this.leaveAlone(locked ?? new ConnectionLost());
    // Once: the wait starts now. If the storage fails, the next use looks again.
    this.session = null;
    return locked;
  }

  private async leaveAlone(err: PttError): Promise<void> {
    if (!(err.code in HOLDS) || (NOTHING_SAID.has(err.code) && (await this.lock()))) return;
    const wait = err.wait ?? HOLDS[err.code];
    await this.storage.put("hold", { code: err.code, since: this.now(), ...(wait !== undefined && { until: this.now() + wait }) } satisfies Hold);
  }

  private explain(err: unknown, write: boolean): Refused {
    if (err instanceof NotNow) return err.refused;
    if (!(err instanceof PttError)) {
      this.drop();
      if (write) return { ok: false, code: "result_unknown", message: "Something went wrong in this server, so it may or may not have worked." };
      return { ok: false, code: "failed", message: "Something went wrong in this server." };
    }
    // Where the screen isn't known, nothing more may be typed into it
    if (["connection_lost", "no_answer", "unexpected_screen", "result_unknown"].includes(err.code)) this.drop();
    const nothingSent = write && ["connection_lost", "no_answer", "unexpected_screen", "account_locked"].includes(err.code) ? " Nothing was sent." : "";
    const template = (err as { template?: string }).template;
    return { ok: false, code: err.code, message: `${err.message.replace(/([^.!?)"”。！？])$/, "$1.")}${nothingSent}`, ...(err.wait !== undefined && { waitMs: err.wait }), ...(template && { template }) };
  }

  /** The open connection, or a new one. */
  private async connected(): Promise<Session> {
    clearTimeout(this.idle);
    const doubtful = this.now() - this.lastUsed > DOUBTFUL_MS && !(await this.session?.answers(5_000));
    if (this.session?.open && !doubtful) return this.session;
    await this.ended();
    this.drop();
    const stored = await this.open<StoredLogin>("login");
    if (!stored) throw new NotNow({ code: "no_login", message: "No PTT account is set up on this server yet." });
    const hold = await this.hold();
    if (hold) throw new NotNow({ code: hold.code, message: HOLD_MESSAGES[hold.code] ?? "PTT turned this server away a moment ago.", ...(hold.until && { waitMs: hold.until - this.now() }) });
    return this.signIn(stored);
  }

  private async signIn({ id, password }: { id: string; password: string }, o: { code?: string; endOtherSessions?: boolean } = {}): Promise<Session> {
    // Counted before, so that tries that end in an error count as well
    const room = await this.vault.rateLimits([SIGN_INS.hour, SIGN_INS.day]);
    if (!room.ok) throw new NotNow({ code: "limited", message: `This server signs in to PTT at most ${room.full!.limit} times ${room.full === SIGN_INS.hour ? "an hour" : "a day"}, because PTT locks accounts that do it too often.`, waitMs: room.retryAfterMs });
    // Not earlier: when there's no sign-in left, the connection that works stays
    const locked = await this.leave();
    if (locked) throw locked;
    // A lock is written down at once: this server may be gone before the next use.
    const session = new Session(this.connect, { pace: this.pace, ended: () => void this.alone(() => this.ended()).catch(() => undefined) });
    try {
      await session.start();
      const endOtherSessions = o.endOtherSessions ?? false;
      let withCode = false;
      const result = await signIn(session, { id, password, endOtherSessions }).catch((err: unknown) => {
        if (!(err instanceof PttError) || err.code !== "needs_two_factor" || !o.code) throw err;
        withCode = true;
        return submitTwoFactor(session, o.code, endOtherSessions);
      });
      this.session = session;
      this.signedInAs = id;
      this.idleMs = withCode ? IDLE.withCode : IDLE.usual;
      await Promise.all([this.storage.put("last-sign-in", result), this.storage.delete("hold")]);
      return session;
    } catch (err) {
      session.close();
      // If a lock can't be written down, the next use finds it here
      this.session = session;
      if (err instanceof PttError) await this.leaveAlone(err);
      this.session = null;
      throw err;
    }
  }

  private async hold(): Promise<Hold | null> {
    const hold = await this.storage.get<Hold>("hold");
    return !hold || (hold.until !== undefined && hold.until <= this.now()) ? null : hold;
  }

  private async lock(): Promise<Refused | null> {
    const hold = await this.hold();
    if (!hold || !LOCKS.has(hold.code)) return null;
    return { ok: false, code: hold.code, message: HOLD_MESSAGES[hold.code]!, ...(hold.until && { waitMs: hold.until - this.now() }) };
  }

  /** A form sent twice (a double click) is one sign-in: the second one gets the answer of the first. */
  private once(last: Sent | null, form: string, signIn: () => Promise<Saved>): Sent {
    if (last?.form === form && this.now() < last.until) return last;
    const sent = { form, saved: this.alone(signIn), until: Infinity };
    const done = () => (sent.until = this.now() + SECOND_CLICK_MS);
    sent.saved.then(done, done);
    return sent;
  }

  /** Signs in once with a new login and keeps it only if PTT took it. */
  saveLogin(login: { id: string; password: string }, endOtherSessions = false): Promise<Saved> {
    const last = this.saving;
    this.saving = this.once(last, JSON.stringify([login, endOtherSessions]), () => this.signInAndSave(login, endOtherSessions));
    if (this.saving !== last) this.trying = null;
    return this.saving.saved;
  }

  private async signInAndSave(login: { id: string; password: string }, endOtherSessions: boolean): Promise<Saved> {
    await this.ended();
    const locked = await this.lock();
    if (locked) return locked;
    const before = await this.storage.get<Hold>("hold");
    const keep = async () => this.storage.put("login", await this.sealer.seal("login", { ...login, savedAt: this.now() } satisfies StoredLogin));
    try {
      await this.signIn(login, { endOtherSessions });
      await keep();
      this.lastUsed = this.now();
      this.rest();
      return { ok: true };
    } catch (err) {
      const refused = this.explain(err, false);
      // PTT asks for a code, or counts the open sessions, only after the right password
      if (refused.code === "needs_two_factor" || refused.code === "too_many_connections") await keep();
      // Nothing about the login that was saved before, which is still there. A wait is for every login.
      else if (refused.code === "wrong_password" || (!(await this.hold())?.until && !(await this.isSaved(login.id)))) await (before ? this.storage.put("hold", before) : this.storage.delete("hold"));
      return refused;
    }
  }

  private async isSaved(id: string): Promise<boolean> {
    return (await this.open<StoredLogin>("login"))?.id.trim().toLowerCase() === id.trim().toLowerCase();
  }

  /** Signs in with the saved login and a code for the second step. */
  submitCode(code: string): Promise<Saved> {
    return this.again({ code, evenLocked: false });
  }

  /** The person says that this server may try again. `evenLocked`: they were told about the lock. */
  tryAgain(endOtherSessions = false, evenLocked = !endOtherSessions): Promise<Saved> {
    return this.again({ endOtherSessions, evenLocked });
  }

  private again(o: { code?: string; endOtherSessions?: boolean; evenLocked: boolean }): Promise<Saved> {
    this.trying = this.once(this.trying, JSON.stringify(o), async () => {
      if (this.session?.open) return { ok: true };
      if (!o.evenLocked) {
        // The form can be open since before the lock
        await this.ended();
        const locked = await this.lock();
        if (locked) return locked;
      }
      const stored = await this.open<StoredLogin>("login");
      if (!stored) return { ok: false, code: "no_login", message: "No PTT account is set up." };
      try {
        await this.signIn(stored, o);
        this.lastUsed = this.now();
        this.rest();
        return { ok: true };
      } catch (err) {
        return this.explain(err, false);
      }
    });
    return this.trying.saved;
  }

  async loginInfo(): Promise<LoginInfo | null> {
    const [stored, hold] = await Promise.all([this.open<StoredLogin>("login"), this.hold()]);
    if (!stored) return null;
    return { id: stored.id, savedAt: stored.savedAt, hold: hold && { code: hold.code, ...(hold.until && { waitMs: hold.until - this.now() }) } };
  }

  async status(): Promise<Status | null> {
    const info = await this.loginInfo();
    if (!info) return null;
    const [last, hour, day] = await Promise.all([
      this.storage.get<LoginResult>("last-sign-in"),
      this.vault.used(SIGN_INS.hour.bucket, SIGN_INS.hour.windowMs),
      this.vault.used(SIGN_INS.day.bucket, SIGN_INS.day.windowMs),
    ]);
    return { ...info, connected: this.session?.open ?? false, last: last ?? null, signInsLeft: { hour: SIGN_INS.hour.limit - hour, day: SIGN_INS.day.limit - day } };
  }

  forgetLogin(): Promise<void> {
    // Not at its turn: until then, the login that's entered next would get the answer of the one that's removed
    this.saving = this.trying = null;
    return this.alone(async () => {
      await this.leave();
      const hold = await this.hold();
      // A lock is on the account, also when it's entered again
      const kept = hold && LOCKS.has(hold.code);
      await Promise.all(["login", "last-sign-in", ...(kept ? [] : ["hold"])].map((key) => this.storage.delete(key)));
    });
  }

  /** Whether PTT shows this server its first page: one connection, without a login. */
  check(): Promise<{ answered: boolean } | { answered: null; waitMs: number }> {
    return this.alone(async () => {
      const room = await this.vault.rateLimit("check", CHECKS.limit, CHECKS.windowMs);
      if (!room.ok) return { answered: null, waitMs: room.retryAfterMs };
      return { answered: await showsWelcome(this.connect) };
    });
  }

  private rest(): void {
    clearTimeout(this.idle);
    if (!this.session?.open) return;
    // Another timer: it was used while this one waited for its turn. The clock doesn't tell, it can be put back.
    const end = async () => {
      if (this.idle === timer) await this.leave();
    };
    // Nobody waits for this: if it fails, the next use looks at the connection again
    const timer = setTimeout(() => void this.alone(end).catch(() => undefined), this.idleMs);
    this.idle = timer;
    // On a computer, it doesn't keep the program from ending
    (this.idle as { unref?: () => void }).unref?.();
  }

  /** Says when PTT ended the connection with a lock meanwhile. */
  private async leave(): Promise<PttError | undefined> {
    clearTimeout(this.idle);
    if (!this.session?.open) return this.ended();
    await logout(this.session);
    return this.ended(false);
  }

  private drop(): void {
    clearTimeout(this.idle);
    // A lock that couldn't be written down: the next use looks again
    if (this.session && lockedOut(this.session)) return;
    this.session?.close();
    this.session = null;
  }

  /** A record sealed under another key can't be read any more: the same as none. */
  private async open<T>(name: string): Promise<T | null> {
    const sealed = await this.storage.get<string>(name);
    if (!sealed) return null;
    try {
      return await this.sealer.open<T>(name, sealed);
    } catch (err) {
      if (err instanceof UnsealError) return null;
      throw err;
    }
  }
}

/** Why this server doesn't sign in now, for the assistant. */
const HOLD_MESSAGES: Partial<Record<PttErrorCode, string>> = {
  wrong_password: "PTT didn't accept the saved user name and password. They have to be entered again.",
  needs_two_factor: "PTT asks for the code of the two-step sign-in.",
  wrong_two_factor: "PTT didn't accept the code of the two-step sign-in. It asks for a new one.",
  account_suspended: "PTT suspended this account.",
  account_incomplete: "PTT wants something from this account that only the person can do, on PTT itself.",
  mailbox_full: "The mailbox on PTT is full. PTT lets nobody in until mails are deleted there.",
  account_locked: "PTT locked this account for a while. This server doesn't try before it's over: that would make it longer.",
  too_many_logins: "PTT says this account signs in too often. This server waits before it tries again.",
  too_many_connections: "The account is open in too many places, such as PTT apps, and this server doesn't end them by itself.",
  connection_lost: "The connection to PTT broke off. This server waits a little before it signs in again.",
  overloaded: "PTT was too busy to let anyone in. This server waits a little before it tries again.",
  maintenance: "PTT is under maintenance. This server waits before it tries again.",
};
