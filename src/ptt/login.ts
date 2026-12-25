import { MAIN } from "./board.ts";
import { PttError } from "./errors.ts";
import { KEY, type Keys, type Match, Session, press } from "./session.ts";
import type { Connect } from "./transport.ts";

const HOUR = 60 * 60 * 1000;

export type LoginOptions = {
  id: string;
  password: string;
  /** End the person's other sessions, such as the app on their phone. PTT asks; the answer is no unless this is set. */
  endOtherSessions?: boolean;
};

export type LoginResult = {
  /** Somebody tried this account with a wrong password. PTT keeps showing it until the person deletes the record. */
  failedAttempts: boolean;
  /** The account was already used elsewhere, and still is. */
  otherSessions: boolean;
  /** An unfinished post was found, and kept under this number among the person's drafts. */
  savedDraft?: number;
};

export const MAIN_MENU: Match = /【\s*主功能表\s*】[^]*離開，再見/;

const WELCOME: Match = /請輸入代號/;

/** Whether PTT shows its first page: one connection, without a login. */
export async function showsWelcome(connect: Connect): Promise<boolean> {
  const session = new Session(connect);
  try {
    await session.start();
    await session.step("", { welcome: WELCOME }, { plain: true });
    return true;
  } catch {
    return false;
  } finally {
    session.close();
  }
}

