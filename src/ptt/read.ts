import { aidFromFile, urlOf } from "./aid.ts";
import { PttError } from "./errors.ts";
import { type PostRef, codeOfPost, goToPost } from "./list.ts";
import { ANY_KEY, refused } from "./notice.ts";
import { POST_LIST } from "./board.ts";
import type { Screen } from "./screen.ts";
import { KEY, type Keys, type Match, type Session, press } from "./session.ts";

export type Comment = {
  kind: "推" | "噓" | "→";
  author: string;
  text: string;
  /** Month, day and usually the time, in Taiwan. PTT doesn't show the year. */
  time: string;
  ip?: string;
};

export type Post = {
  board: string;
  aid: string | undefined;
  url: string | undefined;
  author: string;
  nickname: string;
  title: string;
  /** As PTT writes it, in Taiwan's time: "Tue Dec  1 12:01:40 2026". */
  time: string;
  /** The text, without the lines PTT adds. */
  body: string;
  ip: string | undefined;
  comments: Comment[];
  /** Whether PTT's lines, which the comments follow, were found. If not, comments stand in the text or weren't reached. */
  commentsKnown: boolean;
  /** What the author added below the comments, and edits, with the number of comments before each. */
  later: { after: number; text: string }[];
  /** The post is longer than what was read. */
  cut: boolean;
};

const PAGER: Match = /瀏覽 第 [^\n]*目前顯示: 第 \d+~\d+ 行/;
const NEXT_PAGE = press`\x1b[6~`;
const MAX_PAGES = 60;

const PAGER_OR_QUESTION = {
  pager: PAGER,
  // Drawings that move: PTT offers to play them
  movie: /要開始播放嗎|請輸入速度|模擬 24 行/,
  playing: /動畫播放中/,
  notice: ANY_KEY,
  list: /(文章列表|系列文章|信件列表)[^\n]*離開/,
} satisfies Record<string, Match>;

/**
 * The lines of the text that's open in PTT's pager. A page starts with the
 * last line of the one before, and the last page repeats as many as fit, so
 * lines are kept by the numbers PTT gives.
 */
export async function readPager(session: Session, keys: Keys, maxPages = MAX_PAGES): Promise<{ lines: string[]; cut: boolean }> {
  let found = await session.step(keys, PAGER_OR_QUESTION);
  for (let i = 0; found !== "pager"; i++) {
    if (i > 3 || found === "list") throw new PttError("post_deleted", "PTT didn't open it. It may have been deleted just now.");
    if (found === "notice") {
      const error = refused(session, "PTT didn't open it", "no_such_post");
      if (/PTT says/.test(error.message)) throw error;
    }
    found = await session.step(found === "movie" ? press`n${KEY.enter}` : found === "playing" ? "q" : KEY.space, PAGER_OR_QUESTION);
  }
  const lines = new Map<number, string>();
  let cut = false;
  for (let page = 1; ; page++) {
    const footer = session.screen.lines().at(-1)!;
    const [, percent, first] = /\(\s*(\d+)%\)\s*目前顯示: 第 (\d+)~/.exec(footer) ?? [];
    pageLines(session.screen, first === "01").forEach((line, i) => lines.set(Number(first) + i, line));
    if (percent === "100") break;
    if (page >= maxPages) {
      cut = true;
      break;
    }
    await session.step(NEXT_PAGE, { pager: (screen) => /目前顯示: 第/.test(screen.text(screen.rows - 1)) && !screen.lines().at(-1)!.includes(`第 ${first}~`) });
  }
  const last = Math.max(...lines.keys());
  return { lines: Array.from({ length: last }, (_, i) => lines.get(i + 1) ?? ""), cut };
}

/** The rows of a page, with the ones PTT broke at the edge put together again. */
function pageLines(screen: Screen, isFirst: boolean): string[] {
  const lines: string[] = [];
  let open = false;
  for (let row = 0; row < screen.rows - 1; row++) {
    const text = screen.text(row);
    if (isFirst && row < 6 && /^─{30,}/.test(text)) continue;
    // PTT breaks a line after 78 columns, or 77 before a wide character, and marks it with a backslash
    const broken = /^.*\S\\$/.test(text.trimEnd()) && (screen.text(row, 78, 79) === "\\" || screen.text(row, 77, 78) === "\\") && screen.text(row, 79, 80) === " ";
    const part = broken ? text.trimEnd().slice(0, -1) : text.trimEnd();
    if (open) lines[lines.length - 1] += part;
    else lines.push(part);
    open = broken;
  }
  return lines;
}

