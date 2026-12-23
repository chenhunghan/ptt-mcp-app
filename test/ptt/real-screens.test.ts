import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { encode } from "../../src/ptt/big5uao.ts";
import { boardInfo, boardOf, favouriteBoards } from "../../src/ptt/board.ts";
import { parsePost } from "../../src/ptt/list.ts";
import { MAIN_MENU } from "../../src/ptt/login.ts";
import { parsePostText } from "../../src/ptt/read.ts";
import { Screen } from "../../src/ptt/screen.ts";
import { matches } from "../../src/ptt/session.ts";
import { scripted } from "../support/ptt.ts";
import { open } from "../support/session.ts";

/** What PyPtt recorded on the real PTT (tests/fixtures in PyPtt). Everything else here comes from a local BBS. */
const file = (name: string) => readFileSync(new URL(`../fixtures/pyptt/${name}`, import.meta.url).pathname);

/** The rows of a page as PTT sends them for a screen this high. */
function page(name: string, rows = 24): Uint8Array {
  const lines = file(name).toString("utf8").split("\n").map((line) => line.trimEnd());
  while (!lines.at(-1)) lines.pop();
  const last = lines.pop()!;
  return encode(`\x1b[H\x1b[J${lines.join("\r\n")}\x1b[${rows};1H${last}\x1b[4;1H`);
}

function screen(name: string, rows: number): Screen {
  const s = new Screen(rows);
  s.feed(page(name, rows));
  return s;
}

const posts = (s: Screen) => s.lines().flatMap((_, row) => (row < 3 || row === s.rows - 1 ? [] : (parsePost(s, row) ?? [])));

it("reads a busy board's list", () => {
  const list = screen("post_list_fresh.txt", 100);
  expect(boardOf(list)).toBe("Gossiping");
  const found = posts(list);
  expect(found).toHaveLength(20);
  expect(found[0]).toEqual({ index: 778435, score: "9", date: "10/19", author: "abianisbitch", title: "[新聞]蔣萬安拚連任陷苦戰！趙少康點破原因：賴", kind: "post", marked: false });
  expect(found[1]).toMatchObject({ score: "13", date: "10/19", author: "weber18767" });
  expect(found[5]).toMatchObject({ kind: "reply", title: "Re: [問卦] 為什麼英國不太暴動？英皇室這麼穩？" });
  expect(found[17]).toMatchObject({ index: undefined, marked: true, date: "2/21", title: "[公告] 八卦板板規(2026.02.21)" });
  expect(found.at(-1)).toMatchObject({ kind: "forward", score: "73", date: "9/24", marked: true });
});

it("reads a list with deleted posts", () => {
  const found = posts(screen("newest_index_board.txt", 24));
  expect(found.filter((post) => post.kind === "deleted").map((post) => post.index)).toEqual([811, 812, 815, 818, 819, 820, 823, 824]);
  expect(found[2]).toMatchObject({ author: "-", title: "(本文已被刪除) [kusotiger]" });
});

it("reads the favourites over several pages", async () => {
  const pages = [1, 2, 3, 4, 5].map((n) => page(`favourites_new_p${n}.txt`));
  const session = await open(scripted("", pages[0]!, ...pages.slice(1)), { rows: 24 });
  const boards = await favouriteBoards(session);
  expect(boards).toHaveLength(83);
  // A hidden board has another mark after its number
  expect(boards.at(-1)).toMatchObject({ name: "MCP_Test", moderators: "CodingMan/…" });
  expect(boards[0]).toEqual({ name: "ALLPOST", category: "文章", title: "跨板式LOCAL新文章", online: "12", moderators: "" });
  expect(boards.find((board) => board.name === "Beauty")).toMatchObject({ online: "HOT", moderators: "r66/soulkn…" });
  expect(boards.find((board) => board.name === "Baseball")).toMatchObject({ online: "爆!", moderators: "GreenChamb…" });
});

it("reads a board's settings", async () => {
  const session = await open(scripted("", page("gossiping_20261019.txt"), page("gossiping_20261019.txt"), page("newest_index_board.txt")), { rows: 24 });
  const info = await boardInfo(session);
  expect(info).toMatchObject({ name: "Gossiping", moderators: "ubcs/初音未來/redDest" });
  expect(info.settings).toMatchObject({
    中文敘述: "[八卦] 梅毒可解，崆峒神威！！",
    "推薦文章 (推文)": "開放",
    快速連推文章: "限制 (間隔 5 秒)",
    "[發文條件] 登入次數": "360 次以上 (您: 6614 次)",
  });
});

it("follows the bytes the real PTT sends", () => {
  const menu = new Screen(24, "utf-8");
  menu.feed(file("main_menu.bin"));
  expect(matches(menu, MAIN_MENU)).toBe(true);

  const post = new Screen(24, "utf-8");
  post.feed(file("post_full.bin"));
  const { url, ip, body, comments } = parsePostText(post.lines().slice(0, -1), "Python");
  expect({ url, ip }).toEqual({ url: "https://www.ptt.cc/bbs/Python/M.1778100173.A.7C1.html", ip: "42.77.192.99" });
  expect(body).toMatch(/iBoGV2M\.gif$/);
  expect(comments).toHaveLength(10);
  expect(comments[0]).toEqual({ kind: "推", author: "banana190", text: "不知道你的excel修改情境是啥，能不能打開excel", time: "05/09 01:27" });
});
