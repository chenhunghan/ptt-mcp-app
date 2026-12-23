import { isAid, timeOfAid } from "./aid.ts";
import { POST_LIST, type Search, openBoard, search } from "./board.ts";
import { PttError } from "./errors.ts";
import { ANY_KEY } from "./notice.ts";
import type { Screen } from "./screen.ts";
import { KEY, type Session } from "./session.ts";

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

/**
 * The newest posts of a board or a search, or those up to a number, newest last.
 */
export async function listPosts(session: Session, name: string, by: Search = {}, count = 20, before?: number): Promise<PostList> {
  const board = await openBoard(session, name);
  if (!(await search(session, by))) return { board, posts: [], pinned: [] };
  // To the end first: a number beyond the last one stays where it is
  await session.step(before === undefined ? "1\r$" : `${Math.max(1, before)}${KEY.enter}`, { list: POST_LIST });
  const found = new Map<number, PostEntry>();
  let pinned: PostEntry[] = [];
  for (;;) {
    const page = parseList(session.screen);
    if (before === undefined && found.size === 0) pinned = page.filter((post) => post.index === undefined);
    const known = found.size;
    for (const post of page) if (post.index !== undefined && (before === undefined || post.index <= before)) found.set(post.index, post);
    const first = Math.min(...found.keys());
    if (found.size === known || found.size >= count || first <= 1) break;
    // The page that ends right before the first one seen
    await session.step(`${first - 1}${KEY.enter}`, { list: POST_LIST });
  }
  const posts = [...found.values()].sort((a, b) => a.index! - b.index!).slice(-count);
  return { board, posts, pinned };
}

/** The last page of the open list. */
export async function newestPosts(session: Session): Promise<Omit<PostList, "board">> {
  await session.step("1\r$", { list: POST_LIST });
  const page = parseList(session.screen);
  return { posts: page.filter((post) => post.index !== undefined), pinned: page.filter((post) => post.index === undefined) };
}

/** Puts the cursor on a post, and says which one it is. */
export async function goToPost(session: Session, ref: PostRef): Promise<PostEntry> {
  await openBoard(session, ref.board);
  if ("aid" in ref) {
    if (!isAid(ref.aid)) throw new PttError("no_such_post", `"${ref.aid}" isn't an article code`);
    const found = await session.step(`#${ref.aid.replace("#", "")}${KEY.enter}`, { missing: /找不到(這個)?文章/, notice: ANY_KEY, list: POST_LIST });
    if (found !== "list") throw new PttError("no_such_post", `There's no post ${ref.aid} on ${ref.board}. It may have been deleted, or be on another board.`);
  } else {
    if (ref.search && !(await search(session, ref.search))) throw new PttError("no_such_post", "Nothing on this board matches that search any more");
    await session.step(`${ref.index}${KEY.enter}`, { list: POST_LIST });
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
    await session.step(`$${KEY.up.repeat(posts.length - 1 - i)}`, { list: POST_LIST });
    const aid = await codeOfPost(session);
    if (aid) post.aid = aid;
  }
  return { board, posts };
}

/** The article code of the post under the cursor, with its price list closed again. */
export async function codeOfPost(session: Session): Promise<string | undefined> {
  const found = await session.step("Q", { code: /文章代碼\(AID\): #[\w-]{8}/, none: ANY_KEY, list: POST_LIST });
  const aid = found === "code" ? /文章代碼\(AID\): #([\w-]{8})/.exec(session.screen.toString())?.[1] : undefined;
  if (found !== "list") await session.step(KEY.space, { list: POST_LIST });
  return aid;
}

/**
 * The number of the first post of a day or later, or undefined when there's
 * none. PTT shows no year, but the article codes hold the exact time.
 */
export async function firstPostSince(session: Session, name: string, time: number): Promise<number | undefined> {
  await openBoard(session, name);
  await session.step("1\r$", { list: POST_LIST });
  const numbers = parseList(session.screen).flatMap((post) => post.index ?? []);
  if (!numbers.length) return undefined;
  let low = 1;
  let high = Math.max(...numbers);
  let lowTime: number | undefined;
  let highTime: number | undefined;
  const at = async (index: number): Promise<number | undefined> => {
    // Deleted posts have no code: the next one that has does as well
    for (let i = index; i <= high && i < index + 30; i++) {
      await session.step(`${i}${KEY.enter}`, { list: POST_LIST });
      const aid = await codeOfPost(session);
      if (aid) return timeOfAid(aid);
    }
    return undefined;
  };
  highTime = await at(high);
  if (highTime !== undefined && highTime < time) return undefined;
  lowTime = await at(low);
  if (lowTime === undefined || lowTime >= time) return low;
  // Boards grow evenly enough to guess where the day is, and halving makes up for a bad guess
  for (let steps = 0; high - low > 1 && steps < 40; steps++) {
    const guess = highTime !== undefined && steps % 3 !== 2 ? low + ((high - low) * (time - lowTime)) / (highTime - lowTime) : (low + high) / 2;
    const middle = Math.min(high - 1, Math.max(low + 1, Math.round(guess)));
    const found = await at(middle);
    if (found === undefined || found >= time) {
      high = middle;
      highTime = found ?? highTime;
    } else {
      low = middle;
      lowTime = found;
    }
  }
  return high;
}
