import { MAIN } from "./board.ts";
import { PttError } from "./errors.ts";
import { ANY_KEY } from "./notice.ts";
import { KEY, type Session, press } from "./session.ts";
import { checkUserId } from "./text.ts";

export type User = {
  id: string;
  nickname: string;
  /** What PTT shows about a person, by its own names, such as "登入次數": "401 次 (同天內只計一次)". */
  facts: Record<string, string>;
  /** What the person wrote about themselves. */
  card: string;
};

export async function getUser(session: Session, id: string): Promise<User> {
  const user = checkUserId(id);
  await session.step(press`${MAIN}T${KEY.enter}Q${KEY.enter}`, { who: /請輸入使用者代號/ });
  const found = await session.step(press`${user}${KEY.enter}`, { user: /《ＩＤ暱稱》/, nobody: /聊天說話[^\n]*$|沒有這個|查無/, notice: ANY_KEY });
  if (found !== "user") throw new PttError("no_such_user", `There's no user ${user} on PTT`);
  const lines = session.screen.lines().slice(1, -1);
  const card = lines.findIndex((line) => line.startsWith("《個人名片》"));
  const facts: Record<string, string> = {};
  for (const line of card < 0 ? lines : lines.slice(0, card)) {
    for (const [, name, value] of line.matchAll(/《\s*([^》]+?)\s*》([^《]*)/g)) facts[name!] = value!.trim();
  }
  const [, name = user, nickname = ""] = /^(\S+)\s*\((.*)\)$/.exec(facts["ＩＤ暱稱"] ?? "") ?? [];
  delete facts["ＩＤ暱稱"];
  const text = card < 0 ? "" : lines.slice(card + 1).join("\n").trim();
  await session.step(KEY.space, { menu: /聊天說話[^\n]*$/ });
  return { id: name, nickname, facts, card: text };
}
