import { MAIN } from "./board.ts";
import { PttError } from "./errors.ts";
import { ANY_KEY, refused, sendOnce } from "./notice.ts";
import { parsePostText, readPager } from "./read.ts";
import type { Screen } from "./screen.ts";
import { KEY, type Match, type Session, press } from "./session.ts";
import { checkLine, checkText, checkUserId } from "./text.ts";
import { width } from "./big5uao.ts";
import { EDITOR, HELD_BACK, bareTitle, heldBack, sameTitle, typeText } from "./write.ts";

const MAIL_LIST: Match = /信件列表[^\n]*離開[^\n]*$/;
const MAIL_MENU: Match = /電子郵件[^\n]*$/;

export type MailEntry = { index: number; unread: boolean; date: string; author: string; title: string };
export type Mail = { index: number; author: string; nickname: string; title: string; time: string; body: string; cut: boolean };
/** `empty`: PTT says that there are none. Without that and without mails, the list couldn't be read. */
export type Mailbox = { mails: MailEntry[]; empty: boolean; used?: number; capacity?: number };

function parseMails(screen: Screen): MailEntry[] {
  return screen
    .lines()
    .slice(3, -1)
    .flatMap((line) => {
      const [, index, mark, date, author, title] = /^[>●]?\s*(\d+)\s(.)\s?\s*(\d?\d\/\d\d)\s+(\S+)\s+(?:\S{1,2}\s)?\s*(.*)$/.exec(line) ?? [];
      return index ? [{ index: Number(index), unread: mark === "+" || mark === "M", date: date!, author: author!, title: title! }] : [];
    });
}

async function openMailbox(session: Session): Promise<"list" | "none" | "menu"> {
  const found = await session.step(press`${MAIN}M${KEY.enter}R${KEY.enter}`, { list: MAIL_LIST, none: /沒有信件|沒有來信/, notice: ANY_KEY, menu: MAIL_MENU });
  if (found === "notice") throw refused(session, "PTT didn't open the mailbox");
  return found;
}

/** The newest mails, or those up to a number, newest last. */
export async function listMails(session: Session, count = 20, before?: number): Promise<Mailbox> {
  const opened = await openMailbox(session);
  if (opened !== "list") return { mails: [], empty: opened === "none" };
  const [, used, capacity] = /容量:\s*(\d+)\/(\d+)/.exec(session.screen.toString()) ?? [];
  await session.step(before === undefined ? press`1${KEY.enter}$` : press`${Math.max(1, before)}${KEY.enter}`, { list: MAIL_LIST });
  const found = new Map<number, MailEntry>();
  for (;;) {
    const known = found.size;
    for (const mail of parseMails(session.screen)) if (before === undefined || mail.index <= before) found.set(mail.index, mail);
    const first = Math.min(...found.keys());
    if (found.size === known || found.size >= count || first <= 1) break;
    await session.step(press`${first - 1}${KEY.enter}`, { list: MAIL_LIST });
  }
  return { mails: [...found.values()].sort((a, b) => a.index - b.index).slice(-count), empty: used === "0", ...(used && { used: Number(used), capacity: Number(capacity) }) };
}

async function goToMail(session: Session, index: number): Promise<MailEntry> {
  if ((await openMailbox(session)) === "list") {
    await session.step(press`${index}${KEY.enter}`, { list: MAIL_LIST });
    const mail = parseMails(session.screen).find((entry) => entry.index === index);
    if (mail) return mail;
  }
  throw new PttError("no_such_mail", `There's no mail number ${index}`);
}

export async function readMail(session: Session, index: number): Promise<Mail> {
  const entry = await goToMail(session, index);
  const { lines, cut } = await readPager(session, KEY.enter);
  // A mail ends with the lines PTT adds, like a post, but has no comments
  const { author, nickname, title, time, body } = parsePostText(lines, "", undefined, cut);
  return { index, author: author || entry.author, nickname, title: title || entry.title, time, body, cut };
}

/** Deletes a mail. The numbers move with every deletion, so the title has to match as well. */
export async function deleteMail(session: Session, index: number, title: string): Promise<MailEntry> {
  const mail = await goToMail(session, index);
  // A title in the list that PTT cut is only a beginning
  const same = bareTitle(mail.title) === bareTitle(title) || (/[^…\s]\s*…$/.test(bareTitle(mail.title)) && sameTitle(mail.title, title));
  if (!bareTitle(title) || !same) {
    throw new PttError("changed_meanwhile", `Mail ${index} is "${mail.title}" from ${mail.author}, not "${title}". Nothing was deleted. List the mails again.`);
  }
  const asked = await session.step("d", { confirm: /請確定刪除\s*\(Y\/N\)|刪除[^\n]*\[?[yY]\/[nN]\]?/, notice: ANY_KEY, list: MAIL_LIST });
  if (asked !== "confirm") throw refused(session, "PTT doesn't let this mail be deleted");
  const done = await sendOnce(session, "The deletion", press`y${KEY.enter}`, { notice: ANY_KEY, list: MAIL_LIST, empty: MAIL_MENU });
  if (done === "notice") throw refused(session, "PTT didn't delete it");
  return mail;
}

export async function sendMail(session: Session, to: string, title: string, text: string): Promise<void> {
  const user = checkUserId(to);
  const subject = checkLine(title, "The title");
  const body = checkText(text, "The text").trimEnd();
  if (!body) throw new PttError("invalid_text", "The text is empty");
  await session.step(press`${MAIN}M${KEY.enter}S${KEY.enter}`, { who: /請輸入使用者代號/ });
  const asked = await session.step(press`${user}${KEY.enter}`, { title: /主題：/, notice: ANY_KEY, menu: MAIL_MENU, who: /請輸入使用者代號/ });
  if (asked === "menu" || asked === "who") throw new PttError("no_such_user", `There's no user ${user} on PTT`);
  if (asked === "notice") throw refused(session, `PTT can't send mail to ${user}`);
  await session.step(subject, { typed: /主題：[^\n]*/ });
  const typed = /主題：\s*(.*?)\s*$/m.exec(session.screen.toString())?.[1] ?? "";
  if (typed !== subject) {
    throw new PttError("invalid_text", `The title is too long: at most ${width(typed)} columns fit, and it has ${width(subject)} (a Chinese character takes 2). Nothing was sent.`);
  }
  const opened = await session.step(KEY.enter, { editor: EDITOR, notice: ANY_KEY });
  if (opened === "notice") throw refused(session, `PTT can't send mail to ${user}`);
  await typeText(session, body);

  const expected = { signature: /請選擇簽名檔/, copy: /已順利寄出[^\n]*底稿|自存底稿/, sent: /信件已寄出/, held: HELD_BACK, notice: /\n ◆ [^\n]*$/, done: ANY_KEY, menu: MAIL_MENU } satisfies Record<string, Match>;
  let answer = await sendOnce(session, "The mail", press`s${KEY.enter}`, expected);
  if (answer === "signature") answer = await sendOnce(session, "The mail", press`0${KEY.enter}`, expected);
  if (answer === "notice") throw refused(session, "PTT didn't send the mail");
  if (answer === "held") throw await heldBack(session, "the mail");
  // PTT asks about a copy only once the mail is on its way
  if (answer === "copy") await session.step(press`n${KEY.enter}`, { sent: /信件已寄出/, done: ANY_KEY, menu: MAIL_MENU }).catch(() => {});
  else if (answer !== "sent") throw new PttError("result_unknown", "PTT didn't say that it sent the mail, so it may or may not have worked");
}
