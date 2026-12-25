import { ConnectionLost, PttError, type PttErrorCode } from "./errors.ts";
import { KEY, type Keys, type Match, type Session } from "./session.ts";

/** PTT waits for any key. A long notice has no room to say so. */
export const ANY_KEY: Match = /按任意鍵|任意鍵繼續|按空白鍵|\n ◆ [^\n]*$/;

/** What PTT says on its last row before "press any key", such as "◆ 無法發文: 無發文權限". */
export function notice(session: Session): string | undefined {
  const last = session.screen.lines().at(-1) ?? "";
  return /^ ◆\s*(.*?)\s*(?:\[按任意鍵.*)?$/.exec(last)?.[1] || undefined;
}

/** An error with PTT's own words, which say best why something isn't possible. */
export function refused(session: Session, fallback: string, code: PttErrorCode = "not_allowed"): PttError {
  const words = notice(session);
  const seconds = /再等\s*(\d+)\s*秒/.exec(words ?? "")?.[1];
  if (seconds) return new PttError("too_fast", `PTT says: ${words}`, Number(seconds) * 1000);
  if (/沒有這個人|無此使用者|沒有這個使用者/.test(words ?? "")) return new PttError("no_such_user", "There's no user with that name on PTT");
  return new PttError(code, words ? `PTT says: ${words}` : fallback);
}

const unknown = (what: string, error: unknown) =>
  error instanceof PttError ? new PttError("result_unknown", `${what} was sent, but PTT's answer didn't arrive, so it may or may not have worked. (${error.message})`) : error;

/**
 * Sends the key that makes a write final. From then on an error doesn't tell
 * whether it happened, and it must not be sent again.
 */
export async function sendOnce<Name extends string>(
  session: Session,
  what: string,
  keys: Keys,
  expected: Record<Name, Match>,
  plain = false,
): Promise<Name> {
  await session.pause();
  if (!session.open) throw new ConnectionLost();
  try {
    return await session.step(keys, expected, { plain });
  } catch (error) {
    throw unknown(what, error);
  }
}

/** Closes the page that comes after a write. The write is out: also when PTT hangs up before this key, nobody may say that nothing was sent. */
export async function closePage(session: Session, what: string, expected: Record<string, Match>): Promise<void> {
  try {
    await session.step(KEY.space, expected);
  } catch (error) {
    throw unknown(what, error);
  }
}
