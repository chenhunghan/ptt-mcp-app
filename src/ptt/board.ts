import { PttError } from "./errors.ts";
import { ANY_KEY, refused } from "./notice.ts";
import type { Screen } from "./screen.ts";
import { KEY, type Match, type Session, press } from "./session.ts";
import { checkWords } from "./text.ts";

/** The keys that lead to the main menu from anywhere but the editor. ^C leaves a question without answering it. */
export const MAIN = press`\x03\x03\x03${KEY.space}${KEY.left.repeat(5)}`;

/** A list of posts: a board, or the results of a search in one. */
export const POST_LIST: Match = /(文章列表|系列文章)[^\n]*離開[^\n]*$/;
const SEARCH_RESULT: Match = /系列文章[^\n]*離開[^\n]*$/;

/** The board on the screen, from its first row. */
export const boardOf = (screen: Screen) => /[《]([\w.-]+)[》]/.exec(screen.text(0))?.[1];

export function checkBoardName(name: string): string {
  const board = name.trim();
  if (!/^[A-Za-z][\w.-]{0,11}$/.test(board)) {
    throw new PttError("no_such_board", `"${board}" can't be the name of a board: they have up to 12 letters, digits, "-", "_" or "."`);
  }
  return board;
}

/** Opens the list of posts of a board, from anywhere. */
export async function openBoard(session: Session, name: string): Promise<string> {
  const board = checkBoardName(name);
  // Boards can greet with pages of their own, also animated ones
  const expected = { list: POST_LIST, greeting: /按任意鍵|任意鍵繼續|動畫播放中|目前顯示: 第|\n ◆ [^\n]*$/, menu: /【主功能表】|【\s*選擇看板\s*】/ } satisfies Record<string, Match>;
  let found = await session.step(press`${MAIN}qs${board}${KEY.enter}`, expected);
  for (let pages = 0; found === "greeting" && pages < 5; pages++) found = await session.step(KEY.left, expected);
  const opened = found === "list" ? boardOf(session.screen) : undefined;
  // PTT leaves out letters that lead to no board, so a wrong name can open another one
  if (!opened || opened.toLowerCase() !== board.toLowerCase()) {
    const instead = opened && opened.toLowerCase().startsWith(board.toLowerCase()) ? ` Did you mean ${opened}?` : "";
    throw new PttError("no_such_board", `There's no board named ${board}, or this account can't see it.${instead}`);
  }
  return opened;
}

export type Search = {
  /** Words in the title. */
  title?: string;
  author?: string;
  /** At least this many more 推 than 噓; a negative number finds the most disliked. */
  score?: number;
  /** Only posts the moderators marked. */
  marked?: boolean;
};

/** Narrows the open list down, one condition after the other. False when nothing is left. */
export async function search(session: Session, by: Search): Promise<boolean> {
  const conditions = [
    by.title ? ["/", checkWords(by.title, "The title to search for")] : undefined,
    by.author ? ["a", checkWords(by.author, "The author to search for")] : undefined,
    by.score === undefined ? undefined : ["Z", by.score],
    by.marked ? ["G", "m"] : undefined,
  ].filter((condition) => condition !== undefined);
  for (const [key, value] of conditions as [string, string | number][]) {
    await session.step(key, { asked: /(搜尋|增加條件)[^\n]*[:：]\s*$/ });
    const found = await session.step(press`${KEY.clearField}${value}${KEY.enter}`, { nothing: /找不到符合條件|沒有文章/, notice: ANY_KEY, list: SEARCH_RESULT, same: POST_LIST });
    if (found === "nothing" || found === "same") return false;
    if (found === "notice") throw refused(session, "PTT couldn't search");
  }
  return true;
}

export type BoardEntry = {
  name: string;
  category: string;
  title: string;
  /** People there now, as PTT writes it: a number, or a word for very many. */
  online: string;
  moderators: string;
};

const BOARD_LIST: Match = /^【看板列表】[^]*\(h\)說明[^\n]*$/;
const ALL_BOARDS = "[y]只列最愛";

type Row = BoardEntry & { index: number };

const FOLDER = "MyFavFolder";
const entry = ({ name, category, title, online, moderators }: Row): BoardEntry => ({ name, category, title, online, moderators });

function parseBoards(screen: Screen): Row[] {
  const boards: Row[] = [];
  for (let row = 3; row < screen.rows - 1; row++) {
    // The columns after the title have fixed places, whatever is in them
    const match = /^[>●]?\s*(\d+)\)?\s+[ˇ•]?\s*(\S+)\s+(.*)$/.exec(screen.text(row, 0, 64));
    if (!match?.[2] || !/^[\w.-]*\w[\w.-]*$/.test(match[2])) continue;
    const rest = match[3]!;
    const [, category = "", title = ""] = /^(\S*)\s*[◎Σ□]\s*(.*)$/.exec(rest) ?? [undefined, "", rest];
    const [, online = "", moderators = ""] = /^\s*(爆!|HOT|爆|\d*)\s*(.*)$/.exec(screen.text(row, 63, 80)) ?? [];
    boards.push({ index: Number(match[1]), name: match[2], category: category.trim(), title: title.trim(), online, moderators: moderators.trim() });
  }
  return boards;
}

