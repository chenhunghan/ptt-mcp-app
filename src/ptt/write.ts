import { urlOf } from "./aid.ts";
import { width } from "./big5uao.ts";
import { POST_LIST, openBoard } from "./board.ts";
import { PttError } from "./errors.ts";
import { type PostEntry, codeOfPost, goToPost, newestPosts } from "./list.ts";
import { ANY_KEY, closePage, refused, sendOnce } from "./notice.ts";
import { toMainMenu } from "./login.ts";
import { KEY, type Match, type Session, press } from "./session.ts";
import { checkLine, checkText } from "./text.ts";

export const EDITOR: Match = /編輯文章[^\n]*存檔/;
const SAVE: Match = /確定要儲存檔案嗎/;
const SIGNATURE: Match = /請選擇簽名檔/;

export type Written = {
  board: string;
  title: string;
  /** Not known when PTT accepted the post but it couldn't be found in the list right after. */
  aid: string | undefined;
  url: string | undefined;
};

/** The lines a board puts into a new post for people to fill in. */
export class TemplateNotFilled extends PttError {
  readonly template: string;

  constructor(template: string) {
    super("invalid_text", "This board has a form for this kind of post, and the text doesn't follow it. Nothing was posted.");
    this.template = template;
  }
}

/** Types a text into PTT's editor and stops right before saving. */
export async function typeText(session: Session, text: string): Promise<void> {
  // With automatic indenting on, every line would start further to the right
  if (/[│║][aA]I[pP]/.test(session.text)) await session.step(press`\x1bI`, { editor: EDITOR });
  await session.step(KEY.enter.between(text.split("\n")), { editor: EDITOR });
  await session.step(KEY.ctrlX, { save: SAVE });
}

/**
 * PTT's own check of a text says no, on a page with this first row. Only from
 * PTT's source. Any other page that isn't known can still mean that it was sent.
 */
export const HELD_BACK: Match = /^[^\n]*內容檢查[^\n]*未送出[^]*任意鍵[^\n]*$/;

/** Behind that page is the editor again. It's left, or the next keys would be typed into the text. */
export async function heldBack(session: Session, what: string): Promise<PttError> {
  const why = session.screen.lines().slice(1).find((line) => line.trim())?.trim();
  await session.step(KEY.space, { editor: EDITOR });
  await toMainMenu(session);
  return new PttError("not_allowed", `PTT held ${what} back${why ? `: ${why}` : ""}. Nothing was sent.`);
}

/** Leaves the editor without saving anything. */
async function abandon(session: Session): Promise<void> {
  await session.step(KEY.ctrlX, { save: SAVE });
  const left = await session.step(press`a${KEY.enter}`, { key: ANY_KEY, list: POST_LIST });
  if (left === "key") await session.step(KEY.space, { list: POST_LIST });
}

export type NewPost = {
  board: string;
  /** One of the board's own kinds, such as "問題". Left out when the title says it itself. */
  category?: string | undefined;
  title: string;
  body: string;
  /** Post even though the board's form isn't followed. */
  ignoreTemplate?: boolean | undefined;
};