const HEADER = {
  author: /^\s*作者\s{1,2}(\S+)\s*(?:\((.*)\))?\s*(?:看板\s+\S+)?\s*$/,
  title: /^\s*標題\s{1,2}(.*)$/,
  time: /^\s*時間\s{1,2}(.*)$/,
};
const COMMENT = /^(推|噓|→) ([A-Za-z][A-Za-z0-9]{1,11})\s*: ?(.*?)\s*(?:(\d{1,3}(?:\.\d{1,3}){3})\s+)?(\d\d\/\d\d(?: \d\d:\d\d)?)$/;
const STATION = /^※ 發信站: /;
const ADDRESS = /^※ 文章網址: https?:\/\/\S+\/([MG]\.\d+\.A\.[0-9A-F]{1,3})\.html/;

export function parsePostText(lines: string[], board: string, aid?: string, cut = false): Post {
  const header = { author: "", nickname: "", title: "", time: "" };
  let start = 0;
  for (; start < Math.min(lines.length, 4); start++) {
    const line = lines[start]!;
    const author = HEADER.author.exec(line);
    if (author && !header.author) [header.author, header.nickname] = [author[1]!, author[2]?.trim() ?? ""];
    else if (HEADER.title.test(line)) header.title = HEADER.title.exec(line)![1]!.trim();
    else if (HEADER.time.test(line)) header.time = HEADER.time.exec(line)![1]!.trim();
    else break;
  }
  // A quoted post brings its own signature along, and a text can imitate one:
  // the last address or station line is the one PTT wrote
  let address = lines.findLastIndex((line) => {
    const file = ADDRESS.exec(line)?.[1];
    return file !== undefined && (!aid || aidFromFile(file) === aid);
  });
  let station = lines.findLastIndex((line, i) => STATION.test(line) && (address < 0 || i < address));
  if (address < 0) address = station;
  if (station < 0) station = address;
  const end = station < 0 ? lines.length : station;
  const file = address < 0 ? undefined : ADDRESS.exec(lines[address]!)?.[1];
  const code = aid ?? (file && aidFromFile(file));

  const comments: Comment[] = [];
  const later: Post["later"] = [];
  for (const line of address < 0 ? [] : lines.slice(address + 1)) {
    const match = COMMENT.exec(line);
    if (match) {
      const [, kind, author, text, ip, time] = match;
      comments.push({ kind: kind as Comment["kind"], author: author!, text: text!, time: time!, ...(ip && { ip }) });
    } else if (line.trim()) {
      const last = later.at(-1);
      if (last?.after === comments.length) last.text += `\n${line}`;
      else later.push({ after: comments.length, text: line });
    }
  }
  // The "--" before the station line belongs to it, and a signature before that to the text
  const body = lines.slice(start, end);
  while (body.length && !body.at(-1)!.trim()) body.pop();
  if (body.at(-1) === "--") body.pop();
  const ip = station < 0 ? undefined : /來自: (\S+)/.exec(lines[station]!)?.[1];
  return { board, aid: code, url: code && urlOf(board, code), ...header, body: body.join("\n").trim(), ip, comments, commentsKnown: address >= 0, later, cut };
}

export async function readPost(session: Session, ref: PostRef): Promise<Post> {
  const entry = await goToPost(session, ref);
  const { lines, cut } = await readPager(session, KEY.enter);
  let aid = "aid" in ref ? ref.aid.replace("#", "") : undefined;
  await session.step(KEY.left, { list: POST_LIST });
  // Asked for, because the text could hold any address
  aid ??= await codeOfPost(session);
  const post = parsePostText(lines, ref.board, aid, cut);
  return { ...post, author: post.author || entry.author, title: post.title || entry.title };
}