async function collectBoards(session: Session, limit: number): Promise<Row[]> {
  const boards = new Map<number, Row>();
  for (;;) {
    const page = parseBoards(session.screen);
    const known = boards.size;
    for (const board of page) boards.set(board.index, board);
    // The last page has empty rows. Dividers aren't boards, so counting those doesn't tell.
    // Folders don't count: what's in them is still to come
    if (boards.size === known || [...boards.values()].filter(({ name }) => name !== FOLDER).length >= limit || !session.screen.text(session.screen.rows - 2).trim()) break;
    await session.step(press`\x06`, { list: BOARD_LIST });
  }
  return [...boards.values()];
}

/** The list of the person's favourite boards, or of every board. */
async function openBoardList(session: Session, all: boolean): Promise<void> {
  await session.step(press`${MAIN}F${KEY.enter}0`, { list: BOARD_LIST });
  if (session.screen.toString().includes(ALL_BOARDS) !== all) await session.step("y0", { list: BOARD_LIST });
}

/** The person's favourites, with those in folders after the others. */
export async function favouriteBoards(session: Session, limit = 300): Promise<(BoardEntry & { folder?: string })[]> {
  await openBoardList(session, false);
  const boards: (BoardEntry & { folder?: string })[] = [];
  const walk = async (path: string[]): Promise<void> => {
    const rows = await collectBoards(session, limit);
    const folder = path.length ? { folder: path.join(" / ") } : {};
    boards.push(...rows.filter((row) => row.name !== FOLDER).map((row) => ({ ...entry(row), ...folder })));
    // PTT allows five levels
    if (path.length >= 5) return;
    for (const { index, title } of rows.filter((row) => row.name === FOLDER)) {
      if (boards.length >= limit) return;
      await session.step(press`${index}${KEY.enter}${KEY.right}`, { list: BOARD_LIST });
      await walk([...path, title]);
      await session.step(KEY.left, { list: BOARD_LIST });
    }
  };
  await walk([]);
  return boards.slice(0, limit);
}

/** Names of boards that start with these letters. PTT's list search doesn't look at names. */
export async function boardNames(session: Session, start: string): Promise<string[]> {
  if (!/^[A-Za-z][\w.-]{0,11}$/.test(start)) return [];
  await session.step(press`${MAIN}qs${start}${KEY.space}`, { asked: /請輸入看板名稱/ });
  const lines = session.screen.lines();
  // When nothing starts like that, PTT drops letters until something does
  if (!lines[2]?.includes("相關資訊一覽表")) return [];
  return lines.slice(3, -1).flatMap((line) => line.split(/\s+/)).filter((name) => name.toLowerCase().startsWith(start.toLowerCase()));
}

/** Boards with these words in their category or description. */
export async function searchBoards(session: Session, words: string, limit = 50): Promise<BoardEntry[]> {
  const search = checkWords(words, "The search");
  await openBoardList(session, true);
  await session.step("/", { asked: /關鍵字[:：]/ });
  const found = await session.step(press`${KEY.clearField}${search}${KEY.enter}`, { nothing: ANY_KEY, list: BOARD_LIST });
  if (found === "nothing") return [];
  return (await collectBoards(session, limit)).slice(0, limit).map(entry);
}

export type BoardInfo = {
  name: string;
  moderators: string;
  /** Every setting as PTT words it, such as "推薦文章 (推文)": "開放". */
  settings: Record<string, string>;
};

const BOARD_INFO: Match = /看板設定與管理[^]*看板資訊[^\n]*離開/;

/** The settings of the open board. Read by their names: PTT adds rows and moves them. */
export async function boardInfo(session: Session): Promise<BoardInfo> {
  await session.step("i", { info: BOARD_INFO });
  const settings: Record<string, string> = {};
  let name = "";
  let moderators = "";
  for (let page = 0; page < 6; page++) {
    const before = Object.keys(settings).length;
    const lines = session.screen.lines();
    const head = /(?:看板)?名稱:\s*(\S+)\s+板主(?:名單)?:\s*(.*)$/.exec(lines.join("\n").split("\n").find((line) => /名稱:/.test(line)) ?? "");
    if (head) [, name = "", moderators = ""] = head;
    for (const line of lines) {
      const row = /^[>●]?\s*\d+\.\s+(?:\([a-z]\)\s*)?(.+?)\s{2,}(.+)$/.exec(line) ?? [];
      if (row[1] && row[2] && row[2] !== "[唯讀檢視]") settings[row[1]] = row[2];
    }
    if (Object.keys(settings).length === before) break;
    await session.step(press`\x1b[6~`, { info: BOARD_INFO });
  }
  await session.step(KEY.left, { list: POST_LIST });
  return { name, moderators: moderators.trim().replace(/^\(無\)$/, ""), settings };
}
