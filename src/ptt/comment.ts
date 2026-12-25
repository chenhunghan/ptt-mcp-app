import { POST_LIST } from "./board.ts";
import { PttError } from "./errors.ts";
import { type PostEntry, goToPost } from "./list.ts";
import { ANY_KEY, refused, sendOnce } from "./notice.ts";
import type { Comment } from "./read.ts";
import { KEY, type Match, type Session, press } from "./session.ts";
import { checkLine } from "./text.ts";
import { width } from "./big5uao.ts";

const NUMBERS = { 推: "1", 噓: "2", "→": "3" } as const;
const TYPING: Match = /(推|噓|→) [A-Za-z0-9]+\s*:[^\n]*$/;

/**
 * Adds a comment below a post. PTT itself would change the kind or cut the
 * text when it doesn't fit its rules. Here that's an error before anything is sent.
 */
export async function comment(session: Session, board: string, aid: string, kind: Comment["kind"], text: string): Promise<PostEntry> {
  const line = checkLine(text, "The comment");
  const post = await goToPost(session, { board, aid });
  const asked = await session.step("X", { kinds: /您覺得這篇[^\n]*\?\s*$/, typing: TYPING, moderator: /要以管理身份強制/, notice: ANY_KEY });
  if (asked === "moderator") throw new PttError("not_allowed", "Comments are switched off on this board");
  if (asked === "notice") throw refused(session, "PTT doesn't accept a comment here");
  if (asked === "kinds") {
    if (!session.text.includes(`${NUMBERS[kind]}.`)) throw new PttError("not_allowed", `This board doesn't allow ${kind}`);
    await session.step(NUMBERS[kind], { typing: TYPING });
  }
  const offered = /(推|噓|→) [A-Za-z0-9]+\s*:[^\n]*$/.exec(session.screen.toString())?.[1];
  if (offered !== kind) {
    const why = /時間太近/.test(session.text) ? "less than 90 seconds have passed since the last comment" : "it's the person's own post";
    throw new PttError("not_allowed", `PTT only takes → here, not ${kind}, because ${why}`);
  }
  await session.step(press`${line}${KEY.enter}`, { confirm: /確定\[y\/N\]:?\s*$/ });
  const typed = /(?:推|噓|→) [A-Za-z0-9]+\s*: ?(.*?)\s*確定\[y\/N\]/.exec(session.screen.lines().at(-1)!)?.[1] ?? "";
  if (typed !== line) {
    await session.step(press`n${KEY.enter}`, { list: POST_LIST });
    throw new PttError("invalid_text", `The comment is too long: at most ${width(typed)} columns fit in one here, and it has ${width(line)} (a Chinese character takes 2). Nothing was sent. Shorten it, or split it into several.`);
  }
  const sent = await sendOnce(session, "The comment", press`y${KEY.enter}`, { notice: ANY_KEY, list: POST_LIST });
  if (sent === "notice") throw refused(session, "PTT didn't accept the comment");
  return post;
}