const parseKinds = (session: Session) => [...(/種類：(.*?)\(1-/.exec(session.screen.toString())?.[1] ?? "").matchAll(/(\d)\.(\S+)/g)].map(([, number, name]) => ({ number: number!, name: name! }));

/** The kinds of posts of the open board, or PTT's own words when this account can't post there. */
export async function postKinds(session: Session): Promise<{ kinds: string[]; refusal?: string }> {
  const asked = await session.step(KEY.ctrlP, { kinds: /種類：[^]*不選/, title: /標題：[^\n]*$/m, notice: ANY_KEY, list: POST_LIST });
  if (asked === "list") return { kinds: [], refusal: "This account can't post here" };
  if (asked === "notice") {
    const { message } = refused(session, "This account can't post here");
    await session.step(KEY.space, { list: POST_LIST });
    return { kinds: [], refusal: message };
  }
  const kinds = asked === "kinds" ? parseKinds(session).map(({ name }) => name) : [];
  // One for the kind, one for the title
  const left = await session.step(press`\x03\x03`, { list: POST_LIST, notice: ANY_KEY });
  if (left === "notice") await session.step(KEY.space, { list: POST_LIST });
  return { kinds };
}

export async function post(session: Session, me: string, options: NewPost): Promise<Written> {
  let title = checkLine(options.title, "The title");
  const body = checkText(options.body, "The text").trimEnd();
  if (!body) throw new PttError("invalid_text", "The text is empty");
  const board = await openBoard(session, options.board);
  const asked = await session.step(KEY.ctrlP, { kinds: /種類：[^]*不選/, title: /標題：[^\n]*$/m, notice: ANY_KEY, list: POST_LIST });
  if (asked === "notice" || asked === "list") throw refused(session, "This account can't post on this board");

  let prefix = "";
  if (asked === "kinds") {
    const kinds = parseKinds(session);
    // "[問題] ..." names the kind as well as the parameter does
    const [, inTitle, rest] = /^\[(.{1,8}?)\]\s*(.+)$/.exec(title) ?? [];
    const wanted = options.category?.replace(/^\[|\]$/g, "").trim() || inTitle;
    const kind = kinds.find(({ name }) => name === wanted);
    if (!wanted || (options.category && !kind)) {
      const names = kinds.map(({ name }) => name).join(", ");
      throw new PttError("invalid_text", `${wanted ? `This board has no kind "${wanted}". ` : ""}Choose the kind of post for this board: ${names}. Or start the title with another one in brackets, if the board's rules allow it.`);
    }
    if (kind && inTitle === kind.name) title = rest!;
    prefix = kind ? `[${kind.name}] ` : "";
    const next = await session.step(press`${kind?.number ?? ""}${KEY.enter}`, { reserved: /保留給板主使用/, title: /標題：[^\n]*$/m });
    if (next === "reserved") throw new PttError("not_allowed", `Only moderators can post ${wanted} here`);
  }
  await session.step(title, { typed: /標題：[^\n]*/ });
  const typed = /標題：\s*(.*?)\s*$/m.exec(session.screen.toString())?.[1] ?? "";
  if (typed !== `${prefix}${title}`.trim()) {
    throw new PttError("invalid_text", `The title is too long: at most ${width(typed) - width(prefix)} columns fit, and it has ${width(title)} (a Chinese character takes 2). Nothing was posted.`);
  }
  const opened = await session.step(KEY.enter, { editor: EDITOR, notice: ANY_KEY });
  if (opened === "notice") throw refused(session, "PTT doesn't accept this title");

  const template = session.screen
    .lines()
    .slice(0, -1)
    .filter((line) => line !== "~")
    .map((line) => line.trimEnd());
  while (template.length && !template.at(-1)) template.pop();
  if (template.length) {
    const labels = template.map((line) => line.trim().slice(0, 6)).filter((label) => label.length > 1);
    if (!options.ignoreTemplate && !labels.some((label) => body.includes(label))) {
      await abandon(session);
      throw new TemplateNotFilled(template.join("\n"));
    }
    await session.step(KEY.clearField.repeat(template.length + 5), { editor: EDITOR });
  }
  await typeText(session, body);
  return save(session, me, board, `${prefix}${title}`.trim());
}

/** Answers a post on its board. PTT makes the title. */
export async function reply(session: Session, me: string, board: string, aid: string, text: string): Promise<Written & { to: PostEntry }> {
  const body = checkText(text, "The text").trimEnd();
  if (!body) throw new PttError("invalid_text", "The text is empty");
  const to = await goToPost(session, { board, aid });
  const expected = {
    where: /▲ 回應至 \(F\)看板/,
    onlyMail: /無法回應至看板|改回應至 \(M\)|改回信給作者嗎/,
    closed: /已結案/,
    notice: ANY_KEY,
    list: POST_LIST,
  } satisfies Record<string, Match>;
  const asked = await session.step("y", expected);
  if (asked === "onlyMail") throw new PttError("not_allowed", "This board doesn't take replies. A mail to the author is possible.");
  if (asked === "closed") throw new PttError("not_allowed", "The moderators closed this post to replies");
  if (asked !== "where") throw refused(session, "This account can't reply here");
  const next = await session.step(press`f${KEY.enter}`, { title: /採用原標題\[Y\/n\]\?/, notice: ANY_KEY });
  if (next === "notice") throw refused(session, "This account can't reply here");
  const title = /原標題:\s*(.*?)\s*$/m.exec(session.screen.toString())?.[1] ?? to.title;
  const after = await session.step(press`y${KEY.enter}`, { quote: /要引用原文嗎/, editor: EDITOR, notice: ANY_KEY });
  if (after === "notice") throw refused(session, "This account can't reply here");
  // Quoting is left to the text itself, which knows what it answers
  if (after === "quote") await session.step(press`n${KEY.enter}`, { editor: EDITOR });
  await typeText(session, body);
  return { ...(await save(session, me, board, title)), to };
}

async function save(session: Session, me: string, board: string, title: string): Promise<Written> {
  const expected = { signature: SIGNATURE, quotes: /引言比例超過/, held: HELD_BACK, notice: /\n ◆ [^\n]*$/, done: ANY_KEY, list: POST_LIST } satisfies Record<string, Match>;
  let saved = await sendOnce(session, "The post", press`s${KEY.enter}`, expected);
  // 0: none of the person's signatures
  if (saved === "signature") saved = await sendOnce(session, "The post", press`0${KEY.enter}`, expected);
  if (saved === "signature") throw new PttError("result_unknown", "PTT asked for the signature again, so the post may or may not have worked");
  if (saved === "held") throw await heldBack(session, "the post");
  if (saved === "quotes") {
    throw new PttError("invalid_text", "PTT turns a post away when more than 80% of it is quoted. Nothing was posted. Quote less, or write more.");
  }
  if (saved === "notice") throw refused(session, "PTT didn't accept the post");
  if (saved === "done") await closePage(session, "The post", { list: POST_LIST });
  // It's posted. Finding it gives its address, and failing to doesn't change that.
  try {
    const { posts } = await newestPosts(session);
    const mine = posts.findLast((entry) => entry.author.toLowerCase() === me.toLowerCase() && sameTitle(entry.title, title));
    if (mine) {
      await session.step(press`${mine.index!}${KEY.enter}`, { list: POST_LIST });
      const aid = await codeOfPost(session);
      if (aid) return { board, title, aid, url: urlOf(board, aid) };
    }
  } catch (error) {
    if (!(error instanceof PttError)) throw error;
  }
  return { board, title, aid: undefined, url: undefined };
}

/** A title without what's put before it in an answer */
export const bareTitle = (title: string) => title.replace(/^\s*(Re|Fw):\s*/i, "").replace(/\s+/g, " ").trim();

/** PTT cuts titles in its list and ends them with "…". */
export function sameTitle(listed: string, title: string): boolean {
  return bareTitle(title).startsWith(bareTitle(listed).replace(/…$/, "").trimEnd());
}

/** Deletes one of the person's own posts. */
export async function deletePost(session: Session, me: string, board: string, aid: string): Promise<PostEntry> {
  const entry = await goToPost(session, { board, aid });
  if (entry.author.toLowerCase() !== me.toLowerCase()) {
    throw new PttError("not_allowed", `That post is by ${entry.author}. Only the person's own posts can be deleted.`);
  }
  const asked = await session.step("d", { confirm: /請確定刪除\s*\(Y\/N\)/, notice: ANY_KEY, list: POST_LIST });
  if (asked !== "confirm") throw refused(session, "PTT doesn't let this post be deleted");
  const done = await sendOnce(session, "The deletion", press`y${KEY.enter}`, { notice: /\n ◆ [^\n]*$/, key: ANY_KEY, list: POST_LIST });
  if (done === "notice") throw refused(session, "PTT didn't delete it");
  if (done === "key") await closePage(session, "The deletion", { list: POST_LIST });
  return entry;
}
