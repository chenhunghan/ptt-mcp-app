import { isAid, timeOfAid } from "./aid.ts";
import { POST_LIST, type Search, openBoard, search } from "./board.ts";
import { PttError } from "./errors.ts";
import { ANY_KEY } from "./notice.ts";
import type { Screen } from "./screen.ts";
import { KEY, type Keys, type Session, press } from "./session.ts";

export type PostEntry = {
  /** Its number in the list, which changes when posts before it are deleted. None for pinned posts. */
  index: number | undefined;
  /** 推 minus 噓 as PTT shows it: a number, 爆 for 100 and more, X1 to XX for the disliked. Empty for none. */
  score: string;
  /** Month and day. PTT doesn't show the year. */
  date: string;
  author: string;
  title: string;
  kind: "post" | "reply" | "forward" | "locked" | "deleted";
  marked: boolean;
};

export type PostList = {
  board: string;
  posts: PostEntry[];
  pinned: PostEntry[];
};

/** Where a post is: by its article code, or by its number in a board or in a search. */
export type PostRef = { board: string } & ({ aid: string } | { index: number; search?: Search | undefined });

const KINDS: [RegExp, PostEntry["kind"]][] = [
  [/^R:/, "reply"],
  [/^(轉|Fw:)/, "forward"],
  [/^(鎖|\?)/, "locked"],
];

export function parsePost(screen: Screen, row: number): PostEntry | undefined {
  const head = /^[>●]?\s*(\d+|★)$/.exec(screen.text(row, 0, 7).trimEnd());
  const date = screen.text(row, 11, 16).trim();
  if (!head || !/^\d?\d\/\d\d$/.test(date)) return;
  const mark = screen.text(row, 8, 9);
  const author = screen.text(row, 17, 30).trim();
  const title = screen.text(row, 30).trim();
  const kind = author === "-" ? "deleted" : (KINDS.find(([sign]) => sign.test(title))?.[1] ?? "post");
  return {
    index: head[1] === "★" ? undefined : Number(head[1]),
    score: screen.text(row, 9, 11).trim(),
    date,
    author,
    title: kind === "deleted" ? title.replace(/^\S+\s*/, "") : title.replace(/^(□|R:|轉|鎖|\?|■|◇|◆)\s*/, kind === "reply" ? "Re: " : ""),
    kind,
    marked: /[mM!=]/.test(mark),
  };
}

function parseList(screen: Screen): PostEntry[] {
  const posts: PostEntry[] = [];
  for (let row = 3; row < screen.rows - 1; row++) {
    const post = parsePost(screen, row);
    if (post) posts.push(post);
  }
  return posts;
}

const current = (screen: Screen) => parsePost(screen, screen.lines().findIndex((line, row) => row >= 3 && /^[>●]/.test(line)));

/** Opens a board, or a search in it. `last` is the number of the newest post, 0 when there's none, and also when the list is `unreadable`. */
export async function openList(session: Session, name: string, by: Search = {}): Promise<{ board: string; last: number; pinned: PostEntry[]; unreadable?: true }> {
  const board = await openBoard(session, name);
  if (!(await search(session, by))) return { board, last: 0, pinned: [] };
  const { posts, pinned } = await newestPosts(session);
  // Not an error: that would end the connection, and the next use would sign in again
  const numbers = session.screen.lines().slice(3, -1).flatMap((line) => /^[>●]?\s*(\d+)\s/.exec(line)?.[1] ?? []);
  const unreadable = !posts.length && numbers.length > 0;
  return { board, last: posts.length ? Math.max(...numbers.map(Number), posts.at(-1)!.index!) : 0, pinned, ...(unreadable && { unreadable }) };
}

/** Posts of the open list by their numbers, oldest first. */
export async function postsInRange(session: Session, first: number, last: number): Promise<PostEntry[]> {
  const found = new Map<number, PostEntry>();
  for (let at = last; at >= first; ) {
    await session.step(press`${at}${KEY.enter}`, { list: POST_LIST });
    const page = parseList(session.screen).filter((post) => post.index !== undefined && post.index <= at);
    // A page shows what fits before and after the post it was turned to
    for (const post of page) if (post.index! >= first) found.set(post.index!, post);
    const top = Math.min(...page.map((post) => post.index!));
    if (!page.length || top > at) break;
    at = top - 1;
  }
  return [...found.values()].sort((a, b) => a.index! - b.index!);
}

/**
 * The newest posts of a board or a search, or those up to a number, newest last.
 */
export async function listPosts(session: Session, name: string, by: Search = {}, count = 20, before?: number): Promise<PostList> {
  const { board, last, pinned } = await openList(session, name, by);
  const to = Math.min(last, before ?? last);
  return { board, posts: to ? await postsInRange(session, Math.max(1, to - count + 1), to) : [], pinned: before === undefined ? pinned : [] };
}