/** The page of a locked account. Its words have changed several times since August 2026. */
const LOCKED = /\[PTT (?:DDoS\/BOT|Anti-Bot)|因[^\n]*暫停登入|暫時禁止登入/;
/** Text that PTT shows page by page, which may only talk about a lock */
const READING = /瀏覽 第 \d+\/\d+ 頁|目前顯示: 第/;
/** Posts and mails in a list, whose titles may do that too: a number, and a date after the marks */
const LISTED = /^[>●]?\s*(\d+|★)\s.{0,7}\d?\d\/\d\d\s.*$/gm;

/** Pages that end a sign-in. The order matters: a page can hold more than one of these. */
const REFUSALS: [RegExp, () => PttError][] = [
  [LOCKED, () => new PttError("account_locked", "PTT locked this account for a while. Trying again before that makes it longer.")],
  [/帳號暫時鎖定/, () => new PttError("account_locked", "PTT locked this account for a while after too many wrong passwords", HOUR)],
  [/密碼不對|無此帳號/, () => new PttError("wrong_password", "PTT says the user name or password is wrong")],
  [/請重新輸入。/, () => new PttError("wrong_password", "PTT doesn't accept this user name")],
  [/兩步驟驗證失敗次數過多/, () => new PttError("wrong_two_factor", "PTT ended the sign-in after too many wrong codes")],
  [/系統過載|由於人數過多/, () => new PttError("overloaded", "PTT is too busy to let anyone in right now", HOUR / 4)],
  [/系統正在維護|系統維護中/, () => new PttError("maintenance", "PTT is under maintenance", HOUR / 2)],
  [/帳號或服務已達上限|此帳號已達上限/, () => new PttError("too_many_connections", "PTT allows no more connections for this account or address", HOUR / 4)],
  [/已設定為只能使用安全連線/, () => new PttError("account_incomplete", "This account only accepts secure connections")],
  [/註冊申請單尚在處理中/, () => new PttError("account_incomplete", "PTT hasn't approved this account yet")],
  [/重新設定您?的?聯絡信箱/, () => new PttError("account_incomplete", "PTT wants a new contact address for this account: sign in to PTT once and enter it")],
  [/【閒置帳號】/, () => new PttError("account_incomplete", "PTT wants to check this account by mail because it wasn't used for long: sign in to PTT once yourself")],
  [/帳號資料異常或已被停權|你的帳號已被停權/, () => new PttError("account_suspended", "PTT suspended this account")],
];

const TWO_FACTOR = /請輸入兩(階段|步驟)(\(2FA\))?驗證碼/;

const AFTER_PASSWORD = {
  refused: (screen) => REFUSALS.some(([match]) => match.test(screen.toString())),
  wrongCode: "驗證碼錯誤",
  twoFactor: TWO_FACTOR,
  tooOften: "登入太頻繁",
  otherSessions: /您想刪除其他重複登入的連線嗎/,
  failedAttempts: /要刪除以上錯誤嘗試的記錄嗎/,
  mailboxFull: /超出(信箱|保存|容量)?.*上限|信箱容量.*(已滿|超過)|請(整理|清理)信箱/,
  draftTaken: /選定暫存檔已有下列內容/,
  draftPlace: /請選擇暫存檔 \(0-9\)/,
  draft: "有一篇文章尚未完成",
  newBoards: /找到 \d+ 個新看板，確定要加入我的最愛嗎/,
  menu: MAIN_MENU,
  anyKey: /按.{0,4}任意鍵|請按\s*\[?\s*(空白鍵|Space)/i,
  // Pages PTT shows after signing in, one screen after the other
  pages: /瀏覽 第 \d+\/\d+ 頁|\(\s*\d+%\)|目前顯示: 第/,
} satisfies Record<string, Match>;

/**
 * Signs in on a new connection. A second step is asked for with
 * "needs_two_factor"; then call submitTwoFactor on the same connection.
 */
export async function login(session: Session, options: LoginOptions): Promise<LoginResult> {
  const id = options.id.trim();
  const asked = await session.step("", { refused: AFTER_PASSWORD.refused, id: WELCOME }, { plain: true });
  if (asked === "refused") throw refusal(session.text);
  // The comma asks for UTF-8
  const name = session.screen.encoding === "utf-8" ? `${id},` : id;
  const next = await session.step(press`${name}${KEY.enter}`, { refused: AFTER_PASSWORD.refused, password: /請輸入您?的?密碼/ }, { plain: true });
  if (next === "refused") throw refusal(session.text);
  return enter(session, press`${options.password}${KEY.enter}`, options.endOtherSessions ?? false);
}

const waitsForCode = (session: Session) => TWO_FACTOR.test(session.text);

export async function submitTwoFactor(session: Session, code: string, endOtherSessions = false): Promise<LoginResult> {
  // Anywhere else the digits would be taken as keys
  if (!waitsForCode(session)) throw new PttError("unexpected_screen", "PTT isn't asking for a code");
  return enter(session, press`${code.replace(/\s/g, "")}${KEY.enter}`, endOtherSessions, true);
}

async function enter(session: Session, secret: Keys, endOtherSessions: boolean, isCode = false): Promise<LoginResult> {
  const result: LoginResult = { failedAttempts: false, otherSessions: false };
  // The page before asks for the code too, and may still be there
  const { twoFactor, ...others } = AFTER_PASSWORD;
  // What takes the password isn't PTT's main program yet, and would take the redraw key as input
  let found = await session.step<string>(secret, isCode ? others : { ...others, twoFactor }, { plain: true }).catch((error: unknown) => {
    if (!(error instanceof PttError) || error.code !== "connection_lost") throw error;
    // It may be a way to turn the account away that isn't known here
    throw new PttError("connection_lost", "PTT ended the connection right after the password", HOUR);
  });
  let slot = 0;
  const answer = async (keys: Keys) => {
    // Never without waiting for the redraw: a question still on the screen
    // would be answered twice, and the second answer typed into the next page
    found = await session.step<string>(keys, others);
  };
  // Each page of news needs a key: a limit, so that an unknown one can't keep this going
  for (let pages = 0; pages < 30; pages++) {
    if (found === "refused" && READING.test(session.text)) found = "pages";
    switch (found) {
      case "menu":
        session.signedIn();
        return result;
      case "refused":
        throw refusal(session.text);
      case "tooOften":
        throw new PttError("too_many_logins", "PTT says this account signs in too often", HOUR / 4);
      case "twoFactor":
        throw new PttError("needs_two_factor", "PTT asks for the code of the two-step sign-in");
      case "wrongCode":
        throw new PttError("wrong_two_factor", "PTT says the code is wrong");
      case "mailboxFull":
        throw new PttError("mailbox_full", "The mailbox on PTT is full, and PTT lets nobody past it until mails are deleted there");
      case "otherSessions":
        result.otherSessions = !endOtherSessions;
        try {
          await answer(press`${endOtherSessions ? "y" : "n"}${KEY.enter}`);
        } catch (error) {
          if (endOtherSessions || !(error instanceof PttError) || error.code !== "connection_lost") throw error;
          // It hangs up when the person keeps their other sessions and there are too many of them
          throw new PttError("too_many_connections", "This account is already open in too many places, such as PTT apps. Close one of them, or let this server end them all.");
        }
        break;
      case "failedAttempts":
        // It's a warning for the person: it stays until they delete it themselves
        result.failedAttempts = true;
        await answer(press`n${KEY.enter}`);
        break;
      case "newBoards":
        await answer(press`n${KEY.enter}`);
        break;
      case "draft":
        // A post the person was writing when their connection broke. PTT
        // offers to throw it away: it's kept in the first free of ten places.
        await answer(press`s${KEY.enter}`);
        break;
      case "draftPlace":
        if (slot > 9) throw new PttError("account_incomplete", "PTT holds an unfinished post, and all ten places for drafts are taken. Open PTT once and decide what to do with it.");
        result.savedDraft = slot++;
        await answer(press`${result.savedDraft}${KEY.enter}`);
        break;
      case "draftTaken":
        await answer(press`n${KEY.enter}`);
        break;
      default:
        await answer(KEY.space);
    }
  }
  throw new PttError("unexpected_screen", "PTT showed more pages after the sign-in than expected");
}

function refusal(text: string): PttError {
  const [, error] = REFUSALS.find(([match]) => match.test(text))!;
  const refused = error();
  const hours = /(?:暫停登入|約|最多)\s*(\d+)\s*小時/.exec(text);
  if (refused.code !== "account_locked") return refused;
  return new PttError("account_locked", refused.message, hours ? Number(hours[1]) * HOUR : (refused.wait ?? 24 * HOUR));
}

/** Whether PTT ended a session that was in use with a lock: it also watches how fast pages are turned. */
export function lockedOut(session: Session): PttError | undefined {
  // A lock can be written over a list, so only its rows are left out
  const text = session.text.replace(LISTED, "");
  return !session.open && LOCKED.test(text) && !READING.test(text) ? refusal(text) : undefined;
}

/** Leaves politely, so that PTT doesn't keep the session around. */
export async function logout(session: Session): Promise<void> {
  if (!session.open) return;
  try {
    await toMainMenu(session);
    await session.step(press`G${KEY.enter}Y${KEY.enter}`, { goodbye: "此次停留時間" }, { plain: true, timeout: 3000 });
    await session.step(KEY.space, { gone: () => false }, { plain: true, timeout: 1500 });
  } catch {
    // Gone is gone
  } finally {
    session.close();
  }
}

export async function toMainMenu(session: Session): Promise<void> {
  // Out of the editor without saving, when that's where it is
  if (EDITOR.test(session.text)) await session.step(press`${KEY.ctrlX}a${KEY.enter}`, { left: (screen) => !EDITOR.test(screen.toString()) });
  await session.step(MAIN, { menu: MAIN_MENU });
}

const EDITOR = /編輯文章[^\n]*存檔/;
