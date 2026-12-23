import { onTestFinished } from "vitest";
import { login } from "../../src/ptt/login.ts";
import { Session, type SessionOptions } from "../../src/ptt/session.ts";
import { type PlayOptions, type Ptt, RECORDING, bbs, ptt } from "./ptt.ts";

export const PASSWORDS: Record<string, string> = { reader: "test1234", friend: "test5678", newcomer: "test1234", stranger: "test1234", moderator: "test1234" };

export async function open(from: Ptt, options: SessionOptions = {}): Promise<Session> {
  // A recording never makes a pause, so none is needed to know that a page is complete, and takes keys as fast as they come
  const session = new Session(from.connect, { ...(!RECORDING && { settle: 20, pace: 0 }), ...options });
  onTestFinished(() => session.close());
  await session.start();
  return session;
}

/** Signed in as one of the accounts of the local BBS. */
export async function signedIn(name: string, options: SessionOptions & PlayOptions & { as?: string } = {}): Promise<{ session: Session; ptt: Ptt }> {
  const { as: id = "reader", pieces, dropAfter, silentAfter, ...rest } = options;
  const from = ptt(name, { ...(pieces && { pieces }), ...(dropAfter && { dropAfter }), ...(silentAfter && { silentAfter }) });
  // Fewer rows than in use, for smaller recordings: the tests of the server have them all
  const session = await open(from, { rows: 24, ...rest });
  await login(session, { id, password: PASSWORDS[id]! });
  return { session, ptt: from };
}

/** Something that has to be the case on the local BBS while a conversation is recorded. */
export async function before(prepare: (session: () => Promise<Session>) => Promise<void>): Promise<void> {
  if (!RECORDING) return;
  await prepare(async () => {
    const session = new Session(bbs);
    onTestFinished(() => session.close());
    await session.start();
    return session;
  });
}