/** The last page of the open list. */
export async function newestPosts(session: Session): Promise<Omit<PostList, "board">> {
  await session.step(press`1${KEY.enter}$`, { list: POST_LIST });
  const page = parseList(session.screen);
  return { posts: page.filter((post) => post.index !== undefined), pinned: page.filter((post) => post.index === undefined) };
}

/** Puts the cursor on a post, and says which one it is. */
export async function goToPost(session: Session, ref: PostRef): Promise<PostEntry> {
  await openBoard(session, ref.board);
  if ("aid" in ref) {
    if (!isAid(ref.aid)) throw new PttError("no_such_post", `"${ref.aid}" isn't an article code`);
    const found = await session.step(press`#${ref.aid.replace("#", "")}${KEY.enter}`, { missing: /找不到(這個)?文章/, notice: ANY_KEY, list: POST_LIST });
    if (found !== "list") throw new PttError("no_such_post", `There's no post ${ref.aid} on ${ref.board}. It may have been deleted, or be on another board.`);
  } else {
    if (ref.search && !(await search(session, ref.search))) throw new PttError("no_such_post", "Nothing on this board matches that search any more");
    await session.step(press`${ref.index}${KEY.enter}`, { list: POST_LIST });
  }
  const post = current(session.screen);
  if (!post || ("index" in ref && post.index !== ref.index)) {
    throw new PttError("no_such_post", "index" in ref ? `There's no post number ${ref.index} there` : `PTT couldn't find post ${ref.aid}`);
  }
  if (post.kind === "deleted") throw new PttError("post_deleted", `This post was deleted: ${post.title}`);
  return post;
}

/** The posts the moderators pinned to the end of the board, often its rules, with their article codes. */
export async function pinnedPosts(session: Session, name: string): Promise<{ board: string; posts: (PostEntry & { aid?: string })[] }> {
  const board = await openBoard(session, name);
  const posts: (PostEntry & { aid?: string })[] = (await newestPosts(session)).pinned;
  for (const [i, post] of posts.entries()) {
    // They have no number, but they are the last ones
    await session.step(press`$${KEY.up.repeat(posts.length - 1 - i)}`, { list: POST_LIST });
    const aid = await codeOfPost(session);
    if (aid) post.aid = aid;
  }
  return { board, posts };
}

const CODE_PAGE = /文章代碼\(AID\): #([\w-]{8})/;
const codeOn = (session: Session) => CODE_PAGE.exec(session.screen.toString())?.[1];

/** The article code of the post under the cursor, with its price list closed again. */
export async function codeOfPost(session: Session): Promise<string | undefined> {
  const found = await session.step("Q", { code: CODE_PAGE, none: ANY_KEY, list: POST_LIST });
  const aid = found === "code" ? codeOn(session) : undefined;
  if (found !== "list") await session.step(KEY.space, { list: POST_LIST });
  return aid;
}

/**
 * The number of the first post at a time or later in the open list, or
 * undefined when there's none. PTT shows no year, but the article codes hold
 * the exact time.
 */
export async function firstPostSince(session: Session, time: number, last: number): Promise<number | undefined> {
  // All keys of one look at once: closing the page before, the number, and Q for the code
  let close: Keys | "" = "";
  const at = async (index: number, end: number): Promise<number | undefined> => {
    // Deleted posts have no code: the next one that has does as well
    for (let i = index; i <= end && i < index + 30; i++) {
      const found = await session.step(press`${close}${i}${KEY.enter}Q`, { code: CODE_PAGE, none: ANY_KEY, list: POST_LIST });
      close = found === "list" ? "" : KEY.space;
      const aid = found === "code" ? codeOn(session) : undefined;
      if (aid) return timeOfAid(aid);
    }
    return undefined;
  };
  const search = async (): Promise<number | undefined> => {
    if (!last) return undefined;
    let high = last;
    let highTime = await at(last, last);
    if (highTime !== undefined && highTime < time) return undefined;
    // Most often the time isn't long ago: first back in steps that grow
    let low = 0;
    let lowTime: number | undefined;
    for (let back = 50; high > 1 && !low; back *= 4) {
      const index = Math.max(1, last - back);
      const found = await at(index, high - 1);
      if (found !== undefined && found < time) [low, lowTime] = [index, found];
      else {
        high = index;
        highTime = found ?? highTime;
      }
    }
    // Between the two, guess by the time, and halve every third time to make up for bad guesses
    for (let steps = 0; high - low > 1 && steps < 40; steps++) {
      const guess = lowTime !== undefined && highTime !== undefined && highTime > lowTime && steps % 3 !== 2 ? low + ((high - low) * (time - lowTime)) / (highTime - lowTime) : (low + high) / 2;
      const middle = Math.min(high - 1, Math.max(low + 1, Math.round(guess)));
      const found = await at(middle, high - 1);
      if (found === undefined || found >= time) {
        high = middle;
        highTime = found ?? highTime;
      } else {
        low = middle;
        lowTime = found;
      }
    }
    return high;
  };
  const first = await search();
  if (close) await session.step(close, { list: POST_LIST });
  return first;
}
